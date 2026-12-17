import type { Redis } from 'ioredis';
import type { KeyValueStore } from './kv.js';

/** Backed by ioredis; the client's keyPrefix namespaces every key. */
export function redisStore(redis: Redis): KeyValueStore {
  return {
    async set(key, value, ttlSeconds) {
      await redis.set(key, value, 'EX', ttlSeconds);
    },
    get: (key) => redis.get(key),
    take: (key) => redis.getdel(key),
    async increment(key, ttlSeconds) {
      const results = await redis.multi().incr(key).expire(key, ttlSeconds, 'NX').exec();
      const count = results?.[0]?.[1];
      if (typeof count !== 'number') throw new Error('Redis INCR failed');
      return count;
    },
  };
}
