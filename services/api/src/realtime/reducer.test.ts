import { describe, expect, it } from 'vitest';
import { START_DELAY_MS, reducePlayback } from './reducer.js';

const loaded = reducePlayback(null, { op: 'load', mediaId: 'yt:abc' }, 1_000);
if (!loaded.ok) throw new Error('load failed');
const paused = loaded.state;

describe('reducePlayback', () => {
  it('needs media before anything else', () => {
    expect(reducePlayback(null, { op: 'play' }, 0)).toEqual({ ok: false, reason: 'no-media' });
  });

  it('play schedules a shared start a little in the future', () => {
    const r = reducePlayback(paused, { op: 'play' }, 2_000);
    expect(r).toMatchObject({
      ok: true,
      state: { status: 'playing', position: 0, at: 2_000 + START_DELAY_MS, seq: 2 },
    });
  });

  it('pause freezes the position reached so far', () => {
    const playing = reducePlayback(paused, { op: 'play' }, 0);
    if (!playing.ok) throw new Error();
    const r = reducePlayback(playing.state, { op: 'pause' }, START_DELAY_MS + 10_000);
    expect(r).toMatchObject({ ok: true, state: { status: 'paused', position: 10 } });
  });

  it('ignores a redundant play, keeps seq monotonic, rate re-anchors', () => {
    const playing = reducePlayback(paused, { op: 'play' }, 0);
    if (!playing.ok) throw new Error();
    expect(reducePlayback(playing.state, { op: 'play' }, 1)).toEqual({
      ok: false,
      reason: 'unchanged',
    });
    const faster = reducePlayback(playing.state, { op: 'rate', rate: 2 }, START_DELAY_MS + 4_000);
    expect(faster).toMatchObject({ ok: true, state: { rate: 2, position: 4, seq: 3 } });
    const seek = reducePlayback(playing.state, { op: 'seek', position: 60 }, 5_000);
    expect(seek).toMatchObject({
      ok: true,
      state: { status: 'playing', position: 60, at: 5_000 + START_DELAY_MS },
    });
  });
});
