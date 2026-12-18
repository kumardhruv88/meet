import { createHash, randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Env } from '@watchalong/config';
import {
  AttachmentMismatchError,
  AuditRepository,
  MessagesRepository,
  ReportsRepository,
  type Db,
  type MessageRecord,
  type RoomMember,
  type Room,
} from '@watchalong/db';
import {
  CHAT_EDIT_WINDOW_MS,
  CHAT_MAX_MENTIONS,
  type ReportReason,
  type ChatMessageWire,
  type ClientPayload,
  type ServerPayload,
} from '@watchalong/protocol';
import type { FetchFn } from '../auth/oauth.js';
import { fail } from '../common/http.js';
import type { KeyValueStore } from '../kv.js';
import type { RoomBus } from '../realtime/room-bus.js';
import { can, outranks } from '../rooms/permissions.js';
import { settingsOf } from '../rooms/rooms.service.js';
import type { Storage } from '../storage/storage.js';
import { BUS, DB, ENV, FETCH, KV, STORAGE } from '../tokens.js';
import { GifService, type Gif } from './gifs.js';
import { maskProfanity } from './profanity.js';
import { IMAGE_MAX_BYTES, processImage, UnsupportedImageError } from './images.js';
import { firstLink, unfurl, type LinkPreview } from './unfurl.js';

/** Who is acting, as the realtime gateway knows them. */
export interface ChatActor {
  roomId: string;
  userId: string;
}

type MessageReactions = ServerPayload<'chat.reactions'>['reactions'];
type PollWire = ServerPayload<'chat.poll'>['poll'];

/** Uploads nobody sent are deleted after a day. */
const STALE_UPLOAD_MS = 24 * 60 * 60 * 1000;
const SWEEP_EVERY_MS = 60 * 60 * 1000;
/** The same text again within this window is refused as a duplicate. */
const DUPLICATE_SECONDS = 30;
/** Reports from this many different people within the window mute the author. */
export const AUTO_MUTE_REPORTERS = 3;
const AUTO_MUTE_WINDOW_MS = 60 * 60 * 1000;
const AUTO_MUTE_MS = 10 * 60 * 1000;
const MENTION = /(^|\s)@[a-z0-9_]{2,32}/gi;

export function groupReactions(rows: { emoji: string; userId: string }[]): MessageReactions {
  const byEmoji = new Map<string, string[]>();
  for (const r of rows) {
    const list = byEmoji.get(r.emoji);
    if (list === undefined) byEmoji.set(r.emoji, [r.userId]);
    else list.push(r.userId);
  }
  return [...byEmoji].map(([emoji, userIds]) => ({ emoji, userIds }));
}

export function pollWire(poll: NonNullable<MessageRecord['poll']>): PollWire {
  return {
    question: poll.question,
    options: poll.options.map((text, i) => ({
      text,
      voterIds: poll.votes.filter((v) => v.option === i).map((v) => v.userId),
    })),
    closesAt: poll.closesAt?.getTime() ?? null,
  };
}

export function toWire(m: MessageRecord, storage: Pick<Storage, 'url'>): ChatMessageWire {
  return {
    id: m.id,
    clientId: m.clientId,
    authorId: m.authorId,
    authorName: m.author?.displayName ?? null,
    kind: m.kind,
    text: m.body,
    replyTo: m.replyToId,
    spoiler: m.spoiler,
    mediaTs: m.mediaTs,
    mediaId: m.mediaId,
    createdAt: m.createdAt.getTime(),
    editedAt: m.editedAt?.getTime() ?? null,
    deleted: m.deletedAt !== null,
    reactions: groupReactions(m.reactions),
    gif: (m.gif as Gif | null) ?? null,
    preview: (m.preview as LinkPreview | null) ?? null,
    attachments: m.attachments.map((a) => ({
      id: a.id,
      url: storage.url(a.key),
      thumbUrl: storage.url(a.thumbKey),
      mime: a.mime,
      width: a.width,
      height: a.height,
    })),
    poll: m.poll === null ? null : pollWire(m.poll),
  };
}

/**
 * Room chat (docs/09). A message is stored first (idempotent on the sender's
 * client id) and then fanned out as a sequenced room event, so a message
 * anyone has seen is never lost, and a retried send never shows twice.
 */
