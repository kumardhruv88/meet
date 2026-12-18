import { describe, expect, it } from 'vitest';
import { EMPTY_COUNTERS, digest, noteDrift, readCounters, takeDrift } from './qoe';

const report = (freeze: number, concealed: number, total: number, rtt?: number) => [
  { type: 'inbound-rtp', kind: 'video', totalFreezesDuration: freeze },
  { type: 'inbound-rtp', kind: 'audio', concealedSamples: concealed, totalSamplesReceived: total },
  ...(rtt === undefined
    ? []
    : [{ type: 'candidate-pair', nominated: true, currentRoundTripTime: rtt }]),
  { type: 'candidate-pair', nominated: false, currentRoundTripTime: 9 },
];

describe('qoe digests', () => {
  it('diffs two readings into ratios over the window', () => {
    const prev = readCounters(report(1, 100, 48_000), 30);
    const next = readCounters(report(1.6, 340, 96_000, 0.084), 30);
    expect(digest('content', prev, next)).toEqual({
      kind: 'content',
      freezeRatio: 0.02,
      concealmentRatio: 0.005,
      rttMs: 84,
    });
  });

  it('sums several tracks and skips windows with nothing measured', () => {
    const both = readCounters(report(0, 0, 0), 30, readCounters(report(0, 0, 0), 30));
    expect(both.videoSeconds).toBe(60);
    expect(digest('call', EMPTY_COUNTERS, EMPTY_COUNTERS)).toBeNull();
    // A replaced track resets its counters: no negative ratios.
    const reset = readCounters(report(0, 0, 10), 30);
    expect(digest('call', readCounters(report(5, 50, 100), 30), reset)).toBeNull();
  });

  it('ignores junk values', () => {
    const odd = readCounters([{ type: 'inbound-rtp', kind: 'audio', concealedSamples: 'x' }], 30);
    expect(odd.concealedSamples).toBe(0);
  });
});

describe('sync drift', () => {
  it('reports the p95 of absolute drift once per window', () => {
    expect(takeDrift()).toBeNull();
    for (let i = 0; i < 19; i++) noteDrift(-0.02);
    noteDrift(0.4);
    noteDrift(Number.NaN);
    expect(takeDrift()).toBe(400);
    expect(takeDrift()).toBeNull();
    for (let i = 0; i < 130; i++) noteDrift(0.01);
    expect(takeDrift()).toBe(10);
  });
});
