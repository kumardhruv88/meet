import { Inject, Injectable } from '@nestjs/common';
import { MessagesRepository, type Db, type MessageRecord, type RoomMember } from '@watchalong/db';
import {
  CHAT_EDIT_WINDOW_MS,
  type ChatMessageWire,
  type ClientPayload,
  type ServerPayload,
} from '@watchalong/protocol';
import { fail } from '../common/http.js';
import type { RoomBus } from '../realtime/room-bus.js';
import { can } from '../rooms/permissions.js';
import { BUS, DB } from '../tokens.js';

/** Who is acting, as the realtime gateway knows them. */
export interface ChatActor {
  roomId: string;
  userId: string;
}

type MessageReactions = ServerPayload<'chat.reactions'>['reactions'];

export function groupReactions(rows: { emoji: string; userId: string }[]): MessageReactions {
  const byEmoji = new Map<string, string[]>();
  for (const r of rows) {
    const list = byEmoji.get(r.emoji);
    if (list === undefined) byEmoji.set(r.emoji, [r.userId]);
    else list.push(r.userId);
  }
  return [...byEmoji].map(([emoji, userIds]) => ({ emoji, userIds }));
}

export function toWire(m: MessageRecord): ChatMessageWire {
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
  };
}

/**
 * Room chat (docs/09). A message is stored first (idempotent on the sender's
 * client id) and then fanned out as a sequenced room event, so a message
 * anyone has seen is never lost, and a retried send never shows twice.
 */
@Injectable()
export class ChatService {
  private readonly messages: MessagesRepository;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(BUS) private readonly bus: RoomBus,
  ) {
    this.messages = new MessagesRepository(db);
  }

  async send(actor: ChatActor, d: ClientPayload<'chat.send'>, now = new Date()): Promise<void> {
    const member = await this.member(actor);
    if (member.mutedUntil !== null && member.mutedUntil > now)
      fail('FORBIDDEN', 'You are muted in this chat for now.');
    if (d.replyTo !== undefined) {
      const parent = await this.messages.find(d.replyTo);
      if (parent?.roomId !== actor.roomId) fail('NOT_FOUND', 'That message is gone.');
    }
    const { message } = await this.messages.create({
      roomId: actor.roomId,
      authorId: actor.userId,
      clientId: d.clientId,
      body: d.text,
      replyToId: d.replyTo,
      spoiler: d.spoiler,
      mediaTs: d.mediaTs,
      mediaId: d.mediaId,
    });
    // A retry may follow a publish that never happened (crash in between), so publish
    // again: clients dedupe on the message id.
    await this.bus.publish(actor.roomId, { t: 'chat.message', d: toWire(message) });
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
    await this.messages.remove(message.id);
    await this.bus.publish(actor.roomId, { t: 'chat.deleted', d: { id: message.id } });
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

  // ---- REST ---------------------------------------------------------------

  async history(slug: string, userId: string, query: { before?: string; limit?: number }) {
    const { room } = await this.memberBySlug(slug, userId);
    const page = await this.messages.page(room.id, query);
    const unread = query.before === undefined ? await this.messages.unread(room.id, userId) : null;
    return { messages: page.messages.map(toWire), nextCursor: page.nextCursor, unread };
  }

  async markRead(slug: string, userId: string, messageId: string): Promise<void> {
    const { room } = await this.memberBySlug(slug, userId);
    const message = await this.messages.find(messageId);
    if (message?.roomId !== room.id) fail('NOT_FOUND', 'Message not found.');
    await this.messages.markRead(room.id, userId, messageId);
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
