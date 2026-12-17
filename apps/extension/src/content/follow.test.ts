import type { PlaybackState } from '@watchalong/sync-engine';
import { describe, expect, it } from 'vitest';
import { follow } from './follow';

const base: PlaybackState = {
  mediaId: 'netflix:1',
  status: 'playing',
  position: 100,
  at: 10_000,
  rate: 1,
  seq: 1,
};

describe('follow', () => {
  it('counts down, then starts, then seeks when far off', () => {
    const player = { time: 100, paused: true, adPlaying: false };
    expect(follow(base, 8_100, player, false)).toEqual({ actions: [], countdown: 2 });
    expect(follow(base, 10_000, player, false).actions).toEqual([{ kind: 'play' }]);
    const far = follow(base, 20_000, { ...player, time: 50, paused: false }, false);
    expect(far.actions[0]).toMatchObject({ kind: 'seek' });
  });

  it('pauses with the room and never fights an ad', () => {
    const paused = { ...base, status: 'paused' as const };
    expect(follow(paused, 20_000, { time: 103, paused: false, adPlaying: false }, true)).toEqual({
      actions: [{ kind: 'pause' }, { kind: 'seek', position: 100 }],
      countdown: null,
    });
    expect(follow(base, 20_000, { time: 0, paused: true, adPlaying: true }, true).actions).toEqual(
      [],
    );
  });
});
