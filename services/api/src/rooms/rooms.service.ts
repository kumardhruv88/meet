import { Inject, Injectable } from '@nestjs/common';
import type { Env } from '@watchalong/config';
import {
  RoomsRepository,
  type Db,
  type Room,
  type RoomMember,
  type RoomRole,
} from '@watchalong/db';
import { z } from 'zod';
import { publicUser, type PublicUser } from '../auth/auth.service.js';
import { fail } from '../common/http.js';
import type { KeyValueStore } from '../kv.js';
import type { RoomBus } from '../realtime/room-bus.js';
import { issueTicket } from '../realtime/tickets.js';
import { BUS, DB, ENV, KV, MEDIA } from '../tokens.js';
import type { MediaAdmin } from './media-admin.js';
import { liveKitToken, type LiveKitJoin } from './livekit.js';
import { can, outranks, type RoomAction } from './permissions.js';

export const RoomSettings = z
  .object({
    guestsCanShare: z.boolean(),
    /** Only host/cohost may play, pause, seek or load. */
    hostOnlyControls: z.boolean(),
    pauseOnBuffer: z.boolean(),
    /** Members (not hosts or co-hosts) may send one message per this many seconds. */
    slowModeSeconds: z.number().int().min(0).max(300),
    /** Mask listed swear words in chat (docs/09 §3). */
    profanityFilter: z.boolean(),
    maxParticipants: z.number().int().min(2).max(50),
  })
  .partial()
  .strict();
export type RoomSettings = z.output<typeof RoomSettings>;

export const DEFAULT_MAX_PARTICIPANTS = 12;

export const CreateRoom = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(['instant', 'persistent']).default('instant'),
  access: z.enum(['link', 'invite', 'knock']).default('link'),
  settings: RoomSettings.default({}),
});
export type CreateRoom = z.output<typeof CreateRoom>;

export const UpdateRoom = z
  .object({
    name: z.string().trim().min(1).max(80),
    access: z.enum(['link', 'invite', 'knock']),
    locked: z.boolean(),
    settings: RoomSettings,
  })
  .partial()
  .strict();
export type UpdateRoom = z.output<typeof UpdateRoom>;

export interface RoomView {
  id: string;
  slug: string;
  name: string;
  type: Room['type'];
  access: Room['access'];
  locked: boolean;
  settings: RoomSettings;
  ownerId: string;
  createdAt: Date;
  myRole: RoomRole | null;
}

export type JoinResult =
  | { status: 'joined'; room: RoomView; livekit: LiveKitJoin; ws: { url: string; ticket: string } }
  | { status: 'waiting'; room: RoomView };

export interface MemberView extends PublicUser {
  role: RoomRole;
  joinedAt: Date;
}

export const settingsOf = (room: Pick<Room, 'settings'>): RoomSettings =>
  RoomSettings.catch({}).parse(room.settings);

const view = (room: Room, member: RoomMember | null): RoomView => ({
  id: room.id,
  slug: room.slug,
  name: room.name,
  type: room.type,
  access: room.access,
  locked: room.locked,
  settings: settingsOf(room),
  ownerId: room.ownerId,
  createdAt: room.createdAt,
  myRole: member === null || member.banned ? null : member.role,
});

