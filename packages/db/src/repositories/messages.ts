import type { Db } from '../client.js';
import { isUniqueViolation } from '../errors.js';
import type { Message, MessageReaction } from '../generated/client.js';

export interface NewMessage {
  roomId: string;
  authorId: string;
  clientId: string;
  body: string;
  replyToId?: string | undefined;
  spoiler?: boolean | undefined;
  mediaTs?: number | undefined;
  mediaId?: string | undefined;
}

export type MessageRecord = Message & {
  author: { displayName: string } | null;
  reactions: Pick<MessageReaction, 'emoji' | 'userId'>[];
};

const include = {
  author: { select: { displayName: true } },
  reactions: { select: { emoji: true, userId: true }, orderBy: { createdAt: 'asc' } },
} as const;

export const MAX_PAGE = 100;

/** Room chat storage (docs/09). Message ids are UUID v7, so id order is send order. */
export class MessagesRepository {
  constructor(private readonly db: Db) {}

  /**
   * Stores a message once per `(roomId, clientId)`: a retried send returns the
   * original row with `created: false` instead of a duplicate.
   */
  async create(input: NewMessage): Promise<{ message: MessageRecord; created: boolean }> {
    try {
      const message = await this.db.message.create({
        data: {
          roomId: input.roomId,
          authorId: input.authorId,
          clientId: input.clientId,
          body: input.body,
          replyToId: input.replyToId ?? null,
          spoiler: input.spoiler ?? false,
          mediaTs: input.mediaTs ?? null,
          mediaId: input.mediaId ?? null,
        },
        include,
      });
      return { message, created: true };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const message = await this.db.message.findUniqueOrThrow({
        where: { roomId_clientId: { roomId: input.roomId, clientId: input.clientId } },
        include,
      });
      return { message, created: false };
    }
  }

  find(id: string): Promise<MessageRecord | null> {
    return this.db.message.findUnique({ where: { id }, include });
  }

  /** Up to `limit` messages before `before` (exclusive), returned oldest first. */
  async page(roomId: string, options: { before?: string; limit?: number } = {}) {
    const limit = Math.min(Math.max(options.limit ?? 50, 1), MAX_PAGE);
    const rows = await this.db.message.findMany({
      where: { roomId, ...(options.before === undefined ? {} : { id: { lt: options.before } }) },
      orderBy: { id: 'desc' },
      take: limit + 1,
      include,
    });
    const hasMore = rows.length > limit;
    const messages = rows.slice(0, limit).reverse();
    return { messages, nextCursor: hasMore ? (messages[0]?.id ?? null) : null };
  }

  edit(id: string, body: string, now = new Date()): Promise<MessageRecord> {
    return this.db.message.update({ where: { id }, data: { body, editedAt: now }, include });
  }

  /** Tombstone: the row stays (replies and order keep working), the content goes. */
  async remove(id: string, now = new Date()): Promise<void> {
    await this.db.$transaction([
      this.db.messageReaction.deleteMany({ where: { messageId: id } }),
      this.db.message.update({ where: { id }, data: { body: '', deletedAt: now } }),
    ]);
  }

  /** Adds or removes one user's emoji; returns the message's reactions afterwards. */
  async react(
    messageId: string,
    userId: string,
    emoji: string,
    on: boolean,
  ): Promise<Pick<MessageReaction, 'emoji' | 'userId'>[]> {
    if (on) {
      await this.db.messageReaction.createMany({
        data: [{ messageId, userId, emoji }],
        skipDuplicates: true,
      });
    } else {
      await this.db.messageReaction.deleteMany({ where: { messageId, userId, emoji } });
    }
    return this.db.messageReaction.findMany({
      where: { messageId },
      select: { emoji: true, userId: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Moves the read marker forward only (an older id never un-reads messages). */
  async markRead(roomId: string, userId: string, messageId: string): Promise<void> {
    const current = await this.db.roomReadState.findUnique({
      where: { roomId_userId: { roomId, userId } },
    });
    if (current !== null && current.lastReadId >= messageId) return;
    await this.db.roomReadState.upsert({
      where: { roomId_userId: { roomId, userId } },
      create: { roomId, userId, lastReadId: messageId },
      update: { lastReadId: messageId },
    });
  }

  /** Others' messages after the read marker (everything when never read). */
  async unread(
    roomId: string,
    userId: string,
  ): Promise<{ lastReadId: string | null; count: number }> {
    const state = await this.db.roomReadState.findUnique({
      where: { roomId_userId: { roomId, userId } },
    });
    const lastReadId = state?.lastReadId ?? null;
    const count = await this.db.message.count({
      where: {
        roomId,
        deletedAt: null,
        OR: [{ authorId: null }, { authorId: { not: userId } }],
        ...(lastReadId === null ? {} : { id: { gt: lastReadId } }),
      },
    });
    return { lastReadId, count };
  }
}
