import type { PlaybackStateWire, ServerMessage } from '@watchalong/protocol';
import { describe, expect, it } from 'vitest';
import { joined, snapshot } from '../test/fake-socket';
import { applyServerMessage, createRealtimeStores } from './stores';

const playback = (seq: number, status: PlaybackStateWire['status'] = 'paused') => ({
  mediaId: 'yt:dQw4w9WgXcQ',
  status,
  position: seq,
  at: 1000,
  rate: 1,
  seq,
});

describe('applyServerMessage', () => {
  it('a snapshot replaces presence and lobby count', () => {
    const stores = createRealtimeStores();
    applyServerMessage(stores, joined(1, 'stale'));
    applyServerMessage(
      stores,
      snapshot(4, [{ participantId: 'a', displayName: 'Asha', status: 'away' }], 2),
    );
    expect(stores.room.getState()).toMatchObject({
      participants: { a: { displayName: 'Asha', status: 'away' } },
      lobbyPending: 2,
    });
  });

  it('tracks joins, leaves and status, and is idempotent', () => {
    const stores = createRealtimeStores();
    const update: ServerMessage = {
      t: 'presence.update',
      seq: 2,
      d: { participantId: 'u1', status: 'away' },
    };
    applyServerMessage(stores, joined(1));
    applyServerMessage(stores, update);
    const once = stores.room.getState().participants;
    applyServerMessage(stores, update);
    // Same status again: the store object is untouched, so no re-render.
    expect(stores.room.getState().participants).toBe(once);
    // Re-joining keeps the known status.
    applyServerMessage(stores, joined(3, 'u1'));
    expect(stores.room.getState().participants.u1).toEqual({ displayName: 'u1', status: 'away' });

    applyServerMessage(stores, { t: 'presence.update', d: { participantId: 'x', status: 'away' } });
    expect(stores.room.getState().participants.x).toBeUndefined();

    const leave: ServerMessage = { t: 'presence.leave', seq: 4, d: { participantId: 'u1' } };
    applyServerMessage(stores, leave);
    const after = stores.room.getState().participants;
    applyServerMessage(stores, leave);
    expect(after).toEqual({});
    expect(stores.room.getState().participants).toBe(after);
  });

  it('keeps the newest playback state and records corrections', () => {
    const stores = createRealtimeStores();
    applyServerMessage(stores, { t: 'sync.state', seq: 1, d: playback(5, 'playing') });
    applyServerMessage(stores, { t: 'sync.state', seq: 2, d: playback(3) });
    expect(stores.sync.getState().playback?.seq).toBe(5);

    // An older snapshot does not roll playback back; a newer one does move it on.
    applyServerMessage(stores, snapshot(3, [], 0, playback(4)));
    expect(stores.sync.getState().playback?.seq).toBe(5);
    applyServerMessage(stores, snapshot(9, [], 0, playback(6)));
    expect(stores.sync.getState().playback?.seq).toBe(6);
    // Nothing loaded any more on the server.
    applyServerMessage(stores, snapshot(10));
    expect(stores.sync.getState().playback).toBeNull();

    applyServerMessage(
      stores,
      { t: 'sync.correct', d: { kind: 'rate', rate: 1.05, durationMs: 5000 } },
      42,
    );
    expect(stores.sync.getState().correction).toEqual({
      kind: 'rate',
      rate: 1.05,
      durationMs: 5000,
      receivedAt: 42,
    });
  });

  it('applies lobby counts and ignores client-level messages', () => {
    const stores = createRealtimeStores();
    applyServerMessage(stores, { t: 'room.lobby', seq: 1, d: { pending: 3 } });
    expect(stores.room.getState().lobbyPending).toBe(3);
    const before = { room: stores.room.getState(), sync: stores.sync.getState() };
    applyServerMessage(stores, { t: 'ack', d: { id: 'x', ok: true } });
    applyServerMessage(stores, { t: 'clock.pong', d: { t0: 1, ts: 2 } });
    expect({ room: stores.room.getState(), sync: stores.sync.getState() }).toEqual(before);
  });
});
