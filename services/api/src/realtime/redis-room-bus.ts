import { randomUUID } from 'node:crypto';
import type { ServerMessage } from '@watchalong/protocol';
import type { PlaybackState } from '@watchalong/sync-engine';
import type { Redis } from 'ioredis';
import { REPLAY_LIMIT, type BusMessage, type Participant, type RoomBus } from './room-bus.js';

const LOCK_TTL_MS = 5_000;
const LOCK_WAIT_MS = 3_000;
const ROOM_TTL_SECONDS = 24 * 60 * 60;
const RELEASE_LOCK = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;

interface PresenceEntry {
  displayName: string;
  status: Participant['status'];
  connections: number;
}

/**
 * Redis-backed bus (docs/08 §3 keyspace). `redis` carries the app key prefix;
 * `subscriber` is a dedicated connection (a subscribed client can't run commands).
 * Pub/sub channels are not prefixed by ioredis, so the prefix is added by hand.
 */
export function redisRoomBus(redis: Redis, subscriber: Redis, prefix: string): RoomBus {
  const channel = `${prefix}rt:bus`;
  const listeners = new Set<(m: BusMessage) => void>();
  let subscribed: Promise<unknown> | undefined;
  const k = {
    lock: (id: string) => `room:${id}:lock`,
    state: (id: string) => `room:${id}:state`,
    seq: (id: string) => `room:${id}:seq`,
    events: (id: string) => `room:${id}:events`,
    presence: (id: string) => `room:${id}:presence`,
  };

  subscriber.on('message', (ch: string, raw: string) => {
    if (ch !== channel) return;
    const message = JSON.parse(raw) as BusMessage;
    for (const l of listeners) l(message);
  });
  const fanOut = (m: BusMessage) => redis.publish(channel, JSON.stringify(m));

  const bus: RoomBus = {
    async withLock(roomId, fn) {
      const token = randomUUID();
      // The wait budget starts after the first attempt, so a slow (re)connect isn't counted.
      let deadline: number | undefined;
      while ((await redis.set(k.lock(roomId), token, 'PX', LOCK_TTL_MS, 'NX')) !== 'OK') {
        deadline ??= Date.now() + LOCK_WAIT_MS;
        if (Date.now() > deadline) throw new Error(`Room ${roomId} is busy`);
        await new Promise((r) => setTimeout(r, 20 + Math.random() * 30));
      }
      try {
        return await fn();
      } finally {
        await redis.eval(RELEASE_LOCK, 1, k.lock(roomId), token);
      }
    },
    async getPlayback(roomId) {
      const raw = await redis.get(k.state(roomId));
      return raw === null ? null : (JSON.parse(raw) as PlaybackState);
    },
    async setPlayback(roomId, state) {
      await redis.set(k.state(roomId), JSON.stringify(state), 'EX', ROOM_TTL_SECONDS);
    },
    async currentSeq(roomId) {
      return Number((await redis.get(k.seq(roomId))) ?? 0);
    },
    async publish(roomId, event) {
      const seq = await redis.incr(k.seq(roomId));
      const message = { ...event, seq, ts: Date.now() } as ServerMessage;
      await redis
        .multi()
        .xadd(
          k.events(roomId),
          'MAXLEN',
          '~',
          String(REPLAY_LIMIT),
          '*',
          'm',
          JSON.stringify(message),
        )
        .expire(k.events(roomId), ROOM_TTL_SECONDS)
        .expire(k.seq(roomId), ROOM_TTL_SECONDS)
        .exec();
      await fanOut({ kind: 'event', roomId, message });
      return message;
    },
    async broadcast(roomId, event) {
      await fanOut({ kind: 'event', roomId, message: event as ServerMessage });
    },
    async replay(roomId, afterSeq) {
      const current = await bus.currentSeq(roomId);
      if (afterSeq > current) return null;
      if (afterSeq === current) return [];
      const entries = await redis.xrange(k.events(roomId), '-', '+');
      const messages = entries.map(([, fields]) => JSON.parse(fields[1] ?? '{}') as ServerMessage);
      const first = messages[0]?.seq ?? current + 1;
      if (afterSeq < first - 1) return null;
      return messages.filter((m) => (m.seq ?? 0) > afterSeq);
    },
    async kick(roomId, userId) {
      await fanOut({ kind: 'kick', roomId, userId });
    },
    presenceJoin(roomId, userId, displayName) {
      return bus.withLock(roomId, async () => {
        const raw = await redis.hget(k.presence(roomId), userId);
        const entry = raw === null ? null : (JSON.parse(raw) as PresenceEntry);
        const next: PresenceEntry = {
          displayName,
          status: entry?.status ?? 'active',
          connections: (entry?.connections ?? 0) + 1,
        };
        await redis.hset(k.presence(roomId), userId, JSON.stringify(next));
        await redis.expire(k.presence(roomId), ROOM_TTL_SECONDS);
        return entry === null;
      });
    },
    presenceLeave(roomId, userId) {
      return bus.withLock(roomId, async () => {
        const raw = await redis.hget(k.presence(roomId), userId);
        if (raw === null) return false;
        const entry = JSON.parse(raw) as PresenceEntry;
        if (entry.connections > 1) {
          await redis.hset(
            k.presence(roomId),
            userId,
            JSON.stringify({ ...entry, connections: entry.connections - 1 }),
          );
          return false;
        }
        await redis.hdel(k.presence(roomId), userId);
        return true;
      });
    },
    async presenceStatus(roomId, userId, status) {
      await bus.withLock(roomId, async () => {
        const raw = await redis.hget(k.presence(roomId), userId);
        if (raw === null) return;
        await redis.hset(
          k.presence(roomId),
          userId,
          JSON.stringify({ ...(JSON.parse(raw) as PresenceEntry), status }),
        );
      });
    },
    async participants(roomId) {
      const all = await redis.hgetall(k.presence(roomId));
      return Object.entries(all).map(([participantId, raw]) => {
        const e = JSON.parse(raw) as PresenceEntry;
        return { participantId, displayName: e.displayName, status: e.status };
      });
    },
    onMessage(listener) {
      subscribed ??= subscriber.subscribe(channel);
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async close() {
      await subscriber.quit().catch(() => undefined);
    },
  };
  return bus;
}
