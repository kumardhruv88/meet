import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DRIFT_POLICY as P, decideCorrection, type Correction } from './drift.js';

describe('decideCorrection', () => {
  it('ignores drift within tolerance', () => {
    expect(decideCorrection({ localPosition: 10.08, expectedPosition: 10 }).kind).toBe('none');
    expect(decideCorrection({ localPosition: 9.91, expectedPosition: 10 }).kind).toBe('none');
  });

  it('slows down when ahead of the room', () => {
    const c = decideCorrection({ localPosition: 10.4, expectedPosition: 10 });
    expect(c).toMatchObject({ kind: 'rate' });
    expect(c.kind === 'rate' && c.rate).toBeCloseTo(0.92); // min(0.08, 0.4/4) = 0.08
  });

  it('speeds up when behind the room', () => {
    const c = decideCorrection({ localPosition: 9.8, expectedPosition: 10 });
    expect(c.kind === 'rate' && c.rate).toBeCloseTo(1.05); // 0.2/4
  });

  it('scales the corrected rate by the room rate', () => {
    const c = decideCorrection({ localPosition: 9.8, expectedPosition: 10, baseRate: 2 });
    expect(c.kind === 'rate' && c.rate).toBeCloseTo(2.1);
  });

  it('hard-seeks on large drift, aiming ahead by the seek latency', () => {
    expect(
      decideCorrection({ localPosition: 50, expectedPosition: 10, seekLatencySec: 0.4 }),
    ).toEqual({ kind: 'seek', drift: 40, position: 10.4 });
  });

  it('never seeks to a negative position', () => {
    const c = decideCorrection({ localPosition: 30, expectedPosition: 0 });
    expect(c).toMatchObject({ kind: 'seek', position: 0 });
  });

  it('uses the lower seek threshold for players without rate control', () => {
    expect(
      decideCorrection({ localPosition: 10.3, expectedPosition: 10, supportsRate: false }).kind,
    ).toBe('none');
    expect(
      decideCorrection({ localPosition: 10.6, expectedPosition: 10, supportsRate: false }).kind,
    ).toBe('seek');
  });

  it('keeps correcting below tolerance until drift settles (hysteresis)', () => {
    const input = { localPosition: 10.1, expectedPosition: 10 };
    expect(decideCorrection(input).kind).toBe('none');
    expect(decideCorrection({ ...input, correcting: true }).kind).toBe('rate');
    expect(
      decideCorrection({ localPosition: 10.04, expectedPosition: 10, correcting: true }).kind,
    ).toBe('none');
  });

  it.each([
    [{ localPosition: Number.NaN, expectedPosition: 0 }],
    [{ localPosition: 0, expectedPosition: Number.POSITIVE_INFINITY }],
    [{ localPosition: 0, expectedPosition: 0, baseRate: 0 }],
    [{ localPosition: 0, expectedPosition: 0, seekLatencySec: -1 }],
  ])('rejects invalid input %#', (input) => {
    expect(() => decideCorrection(input)).toThrow(RangeError);
  });

  it('rate corrections always move toward the room and stay within ±8 % (property)', async () => {
    await fc.assert(
      fc.property(
        fc.double({ min: 0, max: 10_000, noNaN: true }),
        fc.double({ min: -P.seekThresholdSec, max: P.seekThresholdSec, noNaN: true }),
        fc.double({ min: 0.25, max: 2, noNaN: true }),
        (expected, drift, baseRate) => {
          const c = decideCorrection({
            localPosition: expected + drift,
            expectedPosition: expected,
            baseRate,
          });
          if (c.kind !== 'rate') return;
          expect(c.rate).toBeGreaterThanOrEqual(baseRate * (1 - P.maxRateDelta) - 1e-9);
          expect(c.rate).toBeLessThanOrEqual(baseRate * (1 + P.maxRateDelta) + 1e-9);
          // ahead → slower than room, behind → faster than room
          expect(Math.sign(baseRate - c.rate)).toBe(Math.sign(c.drift));
        },
      ),
    );
  });

  it('converges from any drift below the seek threshold without seeking or overshooting (simulation)', async () => {
    await fc.assert(
      fc.property(
        fc.double({ min: -1.99, max: 1.99, noNaN: true }),
        fc.double({ min: 0.5, max: 2, noNaN: true }),
        (initialDrift, baseRate) => {
          const stepSec = 1; // clients evaluate drift once per second
          let expected = 100;
          let local = expected + initialDrift;
          let correcting = false;
          // Worst case (drift ≈ 2 s at 0.5× speed) closes 0.04 s/step, then decays geometrically.
          for (let step = 0; step < 120; step++) {
            const c: Correction = decideCorrection({
              localPosition: local,
              expectedPosition: expected,
              baseRate,
              correcting,
            });
            expect(c.kind).not.toBe('seek');
            if (c.kind === 'none' && Math.abs(c.drift) <= P.toleranceSec) {
              // Never overshoots past the tolerance on the other side.
              expect(Math.abs(c.drift)).toBeLessThanOrEqual(P.toleranceSec);
              return;
            }
            correcting = c.kind === 'rate';
            const rate = c.kind === 'rate' ? c.rate : baseRate;
            local += rate * stepSec;
            expected += baseRate * stepSec;
          }
          throw new Error(`did not converge from drift ${initialDrift}`);
        },
      ),
    );
  });
});