@Injectable()
export class RoomsService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(DB) private readonly db: Db,
    @Inject(RoomsRepository) private readonly rooms: RoomsRepository,
    @Inject(KV) private readonly kv: KeyValueStore,
    @Inject(BUS) private readonly bus: RoomBus,
    @Inject(MEDIA) private readonly media: MediaAdmin,
  ) {}

  async create(userId: string, guest: boolean, input: CreateRoom): Promise<RoomView> {
    if (guest) fail('FORBIDDEN', 'Sign in to create rooms.');
    const room = await this.rooms.create({
      ownerId: userId,
      name: input.name,
      type: input.type,
      access: input.access,
    });
    const updated = await this.db.room.update({
      where: { id: room.id },
      data: { settings: input.settings },
    });
    return view(updated, await this.rooms.member(room.id, userId));
  }

  async listMine(userId: string): Promise<RoomView[]> {
    const rooms = await this.db.room.findMany({
      where: { archivedAt: null, members: { some: { userId, banned: false } } },
      include: { members: { where: { userId } } },
      orderBy: { lastActiveAt: 'desc' },
      take: 100,
    });
    return rooms.map((r) => view(r, r.members[0] ?? null));
  }

  async get(slug: string, userId: string): Promise<RoomView> {
    const { room, member } = await this.load(slug, userId);
    return view(room, member);
  }

  async update(slug: string, userId: string, changes: UpdateRoom): Promise<RoomView> {
    const { room, member } = await this.load(slug, userId);
    this.require(member, changes.locked === undefined ? 'room.update' : 'room.lock');
    if (changes.locked !== undefined && changes.locked !== room.locked) {
      await this.rooms.setLocked(room.id, userId, changes.locked);
    }
    const updated = await this.db.room.update({
      where: { id: room.id },
      data: {
        ...(changes.name === undefined ? {} : { name: changes.name }),
        ...(changes.access === undefined ? {} : { access: changes.access }),
        ...(changes.settings === undefined
          ? {}
          : { settings: { ...settingsOf(room), ...changes.settings } }),
      },
    });
    const before = settingsOf(room);
    const after = settingsOf(updated);
    if (
      (before.slowModeSeconds ?? 0) !== (after.slowModeSeconds ?? 0) ||
      (before.profanityFilter ?? false) !== (after.profanityFilter ?? false)
    ) {
      await this.bus.publish(room.id, {
        t: 'chat.settings',
        d: {
          slowModeSeconds: after.slowModeSeconds ?? 0,
          profanityFilter: after.profanityFilter ?? false,
        },
      });
    }
    return view(updated, member);
  }

  async archive(slug: string, userId: string): Promise<void> {
    const { room, member } = await this.load(slug, userId);
    this.require(member, 'room.delete');
    await this.rooms.archive(room.id, userId);
  }

  /** Joins (or re-enters) a room, or queues a knock. Returns LiveKit credentials when in. */
  async join(slug: string, userId: string): Promise<JoinResult> {
    const { room, member } = await this.load(slug, userId);
    const user = await this.db.user.findUniqueOrThrow({ where: { id: userId } });
    if (member?.banned === true) fail('FORBIDDEN', 'You were removed from this room.');

    let current = member;
    if (current === null) {
      if (room.locked) fail('ROOM_LOCKED', 'The host locked this room.');
      if (room.access === 'invite') fail('FORBIDDEN', 'This room is invite-only.');
      const count = await this.db.roomMember.count({ where: { roomId: room.id, banned: false } });
      if (count >= (settingsOf(room).maxParticipants ?? DEFAULT_MAX_PARTICIPANTS))
        fail('ROOM_FULL');
      if (room.access === 'knock') {
        // The waiting screen polls join: only a new knock is news for the hosts.
        const knocked = await this.db.roomJoinRequest.createMany({
          data: [{ roomId: room.id, userId }],
          skipDuplicates: true,
        });
        if (knocked.count > 0) await this.publishLobby(room.id);
        return { status: 'waiting', room: view(room, null) };
      }
      current = await this.rooms.join(room.id, userId, user.isGuest ? 'guest' : 'member');
      if (current === null) fail('FORBIDDEN', 'You were removed from this room.');
    } else {
      await this.db.room.update({ where: { id: room.id }, data: { lastActiveAt: new Date() } });
    }

    const livekit = await liveKitToken(this.env, {
      roomId: room.id,
      userId,
      displayName: user.displayName,
      role: current.role,
      guestsCanShare: settingsOf(room).guestsCanShare ?? false,
    });
    const ws = await this.wsTicket(room.id, userId, user.displayName);
    return { status: 'joined', room: view(room, current), livekit, ws };
  }

  /**
   * A fresh single-use WebSocket ticket for someone already in the room, so the
   * realtime client can reconnect without joining (and minting media tokens) again.
   */
  async ticket(slug: string, userId: string): Promise<{ url: string; ticket: string }> {
    const { room, member } = await this.load(slug, userId);
    if (member === null) fail('FORBIDDEN', 'Join the room first.');
    if (member.banned) fail('FORBIDDEN', 'You were removed from this room.');
    const user = await this.db.user.findUniqueOrThrow({ where: { id: userId } });
    return this.wsTicket(room.id, userId, user.displayName);
  }

  private async wsTicket(
    roomId: string,
    userId: string,
    displayName: string,
  ): Promise<{ url: string; ticket: string }> {
    const ticket = await issueTicket(this.kv, { userId, roomId, displayName });
    return { url: `${this.env.API_URL.replace(/^http/, 'ws')}/v1/ws`, ticket };
  }

  async members(slug: string, userId: string): Promise<MemberView[]> {
    const { room, member } = await this.load(slug, userId);
    if (member === null || member.banned) fail('FORBIDDEN', 'Join the room first.');
    const rows = await this.db.roomMember.findMany({
      where: { roomId: room.id, banned: false },
      include: { user: true },
      orderBy: { joinedAt: 'asc' },
    });
    return rows.map((m) => ({ ...publicUser(m.user), role: m.role, joinedAt: m.joinedAt }));
  }

  async joinRequests(slug: string, userId: string): Promise<PublicUser[]> {
    const { room, member } = await this.load(slug, userId);
    this.require(member, 'member.admit');
    const rows = await this.db.roomJoinRequest.findMany({
      where: { roomId: room.id },
      include: { user: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => publicUser(r.user));
  }

  async respondToRequest(
    slug: string,
    actorId: string,
    targetId: string,
    admit: boolean,
  ): Promise<void> {
    const { room, member } = await this.load(slug, actorId);
    this.require(member, 'member.admit');
    const { count } = await this.db.roomJoinRequest.deleteMany({
      where: { roomId: room.id, userId: targetId },
    });
    if (count === 0) fail('NOT_FOUND', 'No pending request from this user.');
    if (admit) {
      const target = await this.db.user.findUniqueOrThrow({ where: { id: targetId } });
      await this.rooms.join(room.id, targetId, target.isGuest ? 'guest' : 'member');
    }
    await this.publishLobby(room.id);
  }

  /** Tells everyone in the room how many people are waiting; moderators fetch who. */
  private async publishLobby(roomId: string): Promise<void> {
    const pending = await this.db.roomJoinRequest.count({ where: { roomId } });
    await this.bus.publish(roomId, { t: 'room.lobby', d: { pending } });
  }

  async setRole(
    slug: string,
    actorId: string,
    targetId: string,
    role: Exclude<RoomRole, 'host'>,
  ): Promise<void> {
    const { room, member } = await this.load(slug, actorId);
    this.require(member, 'member.setRole');
    const target = await this.target(room.id, targetId);
    if (target.role === 'host') fail('FORBIDDEN', 'The host role cannot be changed.');
    await this.rooms.setRole(room.id, actorId, targetId, role);
  }

  /** Kick (can rejoin through normal access) or ban (cannot rejoin). */
  async remove(slug: string, actorId: string, targetId: string, ban: boolean): Promise<void> {
    const { room, member } = await this.load(slug, actorId);
    const actor = this.require(member, 'member.remove');
    const target = await this.target(room.id, targetId);
    if (!outranks(actor.role, target.role)) fail('FORBIDDEN', 'You cannot remove this member.');
    if (ban) {
      await this.rooms.setBanned(room.id, actorId, targetId, true);
    } else {
      await this.db.roomMember.delete({
        where: { roomId_userId: { roomId: room.id, userId: targetId } },
      });
    }
    // Close their live connections now (after a kick they may rejoin): realtime and the call.
    await Promise.all([this.bus.kick(room.id, targetId), this.media.remove(room.id, targetId)]);
  }

  async mute(slug: string, actorId: string, targetId: string): Promise<void> {
    const { room, member } = await this.load(slug, actorId);
    const actor = this.require(member, 'member.mute');
    const target = await this.target(room.id, targetId);
    if (!outranks(actor.role, target.role)) fail('FORBIDDEN', 'You cannot mute this member.');
    await this.media.mute(room.id, targetId);
  }

  async muteAll(slug: string, actorId: string): Promise<void> {
    const { room, member } = await this.load(slug, actorId);
    this.require(member, 'member.mute');
    await this.media.muteAll(room.id, actorId);
  }

  async unban(slug: string, actorId: string, targetId: string): Promise<void> {
    const { room, member } = await this.load(slug, actorId);
    this.require(member, 'member.remove');
    const target = await this.target(room.id, targetId, true);
    if (!target.banned) fail('NOT_FOUND', 'This user is not banned.');
    await this.rooms.setBanned(room.id, actorId, targetId, false);
  }

  private async load(
    slug: string,
    userId: string,
  ): Promise<{ room: Room; member: RoomMember | null }> {
    const room = await this.rooms.findBySlug(slug);
    if (room === null) fail('NOT_FOUND', 'Room not found.');
    return { room, member: await this.rooms.member(room.id, userId) };
  }

  private require(member: RoomMember | null, action: RoomAction): RoomMember {
    if (member === null || member.banned || !can(member.role, action)) fail('FORBIDDEN');
    return member;
  }

  private async target(roomId: string, userId: string, includeBanned = false): Promise<RoomMember> {
    const target = await this.rooms.member(roomId, userId);
    if (target === null || (target.banned && !includeBanned))
      fail('NOT_FOUND', 'Not a member of this room.');
    return target;
  }
}
