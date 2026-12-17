import { describe, expect, it } from 'vitest';
import { expectedPosition, isNewerState, type PlaybackState } from './playback.js';

const base: PlaybackState = {
  mediaId: 'yt:abc',
  status: 'playing',
  position: 100,
  at: 10_000,
  rate: 1,
  seq: 1,
};

describe('expectedPosition', () => {
  it('advances with time while playing', () => {
    expect(expectedPosition(base, 12_500)).toBe(102.5);
  });

  it('respects the playback rate', () => {
    expect(expectedPosition({ ...base, rate: 1.5 }, 12_000)).toBe(103);
  });

  it('holds the position until a scheduled start time', () => {
    expect(expectedPosition(base, 9_700)).toBe(100);
  });

  it.each(['paused', 'buffering_barrier', 'ended'] as const)(
    'does not advance when %s',
    (status) => {
      expect(expectedPosition({ ...base, status }, 99_999)).toBe(100);
    },
  );

  it('rejects a non-finite clock reading', () => {
    expect(() => expectedPosition(base, Number.NaN)).toThrow(RangeError);
  });
});

describe('isNewerState', () => {
  it('accepts the first state', () => {
    expect(isNewerState(null, base)).toBe(true);
  });

  it('accepts only strictly higher sequence numbers', () => {
    expect(isNewerState(base, { ...base, seq: 2 })).toBe(true);
    expect(isNewerState(base, { ...base, seq: 1 })).toBe(false);
    expect(isNewerState({ ...base, seq: 5 }, { ...base, seq: 4 })).toBe(false);
  });
});
