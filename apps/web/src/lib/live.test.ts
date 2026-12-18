import { describe, expect, it } from 'vitest';
import { healthOf, kbps, liveFor, platformOf } from './live';

describe('live helpers', () => {
  it('computes bitrate between samples', () => {
    expect(kbps(null, { bytes: 1000, at: 1000 })).toBe(0);
    expect(kbps({ bytes: 0, at: 0 }, { bytes: 750_000, at: 1000 })).toBe(6000);
    expect(kbps({ bytes: 10, at: 1000 }, { bytes: 5, at: 2000 })).toBe(0);
  });

  it('grades health by frame rate and limitation', () => {
    expect(healthOf(60, 60, 'none')).toBe('good');
    expect(healthOf(58, 60, 'bandwidth')).toBe('fair');
    expect(healthOf(40, 60, undefined)).toBe('fair');
    expect(healthOf(12, 60, 'cpu')).toBe('poor');
  });

  it('formats uptime and platforms', () => {
    expect(liveFor(0, 65_000)).toBe('1:05');
    expect(liveFor(0, 3_723_000)).toBe('1:02:03');
    expect(liveFor(5000, 0)).toBe('0:00');
    expect(platformOf('kick').needsUrl).toBe(true);
  });
});
