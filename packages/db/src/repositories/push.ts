import type { Db } from '../client.js';

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Most browsers one person keeps subscribed; the oldest is dropped past this. */
export const MAX_PUSH_PER_USER = 10;

/** Web Push subscriptions per user (one row per browser endpoint). */
export class PushRepository {
  constructor(private readonly db: Db) {}

  /** Saves a browser's subscription; the same endpoint moves to whoever signed in last. */
  async save(userId: string, target: PushTarget): Promise<void> {
    await this.db.pushSubscription.upsert({
      where: { endpoint: target.endpoint },
      create: {
        userId,
        endpoint: target.endpoint,
        p256dh: target.keys.p256dh,
        auth: target.keys.auth,
      },
      update: { userId, p256dh: target.keys.p256dh, auth: target.keys.auth },
    });
    const extra = await this.db.pushSubscription.findMany({
      where: { userId },
      // uuid7 ids are time-ordered, so they break ties within the same millisecond.
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: MAX_PUSH_PER_USER,
      select: { id: true },
    });
    if (extra.length > 0)
      await this.db.pushSubscription.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
  }

  async remove(userId: string, endpoint: string): Promise<void> {
    await this.db.pushSubscription.deleteMany({ where: { userId, endpoint } });
  }

  /** The push service says this endpoint is gone (404/410). */
  async forget(endpoint: string): Promise<void> {
    await this.db.pushSubscription.deleteMany({ where: { endpoint } });
  }

  async count(userId: string): Promise<number> {
    return this.db.pushSubscription.count({ where: { userId } });
  }

  async forUsers(userIds: string[]): Promise<(PushTarget & { userId: string })[]> {
    if (userIds.length === 0) return [];
    const rows = await this.db.pushSubscription.findMany({ where: { userId: { in: userIds } } });
    return rows.map((r) => ({
      userId: r.userId,
      endpoint: r.endpoint,
      keys: { p256dh: r.p256dh, auth: r.auth },
    }));
  }
}
