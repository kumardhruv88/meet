import { randomBytes } from 'node:crypto';
import { generateRoomSlug, type RandomSource } from '@watchalong/protocol';
import type { Db } from '../client.js';
import { retryOnUniqueViolation } from '../errors.js';
import type { Room, RoomAccess, RoomMember, RoomRole, RoomType } from '../generated/client.js';
import type { AuditRepository } from './audit.js';

const cryptoRandom: RandomSource = (bytes) => {
  bytes.set(randomBytes(bytes.length));
  return bytes;
};

export interface NewRoom {
  ownerId: string;
  name: string;
  type?: RoomType;
  access?: RoomAccess;
}

/** Slug collisions are ~1 in 10^15 per pair; a few retries is plenty. */
const SLUG_ATTEMPTS = 5;

export class RoomsRepository {
  constructor(
    private readonly db: Db,
    private readonly audit: AuditRepository,
    private readonly random: RandomSource = cryptoRandom,
  ) {}

  /** Creates the room, makes the owner its host and audits it, atomically. */
  create(input: NewRoom): Promise<Room> {
    return retryOnUniqueViolation(
      () =>
        this.db.$transaction(async (tx) => {
          const room = await tx.room.create({
            data: {
              slug: generateRoomSlug(this.random),
              name: input.name.trim(),
              ownerId: input.ownerId,
              type: input.type ?? 'instant',
              access: input.access ?? 'link',
              members: { create: { userId: input.ownerId, role: 'host' } },
            },
          });
          await this.audit.record(
            { action: 'room.created', actorId: input.ownerId, roomId: room.id },
            tx,
          );
          return room;
        }),
      SLUG_ATTEMPTS,
    );
  }

  findBySlug(slug: string): Promise<Room | null> {
    return this.db.room.findFirst({ where: { slug, archivedAt: null } });
  }

  member(roomId: string, userId: string): Promise<RoomMember | null> {
    return this.db.roomMember.findUnique({ where: { roomId_userId: { roomId, userId } } });
  }

  /**
   * Adds a member (no-op for an existing one, whose role is kept).
   * Returns null if the user is banned from the room.
   */
  async join(
    roomId: string,
    userId: string,
    role: RoomRole = 'member',
  ): Promise<RoomMember | null> {
    const member = await this.db.roomMember.upsert({
      where: { roomId_userId: { roomId, userId } },
      create: { roomId, userId, role },
      update: {},
    });
    await this.touch(roomId);
    return member.banned ? null : member;
  }

  async setRole(
    roomId: string,
    actorId: string,
    userId: string,
    role: RoomRole,
  ): Promise<RoomMember> {
    return this.db.$transaction(async (tx) => {
      const before = await tx.roomMember.findUniqueOrThrow({
        where: { roomId_userId: { roomId, userId } },
      });
      const member = await tx.roomMember.update({
        where: { roomId_userId: { roomId, userId } },
        data: { role },
      });
      await this.audit.record(
        {
          action: 'member.role_changed',
          actorId,
          roomId,
          data: { userId, from: before.role, to: role },
        },
        tx,
      );
      return member;
    });
  }

  async setBanned(
    roomId: string,
    actorId: string,
    userId: string,
    banned: boolean,
  ): Promise<RoomMember> {
    return this.db.$transaction(async (tx) => {
      const member = await tx.roomMember.update({
        where: { roomId_userId: { roomId, userId } },
        data: { banned },
      });
      await this.audit.record(
        { action: banned ? 'member.banned' : 'member.unbanned', actorId, roomId, data: { userId } },
        tx,
      );
      return member;
    });
  }

  async setLocked(roomId: string, actorId: string, locked: boolean): Promise<Room> {
    return this.db.$transaction(async (tx) => {
      const room = await tx.room.update({ where: { id: roomId }, data: { locked } });
      await this.audit.record(
        { action: locked ? 'room.locked' : 'room.unlocked', actorId, roomId },
        tx,
      );
      return room;
    });
  }

  async archive(roomId: string, actorId: string | null, now = new Date()): Promise<Room> {
    return this.db.$transaction(async (tx) => {
      const room = await tx.room.update({ where: { id: roomId }, data: { archivedAt: now } });
      await this.audit.record({ action: 'room.archived', actorId, roomId }, tx);
      return room;
    });
  }

  /** Rooms the user belongs to (not banned, not archived), most recently active first. */
  listForUser(userId: string, limit = 50): Promise<Room[]> {
    return this.db.room.findMany({
      where: { archivedAt: null, members: { some: { userId, banned: false } } },
      orderBy: { lastActiveAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 100),
    });
  }

  private async touch(roomId: string): Promise<void> {
    await this.db.room.update({ where: { id: roomId }, data: { lastActiveAt: new Date() } });
  }
}