@Injectable()
export class ChatService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Chat');
  private readonly messages: MessagesRepository;
  private readonly reports: ReportsRepository;
  private readonly audit: AuditRepository;
  readonly gifs: GifService;
  private sweeper: NodeJS.Timeout | undefined;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(BUS) private readonly bus: RoomBus,
    @Inject(KV) private readonly kv: KeyValueStore,
    @Inject(ENV) private readonly env: Env,
    @Inject(FETCH) private readonly fetchFn: FetchFn,
    @Inject(STORAGE) private readonly storage: Storage,
  ) {
    this.messages = new MessagesRepository(db);
    this.reports = new ReportsRepository(db);
    this.audit = new AuditRepository(db);
    this.gifs = new GifService(env.TENOR_API_KEY, kv, fetchFn);
  }

  onModuleInit(): void {
    this.sweeper = setInterval(() => void this.sweepUploads(), SWEEP_EVERY_MS);
    this.sweeper.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.sweeper);
  }

  private wire(m: MessageRecord): ChatMessageWire {
    return toWire(m, this.storage);
  }

  async send(actor: ChatActor, d: ClientPayload<'chat.send'>, now = new Date()): Promise<void> {
    // Independent lookups, in parallel: chat latency is mostly database round trips.
    // A retry of a stored message skips the rules: it was allowed the first time.
    const [member, room, retry] = await Promise.all([
      this.member(actor),
      this.room(actor.roomId),
      this.db.message.findUnique({
        where: { roomId_clientId: { roomId: actor.roomId, clientId: d.clientId } },
        select: { authorId: true },
      }),
    ]);
    // Client ids are random per message; someone else's id is never a retry.
    if (retry !== null && retry.authorId !== actor.userId)
      fail('CONFLICT', 'That message id is already taken.');
    if (retry === null) await this.checkRules(actor, member, room, d.text, now);
    const text = settingsOf(room).profanityFilter === true ? maskProfanity(d.text) : d.text;
    if (d.replyTo !== undefined) {
      const parent = await this.messages.find(d.replyTo);
      if (parent?.roomId !== actor.roomId) fail('NOT_FOUND', 'That message is gone.');
    }
    let gif: Gif | null = null;
    if (d.gifId !== undefined) {
      if (!this.gifs.enabled) fail('UNAVAILABLE', 'GIFs are not available.');
      gif = await this.gifs
        .byId(d.gifId)
        .catch(() => fail('UNAVAILABLE', 'GIFs are not responding.'));
      if (gif === null) fail('NOT_FOUND', 'That GIF is not available.');
    }

    let result: { message: MessageRecord; created: boolean };
    try {
      result = await this.messages.create({
        roomId: actor.roomId,
        authorId: actor.userId,
        clientId: d.clientId,
        kind: d.poll !== undefined ? 'poll' : gif !== null ? 'gif' : 'text',
        body: text,
        replyToId: d.replyTo,
        spoiler: d.spoiler,
        mediaTs: d.mediaTs,
        mediaId: d.mediaId,
        gif: gif ?? undefined,
        poll: d.poll,
        attachmentIds: d.attachmentIds,
      });
    } catch (error) {
      if (error instanceof AttachmentMismatchError)
        fail('NOT_FOUND', 'Those images are not available any more; attach them again.');
      throw error;
    }
    // A retry may follow a publish that never happened (crash in between), so publish
    // again: clients dedupe on the message id.
    await this.bus.publish(actor.roomId, { t: 'chat.message', d: this.wire(result.message) });
    if (result.created) void this.attachPreview(actor.roomId, result.message);
  }

  /** Mute, slow mode, mention cap and duplicate suppression (docs/09 §3). */
  private async checkRules(
    actor: ChatActor,
    member: RoomMember,
    room: Room,
    text: string,
    now: Date,
  ): Promise<void> {
    if (member.mutedUntil !== null && member.mutedUntil > now)
      fail('FORBIDDEN', 'You are muted in this chat for now.');
    if ((text.match(MENTION)?.length ?? 0) > CHAT_MAX_MENTIONS)
      fail('VALIDATION_FAILED', `Mention at most ${String(CHAT_MAX_MENTIONS)} people at once.`);
    const moderator = can(member.role, 'message.deleteAny');
    const slow = settingsOf(room).slowModeSeconds ?? 0;
    if (slow > 0 && !moderator) {
      const sent = await this.kv.increment(`chat:slow:${actor.roomId}:${actor.userId}`, slow);
      if (sent > 1)
        fail('RATE_LIMITED', `Slow mode is on: one message every ${String(slow)} seconds.`);
    }
    if (text !== '') {
      const key = `chat:last:${actor.roomId}:${actor.userId}`;
      const digest = createHash('sha256').update(text.toLowerCase()).digest('base64url');
      if ((await this.kv.get(key)) === digest) fail('RATE_LIMITED', 'You just sent that.');
      await this.kv.set(key, digest, DUPLICATE_SECONDS);
    }
  }

  /** Adds a link preview once the message is out; a failure only means no preview. */
  async attachPreview(roomId: string, message: MessageRecord): Promise<void> {
    // A link inside a spoiler would give the spoiler away.
    const link = message.spoiler ? null : firstLink(message.body.replace(/\|\|[^|]*\|\|/g, ''));
    if (link === null) return;
    try {
      const preview = await unfurl(link, {
        kv: this.kv,
        safeBrowsingKey: this.env.SAFE_BROWSING_API_KEY,
        fetchFn: this.fetchFn,
      });
      if (preview === null) return;
      await this.messages.setPreview(message.id, preview);
      await this.bus.publish(roomId, { t: 'chat.preview', d: { id: message.id, preview } });
    } catch (error) {
      this.logger.warn({ err: error }, 'Link preview failed');
    }
  }

  async edit(actor: ChatActor, d: ClientPayload<'chat.edit'>, now = new Date()): Promise<void> {
    await this.member(actor);
    const message = await this.inRoom(actor, d.messageId);
    if (message.authorId !== actor.userId)
      fail('FORBIDDEN', 'You can only edit your own messages.');
    if (now.getTime() - message.createdAt.getTime() > CHAT_EDIT_WINDOW_MS)
      fail('CONFLICT', 'Messages can be edited for 15 minutes.');
    const room = await this.room(actor.roomId);
    const text = settingsOf(room).profanityFilter === true ? maskProfanity(d.text) : d.text;
    if (message.body === text) return;
    const edited = await this.messages.edit(message.id, text, now);
    await this.bus.publish(actor.roomId, {
      t: 'chat.updated',
      d: { id: edited.id, text: edited.body, editedAt: now.getTime() },
    });
  }

  async remove(actor: ChatActor, d: ClientPayload<'chat.delete'>): Promise<void> {
    const member = await this.member(actor);
    const message = await this.inRoom(actor, d.messageId);
    if (message.authorId !== actor.userId && !can(member.role, 'message.deleteAny'))
      fail('FORBIDDEN', 'You can only delete your own messages.');
    const files = await this.messages.remove(message.id);
    await this.bus.publish(actor.roomId, { t: 'chat.deleted', d: { id: message.id } });
    if (files.length > 0)
      await this.storage.delete(files).catch((error: unknown) => {
        this.logger.warn({ err: error }, 'Deleting attachment files failed');
      });
  }

  async react(actor: ChatActor, d: ClientPayload<'chat.react'>): Promise<void> {
    await this.member(actor);
    const message = await this.inRoom(actor, d.messageId);
    const rows = await this.messages.react(message.id, actor.userId, d.emoji, d.on);
    await this.bus.publish(actor.roomId, {
      t: 'chat.reactions',
      d: { messageId: message.id, reactions: groupReactions(rows) },
    });
  }

  async vote(actor: ChatActor, d: ClientPayload<'chat.vote'>, now = new Date()): Promise<void> {
    await this.member(actor);
    const message = await this.inRoom(actor, d.messageId);
    const poll = message.poll;
    if (poll === null) fail('NOT_FOUND', 'That message is not a poll.');
    if (poll.closesAt !== null && poll.closesAt <= now) fail('CONFLICT', 'This poll is closed.');
    if (d.option !== null && d.option >= poll.options.length)
      fail('VALIDATION_FAILED', 'That option does not exist.');
    const votes = await this.messages.vote(message.id, actor.userId, d.option);
    await this.bus.publish(actor.roomId, {
      t: 'chat.poll',
      d: { messageId: message.id, poll: pollWire({ ...poll, votes }) },
    });
  }

  // ---- REST ---------------------------------------------------------------

  async history(slug: string, userId: string, query: { before?: string; limit?: number }) {
    const { room } = await this.memberBySlug(slug, userId);
    const page = await this.messages.page(room.id, query);
    const unread = query.before === undefined ? await this.messages.unread(room.id, userId) : null;
    return {
      messages: page.messages.map((m) => this.wire(m)),
      nextCursor: page.nextCursor,
      unread,
    };
  }

  async markRead(slug: string, userId: string, messageId: string): Promise<void> {
    const { room } = await this.memberBySlug(slug, userId);
    const message = await this.messages.find(messageId);
    if (message?.roomId !== room.id) fail('NOT_FOUND', 'Message not found.');
    await this.messages.markRead(room.id, userId, messageId);
  }

  /** Stores an image for a later `chat.send`: re-encoded to WebP, metadata stripped. */
  async upload(slug: string, userId: string, file: Buffer) {
    const { room, member } = await this.memberBySlug(slug, userId);
    if (member.role === 'guest') fail('FORBIDDEN', 'Guests cannot share images.');
    if (file.length === 0) fail('VALIDATION_FAILED', 'The file is empty.');
    if (file.length > IMAGE_MAX_BYTES) fail('PAYLOAD_TOO_LARGE', 'Images can be up to 10 MB.');
    let image: Awaited<ReturnType<typeof processImage>>;
    try {
      image = await processImage(file);
    } catch (error) {
      if (error instanceof UnsupportedImageError) fail('VALIDATION_FAILED', error.message);
      throw error;
    }
    const id = randomUUID();
    const key = `rooms/${room.id}/${id}.webp`;
    const thumbKey = `rooms/${room.id}/${id}_thumb.webp`;
    await Promise.all([
      this.storage.put(key, image.main, 'image/webp'),
      this.storage.put(thumbKey, image.thumb, 'image/webp'),
    ]);
    await this.messages.createAttachment({
      id,
      roomId: room.id,
      uploaderId: userId,
      key,
      thumbKey,
      mime: 'image/webp',
      bytes: image.main.length,
      width: image.width,
      height: image.height,
    });
    return {
      id,
      url: this.storage.url(key),
      thumbUrl: this.storage.url(thumbKey),
      mime: 'image/webp',
      width: image.width,
      height: image.height,
    };
  }

  async searchGifs(slug: string, userId: string, q: string, pos?: string) {
    await this.memberBySlug(slug, userId);
    if (!this.gifs.enabled) fail('UNAVAILABLE', 'GIFs are not available.');
    try {
      return await this.gifs.search(q, pos);
    } catch (error) {
      this.logger.warn({ err: error }, 'GIF search failed');
      fail('UNAVAILABLE', 'GIF search is not responding. Try again.');
    }
  }

  /** Deletes uploads nobody sent within a day; returns how many. */
  async sweepUploads(now = new Date()): Promise<number> {
    try {
      const stale = await this.messages.staleAttachments(new Date(now.getTime() - STALE_UPLOAD_MS));
      if (stale.length === 0) return 0;
      await this.storage.delete(stale.flatMap((a) => [a.key, a.thumbKey]));
      await this.messages.deleteAttachments(stale.map((a) => a.id));
      return stale.length;
    } catch (error) {
      this.logger.warn({ err: error }, 'Upload sweep failed');
      return 0;
    }
  }

  // ---- moderation ---------------------------------------------------------

  /** Mutes (or with `minutes` null, unmutes) a member's chat. */
  async setMute(slug: string, actorId: string, targetId: string, minutes: number | null) {
    const { room, member } = await this.memberBySlug(slug, actorId);
    if (!can(member.role, 'member.mute')) fail('FORBIDDEN');
    const target = await this.db.roomMember.findUnique({
      where: { roomId_userId: { roomId: room.id, userId: targetId } },
    });
    if (target === null || target.banned) fail('NOT_FOUND', 'Not a member of this room.');
    if (!outranks(member.role, target.role)) fail('FORBIDDEN', 'You cannot mute this member.');
    const until = minutes === null ? null : new Date(Date.now() + minutes * 60_000);
    await this.applyMute(room.id, targetId, until, actorId);
  }

  private async applyMute(
    roomId: string,
    userId: string,
    until: Date | null,
    actorId: string | null,
  ): Promise<void> {
    await this.db.roomMember.update({
      where: { roomId_userId: { roomId, userId } },
      data: { mutedUntil: until },
    });
    await this.audit.record({
      action: 'member.chat_muted',
      actorId,
      roomId,
      data: { userId, until: until?.toISOString() ?? null },
    });
    await this.bus.publish(roomId, {
      t: 'chat.muted',
      d: { participantId: userId, until: until?.getTime() ?? null },
    });
  }

  /**
   * Reports a message. Reports from several different people within an hour
   * mute the author for a while, until a host looks at it.
   */
  async report(
    slug: string,
    userId: string,
    messageId: string,
    reason: ReportReason,
    now = new Date(),
  ): Promise<void> {
    const { room } = await this.memberBySlug(slug, userId);
    const message = await this.inRoom({ roomId: room.id, userId }, messageId);
    if (message.authorId === userId) fail('VALIDATION_FAILED', 'You cannot report yourself.');
    const created = await this.reports.create({
      roomId: room.id,
      messageId,
      reporterId: userId,
      authorId: message.authorId,
      reason,
    });
    if (!created || message.authorId === null) return;
    const author = await this.db.roomMember.findUnique({
      where: { roomId_userId: { roomId: room.id, userId: message.authorId } },
    });
    if (author === null || can(author.role, 'message.deleteAny')) return;
    const reporters = await this.reports.distinctReporters(
      room.id,
      message.authorId,
      new Date(now.getTime() - AUTO_MUTE_WINDOW_MS),
    );
    const until = new Date(now.getTime() + AUTO_MUTE_MS);
    if (
      reporters >= AUTO_MUTE_REPORTERS &&
      (author.mutedUntil === null || author.mutedUntil < until)
    )
      await this.applyMute(room.id, message.authorId, until, null);
  }

  /** Open reports, for hosts and co-hosts. */
  async openReports(slug: string, userId: string) {
    const { room, member } = await this.memberBySlug(slug, userId);
    if (!can(member.role, 'message.deleteAny')) fail('FORBIDDEN');
    const reports = await this.reports.open(room.id);
    return { reports: reports.map((r) => ({ ...r, firstAt: r.firstAt.getTime() })) };
  }

  /** Marks a message's reports as handled. */
  async resolveReports(slug: string, userId: string, messageId: string): Promise<void> {
    const { room, member } = await this.memberBySlug(slug, userId);
    if (!can(member.role, 'message.deleteAny')) fail('FORBIDDEN');
    const count = await this.reports.resolve(room.id, messageId);
    if (count === 0) fail('NOT_FOUND', 'No open reports for that message.');
    await this.audit.record({
      action: 'message.reports_resolved',
      actorId: userId,
      roomId: room.id,
      data: { messageId, count },
    });
  }

  // ---- helpers --------------------------------------------------------------

  private async room(roomId: string): Promise<Room> {
    return this.db.room.findUniqueOrThrow({ where: { id: roomId } });
  }

  private async member(actor: ChatActor): Promise<RoomMember> {
    const member = await this.db.roomMember.findUnique({
      where: { roomId_userId: { roomId: actor.roomId, userId: actor.userId } },
    });
    if (member === null || member.banned) fail('FORBIDDEN', 'You are not in this room.');
    return member;
  }

  private async memberBySlug(slug: string, userId: string) {
    const room = await this.db.room.findUnique({ where: { slug } });
    if (room?.archivedAt !== null) fail('NOT_FOUND', 'Room not found.');
    const member = await this.member({ roomId: room.id, userId });
    return { room, member };
  }

  private async inRoom(actor: ChatActor, messageId: string): Promise<MessageRecord> {
    const message = await this.messages.find(messageId);
    if (message?.roomId !== actor.roomId || message.deletedAt !== null)
      fail('NOT_FOUND', 'That message is gone.');
    return message;
  }
}
