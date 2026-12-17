import type { PlaybackState as EnginePlaybackState } from '@watchalong/sync-engine';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  MAX_MESSAGE_LENGTH,
  decodeClientMessage,
  decodeServerMessage,
  encodeClientMessage,
  encodeServerMessage,
} from './codec.js';
import type { ClientMessage, PlaybackStateWire } from './events.js';
import { problem } from './problem.js';

const frame = (value: unknown) => JSON.stringify(value);

describe('decodeClientMessage', () => {
  it('accepts a valid sync command and keeps the client id', () => {
    const result = decodeClientMessage(
      frame({ t: 'sync.cmd', id: 'c1', d: { op: 'seek', position: 812.4 } }),
    );
    expect(result).toEqual({
      ok: true,
      message: { t: 'sync.cmd', id: 'c1', d: { op: 'seek', position: 812.4 } },
    });
  });

  it('applies payload defaults', () => {
    const result = decodeClientMessage(
      frame({ t: 'sync.report', d: { mediaId: 'yt:abc', position: 1, rate: 1, buffering: false } }),
    );
    expect(result.ok && result.message.t === 'sync.report' && result.message.d.adPlaying).toBe(
      false,
    );
  });

  it('rejects invalid JSON', () => {
    expect(decodeClientMessage('{nope')).toMatchObject({
      ok: false,
      error: { code: 'BAD_MESSAGE' },
    });
  });

  it('rejects oversized frames before parsing', () => {
    const big = 'x'.repeat(MAX_MESSAGE_LENGTH + 1);
    expect(decodeClientMessage(big)).toMatchObject({
      ok: false,
      error: { code: 'PAYLOAD_TOO_LARGE', status: 413 },
    });
  });

  it.each([
    [null],
    [[]],
    [{ d: {} }],
    [{ t: '', d: {} }],
    [{ t: 'x'.repeat(65), d: {} }],
    [{ t: 'clock.ping', id: '', d: {} }],
  ])('rejects a malformed envelope %#', (value) => {
    expect(decodeClientMessage(frame(value))).toMatchObject({
      ok: false,
      error: { code: 'BAD_MESSAGE' },
    });
  });

  it('rejects unknown event types, keeping the id for the ack', () => {
    expect(decodeClientMessage(frame({ t: 'chat.explode', id: 'c9', d: {} }))).toMatchObject({
      ok: false,
      id: 'c9',
      error: { code: 'BAD_MESSAGE', detail: 'unknown event type "chat.explode"' },
    });
  });

  it('does not treat Object prototype keys as event types', () => {
    for (const t of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(decodeClientMessage(frame({ t, d: {} })).ok).toBe(false);
    }
  });

  it('rejects server-only events sent by a client', () => {
    expect(decodeClientMessage(frame({ t: 'sync.state', d: {} })).ok).toBe(false);
  });

  it('reports field errors with d.-prefixed paths', () => {
    const result = decodeClientMessage(
      frame({ t: 'sync.cmd', id: 'c2', d: { op: 'rate', rate: 10 } }),
    );
    expect(result).toMatchObject({
      ok: false,
      id: 'c2',
      error: { code: 'VALIDATION_FAILED', status: 400, errors: [{ path: 'd.rate' }] },
    });
  });

  it.each([
    [{ op: 'seek' }],
    [{ op: 'seek', position: -1 }],
    [{ op: 'seek', position: 1e9 }],
    [{ op: 'load', mediaId: 'not a media id' }],
    [{ op: 'jump', position: 1 }],
    ['play'],
  ])('rejects invalid sync command %j', (d) => {
    expect(decodeClientMessage(frame({ t: 'sync.cmd', d })).ok).toBe(false);
  });

  it('labels a root-level payload error as d', () => {
    const result = decodeClientMessage(frame({ t: 'clock.ping', d: 5 }));
    expect(!result.ok && result.error.errors?.[0]?.path).toBe('d');
  });
});

