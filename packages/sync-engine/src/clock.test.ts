import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ClockSync, estimateFromSample } from './clock.js';

describe('estimateFromSample', () => {
  it('recovers the exact offset when network delay is symmetric', () => {
    // Server is 5 000 ms ahead; 40 ms each way.
    const t0 = 1_000;
    const serverTime = t0 + 40 + 5_000;
    const t1 = t0 + 80;
    expect(estimateFromSample({ t0, serverTime, t1 })).toEqual({ offset: 5_000, rtt: 80 });
  });

  it('handles a server clock that is behind the client', () => {
    expect(estimateFromSample({ t0: 10_000, serverTime: 7_010, t1: 10_020 })).toEqual({
      offset: -3_000,
      rtt: 20,
    });
  });

  it('rejects a pong that arrived before the ping was sent', () => {
    expect(() => estimateFromSample({ t0: 100, serverTime: 0, t1: 99 })).toThrow(RangeError);
  });

  it.each([
    [{ t0: Number.NaN, serverTime: 0, t1: 0 }],
    [{ t0: 0, serverTime: Number.POSITIVE_INFINITY, t1: 0 }],
    [{ t0: 0, serverTime: 0, t1: Number.NaN }],
  ])('rejects non-finite values %#', (sample) => {
    expect(() => estimateFromSample(sample)).toThrow(RangeError);
  });

  it('error never exceeds rtt/2 for any asymmetric delay (property)', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: -1e9, max: 1e9 }), // true offset
        fc.integer({ min: 0, max: 1e12 }), // t0
        fc.integer({ min: 0, max: 2_000 }), // uplink delay
        fc.integer({ min: 0, max: 2_000 }), // downlink delay
        (trueOffset, t0, up, down) => {
          const serverTime = t0 + up + trueOffset;
          const t1 = t0 + up + down;
          const { offset, rtt } = estimateFromSample({ t0, serverTime, t1 });
          expect(Math.abs(offset - trueOffset)).toBeLessThanOrEqual(rtt / 2 + 1e-6);
        },
      ),
    );
  });
});

describe('ClockSync', () => {
  it('is not synced before the first sample', () => {
    const clock = new ClockSync();
    expect(clock.isSynced).toBe(false);
    expect(clock.estimate).toBeNull();
    expect(() => clock.toServerTime(0)).toThrow(/not synchronised/);
    expect(() => clock.toLocalTime(0)).toThrow(/not synchronised/);
  });

  it('uses the sample with the lowest round-trip time', () => {
    const clock = new ClockSync();
    clock.addSample({ t0: 0, serverTime: 1_150, t1: 300 }); // rtt 300, offset 1000
    clock.addSample({ t0: 1_000, serverTime: 2_520, t1: 1_040 }); // rtt 40, offset 1500
    clock.addSample({ t0: 2_000, serverTime: 3_100, t1: 2_200 }); // rtt 200, offset 1000
    expect(clock.estimate).toEqual({ offset: 1_500, rtt: 40 });
  });

  it('drops samples that fall out of the window', () => {
    const clock = new ClockSync(2);
    clock.addSample({ t0: 0, serverTime: 15, t1: 10 }); // rtt 10, offset 10
    clock.addSample({ t0: 100, serverTime: 250, t1: 200 }); // rtt 100, offset 100
    expect(clock.estimate?.offset).toBe(10);
    clock.addSample({ t0: 300, serverTime: 450, t1: 400 }); // evicts the rtt-10 sample
    expect(clock.sampleCount).toBe(2);
    expect(clock.estimate).toEqual({ offset: 100, rtt: 100 });
  });

  it('converts between local and server time in both directions', () => {
    const clock = new ClockSync();
    clock.addSample({ t0: 0, serverTime: 5_020, t1: 40 }); // offset 5000
    expect(clock.toServerTime(1_000)).toBe(6_000);
    expect(clock.toLocalTime(6_000)).toBe(1_000);
  });

  it('can be reset', () => {
    const clock = new ClockSync();
    clock.addSample({ t0: 0, serverTime: 10, t1: 20 });
    clock.reset();
    expect(clock.isSynced).toBe(false);
  });

  it.each([0, -1, 1.5, Number.NaN])('rejects window size %s', (size) => {
    expect(() => new ClockSync(size)).toThrow(RangeError);
  });
});
