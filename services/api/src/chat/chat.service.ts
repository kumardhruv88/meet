import { randomUUID } from 'node:crypto';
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
  MessagesRepository,
  type Db,
  type MessageRecord,
  type RoomMember,
} from '@watchalong/db';
import {
  CHAT_EDIT_WINDOW_MS,
  type ChatMessageWire,
  type ClientPayload,
  type ServerPayload,
} from '@watchalong/protocol';
import type { FetchFn } from '../auth/oauth.js';
import { fail } from '../common/http.js';
import type { KeyValueStore } from '../kv.js';
import type { RoomBus } from '../realtime/room-bus.js';
import { can } from '../rooms/permissions.js';
import type { Storage } from '../storage/storage.js';
import { BUS, DB, ENV, FETCH, KV, STORAGE } from '../tokens.js';
import { GifService, type Gif } from './gifs.js';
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
    const member = await this.member(actor);
    if (member.mutedUntil !== null && member.mutedUntil > now)
      fail('FORBIDDEN', 'You are muted in this chat for now.');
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
        body: d.text,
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
    if (message.body === d.text) return;
    const edited = await this.messages.edit(message.id, d.text, now);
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

  // ---- helpers --------------------------------------------------------------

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
