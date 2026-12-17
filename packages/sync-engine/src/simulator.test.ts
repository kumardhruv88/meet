import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  correctionEpisodes,
  driftQuantile,
  seededRandom,
  simulate,
  type SimClient,
} from './simulator.js';

/** Realistic clients: home networks, laptop clocks, slightly fast or slow players. */
const client = (supportsRate: fc.Arbitrary<boolean> = fc.constant(true)) =>
  fc.record<SimClient>({
    clockOffsetMs: fc.integer({ min: -5_000, max: 5_000 }),
    clockSkewPpm: fc.integer({ min: -100, max: 100 }),
    playerSkew: fc.double({ min: -0.002, max: 0.002, noNaN: true }),
    baseDelayMs: fc.integer({ min: 5, max: 150 }),
    jitterMs: fc.integer({ min: 0, max: 60 }),
    supportsRate,
    seekLatencyMs: fc.integer({ min: 0, max: 400 }),
    initialErrorSec: fc.double({ min: -5, max: 5, noNaN: true }),
  });

const SETTLE_MS = 40_000;

describe('seededRandom', () => {
  it('is deterministic per seed and stays in [0, 1)', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    const values = Array.from({ length: 1_000 }, () => a());
    expect(values).toEqual(Array.from({ length: 1_000 }, () => b()));
    expect(values.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(seededRandom(43)()).not.toBe(values[0]);
  });
});

describe('sync simulator', () => {
  it('is deterministic: the same scenario gives the same traces', () => {
    const spec: SimClient = {
      clockOffsetMs: 1234,
      clockSkewPpm: 40,
      playerSkew: 0.001,
      baseDelayMs: 40,
      jitterMs: 30,
      supportsRate: true,
      seekLatencyMs: 200,
      initialErrorSec: 1.2,
    };
    const scenario = { seed: 7, clients: [spec, spec], durationMs: 10_000 };
    expect(simulate(scenario)).toEqual(simulate(scenario));
  });

  it('converges: drift p95 stays under 150 ms once settled, and nothing oscillates', async () => {
    await fc.assert(
      fc.property(
        fc.integer(),
        fc.array(client(), { minLength: 1, maxLength: 6 }),
        (seed, clients) => {
          const { traces } = simulate({ seed, clients, durationMs: 100_000 });
          for (const trace of traces) {
            expect(driftQuantile(trace, SETTLE_MS, 0.95)).toBeLessThan(0.15);
            expect(driftQuantile(trace, SETTLE_MS, 1)).toBeLessThan(0.25);
            // No seeks after settling, and at most a few gentle nudges per minute.
            expect(trace.some((s) => s.t >= SETTLE_MS && s.correction === 'seek')).toBe(false);
            expect(correctionEpisodes(trace, SETTLE_MS)).toBeLessThanOrEqual(6);
          }
        },
      ),
      { numRuns: 60 },
    );
  });

  it('players that cannot change rate stay within the seek threshold', async () => {
    await fc.assert(
      fc.property(fc.integer(), client(fc.constant(false)), (seed, spec) => {
        const { traces } = simulate({ seed, clients: [spec], durationMs: 100_000 });
        const trace = traces[0] ?? [];
        expect(driftQuantile(trace, SETTLE_MS, 1)).toBeLessThan(0.65);
      }),
      { numRuns: 40 },
    );
  });

  it('follows pauses and seeks: everyone settles again after each change', async () => {
    await fc.assert(
      fc.property(
        fc.integer(),
        fc.array(client(), { minLength: 2, maxLength: 4 }),
        (seed, clients) => {
          const { traces } = simulate({
            seed,
            clients,
            durationMs: 120_000,
            events: [
              { mediaId: 'sim:media', status: 'paused', position: 40, at: 40_000, rate: 1, seq: 1 },
              // Resume from a seek, scheduled 300 ms ahead so everyone starts together.
              {
                mediaId: 'sim:media',
                status: 'playing',
                position: 300,
                at: 50_300,
                rate: 1,
                seq: 2,
              },
            ],
          });
          for (const trace of traces) {
            // Paused: everyone sits on the pause point.
            const paused = trace.filter((s) => s.t >= 45_000 && s.t < 50_000);
            expect(Math.max(...paused.map((s) => Math.abs(s.drift)))).toBeLessThan(0.15);
            expect(driftQuantile(trace, 60_000, 0.95)).toBeLessThan(0.15);
          }
        },
      ),
      { numRuns: 30 },
    );
  });

  it('measures correction episodes and empty traces', () => {
    expect(driftQuantile([], 0, 0.95)).toBe(0);
    expect(
      correctionEpisodes(
        [
          { t: 0, drift: 0, correction: 'rate' },
          { t: 1, drift: 0, correction: 'rate' },
          { t: 2, drift: 0, correction: 'none' },
          { t: 3, drift: 0, correction: 'seek' },
        ],
        0,
      ),
    ).toBe(2);
  });
});
