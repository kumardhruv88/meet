import type { Db } from '../client.js';
import { isUniqueViolation } from '../errors.js';
import type { MessageReport } from '../generated/client.js';

export type ReportReason = 'spam' | 'harassment' | 'hate' | 'sexual' | 'spoiler' | 'other';

/** An open report group: one message, every open report against it. */
export interface OpenReport {
  messageId: string;
  authorId: string | null;
  authorName: string | null;
  text: string;
  deleted: boolean;
  reasons: ReportReason[];
  count: number;
  firstAt: Date;
}

/** Message reports (docs/09 §3): one per reporter per message. */
export class ReportsRepository {
  constructor(private readonly db: Db) {}

  /** Files a report; returns false when this reporter already reported the message. */
  async create(input: {
    roomId: string;
    messageId: string;
    reporterId: string;
    authorId: string | null;
    reason: ReportReason;
  }): Promise<boolean> {
    try {
      await this.db.messageReport.create({ data: input });
      return true;
    } catch (error) {
      if (isUniqueViolation(error)) return false;
      throw error;
    }
  }

  /** How many different people reported this author's messages in the room since `since`. */
  async distinctReporters(roomId: string, authorId: string, since: Date): Promise<number> {
    const rows = await this.db.messageReport.findMany({
      where: { roomId, authorId, createdAt: { gte: since } },
      distinct: ['reporterId'],
      select: { reporterId: true },
    });
    return rows.length;
  }

  /** Unresolved reports grouped by message, oldest first. */
  async open(roomId: string, take = 50): Promise<OpenReport[]> {
    const rows = await this.db.messageReport.findMany({
      where: { roomId, resolvedAt: null },
      orderBy: { createdAt: 'asc' },
      take: take * 10,
      include: {
        message: {
          select: {
            body: true,
            deletedAt: true,
            authorId: true,
            author: { select: { displayName: true } },
          },
        },
      },
    });
    const byMessage = new Map<string, OpenReport>();
    for (const r of rows) {
      const group = byMessage.get(r.messageId);
      if (group === undefined) {
        byMessage.set(r.messageId, {
          messageId: r.messageId,
          authorId: r.authorId,
          authorName: r.message.author?.displayName ?? null,
          text: r.message.body,
          deleted: r.message.deletedAt !== null,
          reasons: [r.reason as ReportReason],
          count: 1,
          firstAt: r.createdAt,
        });
      } else {
        group.count += 1;
        if (!group.reasons.includes(r.reason as ReportReason))
          group.reasons.push(r.reason as ReportReason);
      }
    }
    return [...byMessage.values()].slice(0, take);
  }

  /** Closes every open report on a message; returns how many. */
  async resolve(roomId: string, messageId: string, now = new Date()): Promise<number> {
    const { count } = await this.db.messageReport.updateMany({
      where: { roomId, messageId, resolvedAt: null },
      data: { resolvedAt: now },
    });
    return count;
  }
}

export type { MessageReport };