describe('decodeServerMessage', () => {
  it('accepts sync state and acks with errors', () => {
    const state = {
      mediaId: 'yt:abc',
      status: 'playing',
      position: 10,
      at: 1_700_000_000_000,
      rate: 1,
      seq: 3,
    };
    expect(decodeServerMessage(frame({ t: 'sync.state', seq: 9, ts: 1, d: state }))).toEqual({
      ok: true,
      message: { t: 'sync.state', seq: 9, ts: 1, d: state },
    });
    const ack = { id: 'c1', ok: false, error: problem('FORBIDDEN') };
    expect(decodeServerMessage(frame({ t: 'ack', d: ack })).ok).toBe(true);
  });

  it('defaults the lobby count of an older snapshot and validates lobby updates', () => {
    const snap = decodeServerMessage(
      frame({ t: 'room.snapshot', d: { seq: 3, playback: null, participants: [] } }),
    );
    expect(snap.ok && snap.message.t === 'room.snapshot' && snap.message.d.lobbyPending).toBe(0);
    expect(decodeServerMessage(frame({ t: 'room.lobby', seq: 4, d: { pending: 2 } })).ok).toBe(
      true,
    );
    expect(decodeServerMessage(frame({ t: 'room.lobby', d: { pending: -1 } })).ok).toBe(false);
  });

  it('rejects a rate correction longer than 30 s', () => {
    expect(
      decodeServerMessage(
        frame({ t: 'sync.correct', d: { kind: 'rate', rate: 1.05, durationMs: 60_000 } }),
      ).ok,
    ).toBe(false);
  });
});

describe('chat events', () => {
  const id = '0193f1a2-7b3c-7d4e-8f5a-1b2c3d4e5f60';
  it('trims and defaults chat.send, and rejects empty or oversized text', () => {
    const ok = decodeClientMessage(
      frame({ t: 'chat.send', id: 'a', d: { clientId: 'c1', text: '  hi  ' } }),
    );
    expect(ok.ok && ok.message.t === 'chat.send' && ok.message.d).toEqual({
      clientId: 'c1',
      text: 'hi',
      spoiler: false,
    });
    expect(
      decodeClientMessage(frame({ t: 'chat.send', d: { clientId: 'c', text: '   ' } })).ok,
    ).toBe(false);
    expect(
      decodeClientMessage(frame({ t: 'chat.send', d: { clientId: 'c', text: 'x'.repeat(4001) } }))
        .ok,
    ).toBe(false);
  });

  it('lets a message be only a GIF, images or a poll, and validates polls', () => {
    const send = (d: object) =>
      decodeClientMessage(frame({ t: 'chat.send', d: { clientId: 'c', ...d } })).ok;
    expect(send({})).toBe(false);
    expect(send({ gifId: '123' })).toBe(true);
    expect(send({ gifId: 'https://evil.example/x.gif' })).toBe(false);
    expect(send({ attachmentIds: [id] })).toBe(true);
    expect(send({ poll: { question: 'Next?', options: ['A', 'B'] } })).toBe(true);
    expect(send({ poll: { question: 'Next?', options: ['A'] } })).toBe(false);
  });

  it('accepts emoji reactions only', () => {
    const react = (emoji: string) =>
      decodeClientMessage(frame({ t: 'chat.react', d: { messageId: id, emoji, on: true } })).ok;
    expect(react('🔥')).toBe(true);
    expect(react('👍🏽')).toBe(true);
    expect(react('👨‍👩‍👧')).toBe(true);
    expect(react('lol')).toBe(false);
    expect(react('<b>')).toBe(false);
  });
});

describe('encode', () => {
  it('round-trips client and server messages', () => {
    const msg: ClientMessage = { t: 'clock.ping', id: 'p1', d: { t0: 123 } };
    expect(decodeClientMessage(encodeClientMessage(msg))).toEqual({ ok: true, message: msg });
    const pong = encodeServerMessage({ t: 'clock.pong', d: { t0: 123, ts: 456 } });
    expect(decodeServerMessage(pong)).toEqual({
      ok: true,
      message: { t: 'clock.pong', d: { t0: 123, ts: 456 } },
    });
  });

  it('refuses to encode an invalid message', () => {
    const bad = { t: 'sync.cmd', d: { op: 'seek', position: -5 } } as ClientMessage;
    expect(() => encodeClientMessage(bad)).toThrow();
    expect(() => encodeServerMessage({ t: 'clock.pong', d: { t0: Number.NaN, ts: 1 } })).toThrow();
  });
});

describe('type compatibility', () => {
  it('wire PlaybackState matches the sync engine PlaybackState', () => {
    expectTypeOf<PlaybackStateWire>().toEqualTypeOf<{
      mediaId: string;
      status: EnginePlaybackState['status'];
      position: number;
      at: number;
      rate: number;
      seq: number;
      src?: string | undefined;
    }>();
    expectTypeOf<PlaybackStateWire>().toExtend<EnginePlaybackState>();
  });
});
