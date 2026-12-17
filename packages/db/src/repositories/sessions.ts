import { randomUUID } from 'node:crypto';
import type { Db } from '../client.js';
import type { Session } from '../generated/client.js';

export interface NewSession {
  userId: string;
  refreshHash: string;
  expiresAt: Date;
  userAgent?: string | null;
  ipHash?: string | null;
}

export type RotateResult =
  | { status: 'rotated'; session: Session }
  /** The token was already used or revoked: the whole family is now revoked. */
  | { status: 'reused'; userId: string }
  | { status: 'expired' }
  | { status: 'unknown' };

export class SessionsRepository {
  constructor(private readonly db: Db) {}

  /** Starts a new refresh-token family (a fresh sign-in). */
  create(input: NewSession, now = new Date()): Promise<Session> {
    return this.db.session.create({
      data: {
        createdAt: now,
        userId: input.userId,
        familyId: randomUUID(),
        refreshHash: input.refreshHash,
        expiresAt: input.expiresAt,
        userAgent: input.userAgent ?? null,
        ipHash: input.ipHash ?? null,
      },
    });
  }

  findByRefreshHash(refreshHash: string): Promise<Session | null> {
    return this.db.session.findUnique({ where: { refreshHash } });
  }

  /**
   * Exchanges a refresh token for a new one in the same family. The old row is
   * revoked with a compare-and-set, so two concurrent uses of one token cannot
   * both succeed; the loser is treated as reuse and revokes the family.
   */
  async rotate(
    presentedHash: string,
    next: Omit<NewSession, 'userId'>,
    now = new Date(),
  ): Promise<RotateResult> {
    const current = await this.findByRefreshHash(presentedHash);
    if (current === null) return { status: 'unknown' };
    if (current.revokedAt !== null) {
      await this.revokeFamily(current.familyId, now);
      return { status: 'reused', userId: current.userId };
    }
    if (current.expiresAt <= now) return { status: 'expired' };

    const result = await this.db.$transaction(async (tx) => {
      const { count } = await tx.session.updateMany({
        where: { id: current.id, revokedAt: null },
        data: { revokedAt: now },
      });
      if (count === 0) return null;
      return tx.session.create({
        data: {
          userId: current.userId,
          familyId: current.familyId,
          refreshHash: next.refreshHash,
          expiresAt: next.expiresAt,
          userAgent: next.userAgent ?? current.userAgent,
          ipHash: next.ipHash ?? current.ipHash,
          createdAt: now,
        },
      });
    });
    if (result === null) {
      await this.revokeFamily(current.familyId, now);
      return { status: 'reused', userId: current.userId };
    }
    return { status: 'rotated', session: result };
  }

  async revokeFamily(familyId: string, now = new Date()): Promise<number> {
    const { count } = await this.db.session.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: now },
    });
    return count;
  }

  /** "Sign out everywhere". */
  async revokeAllForUser(userId: string, now = new Date()): Promise<number> {
    const { count } = await this.db.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
    return count;
  }

  /** Retention job: drops sessions that expired more than `graceMs` ago. */
  async deleteExpired(now = new Date(), graceMs = 7 * 24 * 60 * 60 * 1000): Promise<number> {
    const { count } = await this.db.session.deleteMany({
      where: { expiresAt: { lt: new Date(now.getTime() - graceMs) } },
    });
    return count;
  }
}
