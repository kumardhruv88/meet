import type { Db } from '../client.js';
import { isUniqueViolation } from '../errors.js';
import {
  Prisma,
  type Attachment,
  type Message,
  type MessageKind,
  type MessageReaction,
  type Poll,
  type PollVote,
} from '../generated/client.js';

/* JSON column shapes are type aliases on purpose: Prisma's JSON input needs an
   index signature, which interfaces do not get implicitly. */
/** A GIF as stored on a message (JSON column). */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
export type GifData = { id: string; url: string; preview: string; width: number; height: number };
/** A link preview as stored on a message (JSON column). */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
export type LinkPreviewData = {
  url: string;
  title: string | null;
  description: string | null;
  image: string | null;
  siteName: string | null;
};

export interface NewMessage {
  roomId: string;
  authorId: string;
  clientId: string;
  body: string;
  replyToId?: string | undefined;
  spoiler?: boolean | undefined;
  mediaTs?: number | undefined;
  mediaId?: string | undefined;
  kind?: MessageKind | undefined;
  gif?: GifData | undefined;
  poll?: { question: string; options: string[] } | undefined;
  /** Uploads by the author in this room, not yet attached to a message. */
  attachmentIds?: string[] | undefined;
}

export type MessageRecord = Message & {
  author: { displayName: string } | null;
  reactions: Pick<MessageReaction, 'emoji' | 'userId'>[];
  attachments: Attachment[];
  poll: (Poll & { votes: Pick<PollVote, 'userId' | 'option'>[] }) | null;
};

/** Thrown when attachment ids are not the author's unsent uploads in this room. */
export class AttachmentMismatchError extends Error {
  constructor() {
    super('Attachments are not available for this message');
    this.name = 'AttachmentMismatchError';
  }
}

const include = {
  author: { select: { displayName: true } },
  reactions: { select: { emoji: true, userId: true }, orderBy: { createdAt: 'asc' } },
  attachments: { orderBy: { createdAt: 'asc' } },
  poll: { include: { votes: { select: { userId: true, option: true } } } },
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
    const attachmentIds = input.attachmentIds ?? [];
    try {
      const message = await this.db.$transaction(async (tx) => {
        const created = await tx.message.create({
          data: {
            roomId: input.roomId,
            authorId: input.authorId,
            clientId: input.clientId,
            kind: input.kind ?? 'text',
            body: input.body,
            replyToId: input.replyToId ?? null,
            spoiler: input.spoiler ?? false,
            mediaTs: input.mediaTs ?? null,
            mediaId: input.mediaId ?? null,
            ...(input.gif === undefined ? {} : { gif: input.gif }),
            ...(input.poll === undefined
              ? {}
              : {
                  poll: { create: { question: input.poll.question, options: input.poll.options } },
                }),
          },
        });
        if (attachmentIds.length > 0) {
          const bound = await tx.attachment.updateMany({
            where: {
              id: { in: attachmentIds },
              roomId: input.roomId,
              uploaderId: input.authorId,
              messageId: null,
            },
            data: { messageId: created.id },
          });
          if (bound.count !== new Set(attachmentIds).size) throw new AttachmentMismatchError();
        }
        return tx.message.findUniqueOrThrow({ where: { id: created.id }, include });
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

  setPreview(id: string, preview: LinkPreviewData): Promise<MessageRecord> {
    return this.db.message.update({ where: { id }, data: { preview }, include });
  }

  /** Records (or with `option` null, withdraws) a vote; returns every vote afterwards. */
  async vote(
    messageId: string,
    userId: string,
    option: number | null,
  ): Promise<Pick<PollVote, 'userId' | 'option'>[]> {
    if (option === null) {
      await this.db.pollVote.deleteMany({ where: { messageId, userId } });
    } else {
      await this.db.pollVote.upsert({
        where: { messageId_userId: { messageId, userId } },
        create: { messageId, userId, option },
        update: { option, votedAt: new Date() },
      });
    }
    return this.db.pollVote.findMany({
      where: { messageId },
      select: { userId: true, option: true },
    });
  }

  /** Stores an uploaded file's record (unbound until a message uses it). */
  createAttachment(data: {
    id: string;
    roomId: string;
    uploaderId: string;
    key: string;
    thumbKey: string;
    mime: string;
    bytes: number;
    width: number;
    height: number;
  }): Promise<Attachment> {
    return this.db.attachment.create({ data });
  }

  /** Unsent uploads older than `before` (to delete their files, then the rows). */
  staleAttachments(before: Date, take = 100): Promise<Attachment[]> {
    return this.db.attachment.findMany({
      where: { messageId: null, createdAt: { lt: before } },
      take,
    });
  }

  async deleteAttachments(ids: string[]): Promise<void> {
    await this.db.attachment.deleteMany({ where: { id: { in: ids } } });
  }

  /**
   * Tombstone: the row stays (replies and order keep working), the content goes.
   * Returns the storage keys of removed attachments so their files can be deleted.
   */
  async remove(id: string, now = new Date()): Promise<string[]> {
    const attachments = await this.db.attachment.findMany({ where: { messageId: id } });
    await this.db.$transaction([
      this.db.messageReaction.deleteMany({ where: { messageId: id } }),
      this.db.attachment.deleteMany({ where: { messageId: id } }),
      this.db.poll.deleteMany({ where: { messageId: id } }),
      this.db.message.update({
        where: { id },
        data: { body: '', deletedAt: now, gif: Prisma.DbNull, preview: Prisma.DbNull },
      }),
    ]);
    return attachments.flatMap((a) => [a.key, a.thumbKey]);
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
