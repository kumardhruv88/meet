import type { Redis } from 'ioredis';

/** The few Redis operations auth needs, so tests can use an in-memory store. */
export interface KeyValueStore {
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  /** Atomically reads and deletes (single-use tokens). */
  take(key: string): Promise<string | null>;
  /** Increments a counter; the TTL starts at the first increment of a window. */
  increment(key: string, ttlSeconds: number): Promise<number>;
}

/** Backed by ioredis; the client's keyPrefix namespaces every key. */
export function redisStore(redis: Redis): KeyValueStore {
  return {
    async set(key, value, ttlSeconds) {
      await redis.set(key, value, 'EX', ttlSeconds);
    },
    take: (key) => redis.getdel(key),
    async increment(key, ttlSeconds) {
      const results = await redis.multi().incr(key).expire(key, ttlSeconds, 'NX').exec();
      const count = results?.[0]?.[1];
      if (typeof count !== 'number') throw new Error('Redis INCR failed');
      return count;
    },
  };
}

/** In-process store for tests and single-instance development. */
export function memoryStore(now: () => number = Date.now): KeyValueStore {
  const data = new Map<string, { value: string; expiresAt: number }>();
  const live = (key: string) => {
    const entry = data.get(key);
    if (entry === undefined) return undefined;
    if (entry.expiresAt <= now()) {
      data.delete(key);
      return undefined;
    }
    return entry;
  };
  return {
    set(key, value, ttlSeconds) {
      data.set(key, { value, expiresAt: now() + ttlSeconds * 1000 });
      return Promise.resolve();
    },
    take(key) {
      const entry = live(key);
      data.delete(key);
      return Promise.resolve(entry?.value ?? null);
    },
    increment(key, ttlSeconds) {
      const entry = live(key);
      const count = Number(entry?.value ?? 0) + 1;
      data.set(key, {
        value: String(count),
        expiresAt: entry?.expiresAt ?? now() + ttlSeconds * 1000,
      });
      return Promise.resolve(count);
    },
  };
}
