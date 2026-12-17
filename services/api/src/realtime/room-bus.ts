import type { ServerEventType, ServerMessage, ServerPayload } from '@watchalong/protocol';
import type { PlaybackState } from '@watchalong/sync-engine';

export interface Participant {
  participantId: string;
  displayName: string;
  status: 'active' | 'away';
}

export type BusMessage =
  | { kind: 'event'; roomId: string; message: ServerMessage }
  | { kind: 'kick'; roomId: string; userId: string };

export type Publishable = {
  [T in ServerEventType]: { t: T; d: ServerPayload<T> };
}[ServerEventType];

/** Events kept for resume (docs/07 §4: last 500). */
export const REPLAY_LIMIT = 500;

/**
 * Shared room state and fan-out across API instances. Redis in production
 * (lock + stream + pub/sub); in-memory for tests and a single process.
 */
export interface RoomBus {
  /** Serializes state changes for one room across every instance. */
  withLock<T>(roomId: string, fn: () => Promise<T>): Promise<T>;
  getPlayback(roomId: string): Promise<PlaybackState | null>;
  setPlayback(roomId: string, state: PlaybackState): Promise<void>;
  currentSeq(roomId: string): Promise<number>;
  /** Assigns the next room seq, stores the event for resume and delivers it everywhere. */
  publish(roomId: string, event: Publishable): Promise<ServerMessage>;
  /** Delivers an ephemeral event everywhere: no seq, not kept for resume (typing). */
  broadcast(roomId: string, event: Publishable): Promise<void>;
  /** Events after `afterSeq`, or null if they are no longer all available. */
  replay(roomId: string, afterSeq: number): Promise<ServerMessage[] | null>;
  kick(roomId: string, userId: string): Promise<void>;
  /** Returns true for the user's first connection in the room. */
  presenceJoin(roomId: string, userId: string, displayName: string): Promise<boolean>;
  /** Returns true when the user's last connection in the room closed. */
  presenceLeave(roomId: string, userId: string): Promise<boolean>;
  presenceStatus(roomId: string, userId: string, status: Participant['status']): Promise<void>;
  participants(roomId: string): Promise<Participant[]>;
  onMessage(listener: (message: BusMessage) => void): () => void;
  close(): Promise<void>;
}

interface PresenceEntry {
  displayName: string;
  status: Participant['status'];
  connections: number;
}

/** Single-process bus (tests, local development without Redis). */
export function memoryRoomBus(now: () => number = Date.now): RoomBus {
  const listeners = new Set<(m: BusMessage) => void>();
  const locks = new Map<string, Promise<unknown>>();
  const playback = new Map<string, PlaybackState>();
  const seqs = new Map<string, number>();
  const logs = new Map<string, ServerMessage[]>();
  const presence = new Map<string, Map<string, PresenceEntry>>();
  const emit = (m: BusMessage) => {
    for (const l of listeners) l(m);
  };
  const room = (id: string) => {
    let p = presence.get(id);
    if (p === undefined) presence.set(id, (p = new Map<string, PresenceEntry>()));
    return p;
  };

  return {
    withLock(roomId, fn) {
      const previous = locks.get(roomId) ?? Promise.resolve();
      const run = previous.then(fn, fn);
      locks.set(
        roomId,
        run.catch(() => undefined),
      );
      return run;
    },
    getPlayback: (roomId) => Promise.resolve(playback.get(roomId) ?? null),
    setPlayback(roomId, state) {
      playback.set(roomId, state);
      return Promise.resolve();
    },
    currentSeq: (roomId) => Promise.resolve(seqs.get(roomId) ?? 0),
    publish(roomId, event) {
      const seq = (seqs.get(roomId) ?? 0) + 1;
      seqs.set(roomId, seq);
      const message = { ...event, seq, ts: now() } as ServerMessage;
      const log = logs.get(roomId) ?? [];
      log.push(message);
      if (log.length > REPLAY_LIMIT) log.shift();
      logs.set(roomId, log);
      emit({ kind: 'event', roomId, message });
      return Promise.resolve(message);
    },
    broadcast(roomId, event) {
      emit({ kind: 'event', roomId, message: event as ServerMessage });
      return Promise.resolve();
    },
    replay(roomId, afterSeq) {
      const current = seqs.get(roomId) ?? 0;
      if (afterSeq > current) return Promise.resolve(null);
      const log = logs.get(roomId) ?? [];
      const first = log[0]?.seq ?? current + 1;
      if (afterSeq < first - 1) return Promise.resolve(null);
      return Promise.resolve(log.filter((m) => (m.seq ?? 0) > afterSeq));
    },
    kick(roomId, userId) {
      emit({ kind: 'kick', roomId, userId });
      return Promise.resolve();
    },
    presenceJoin(roomId, userId, displayName) {
      const entry = room(roomId).get(userId);
      room(roomId).set(userId, {
        displayName,
        status: entry?.status ?? 'active',
        connections: (entry?.connections ?? 0) + 1,
      });
      return Promise.resolve(entry === undefined);
    },
    presenceLeave(roomId, userId) {
      const entry = room(roomId).get(userId);
      if (entry === undefined) return Promise.resolve(false);
      if (entry.connections > 1) {
        entry.connections -= 1;
        return Promise.resolve(false);
      }
      room(roomId).delete(userId);
      return Promise.resolve(true);
    },
    presenceStatus(roomId, userId, status) {
      const entry = room(roomId).get(userId);
      if (entry !== undefined) entry.status = status;
      return Promise.resolve();
    },
    participants: (roomId) =>
      Promise.resolve(
        [...room(roomId)].map(([participantId, e]) => ({
          participantId,
          displayName: e.displayName,
          status: e.status,
        })),
      ),
    onMessage(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close: () => Promise.resolve(),
  };
}
