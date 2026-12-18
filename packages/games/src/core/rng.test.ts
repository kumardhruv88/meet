import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createRng } from './rng.js';

const take = (seed: string, n: number) => {
  const rng = createRng(seed);
  return Array.from({ length: n }, () => rng.next());
};

describe('createRng', () => {
  it('is deterministic for the same seed', () => {
    expect(take('game-42', 50)).toEqual(take('game-42', 50));
  });

  it('produces different sequences for different seeds', () => {
    expect(take('game-42', 10)).not.toEqual(take('game-43', 10));
  });

  it('keeps a stable algorithm (golden values guard game replays)', () => {
    const rng = createRng('watchalong');
    const rolls = Array.from({ length: 10 }, () => rng.int(1, 6));
    expect(rolls).toMatchInlineSnapshot(`
      [
        1,
        4,
        6,
        2,
        2,
        2,
        3,
        3,
        5,
        2,
      ]
    `);
  });

  it('rejects an empty seed', () => {
    expect(() => createRng('')).toThrow(RangeError);
  });

  describe('next', () => {
    it('stays within [0, 1)', async () => {
      await fc.assert(
        fc.property(fc.string({ minLength: 1 }), (seed) => {
          const rng = createRng(seed);
          for (let i = 0; i < 100; i++) {
            const x = rng.next();
            expect(x).toBeGreaterThanOrEqual(0);
            expect(x).toBeLessThan(1);
          }
        }),
      );
    });
  });

  describe('int', () => {
    it('stays within inclusive bounds (property)', async () => {
      await fc.assert(
        fc.property(
          fc.string({ minLength: 1 }),
          fc.integer({ min: -1_000_000, max: 1_000_000 }),
          fc.integer({ min: 0, max: 1_000_000 }),
          (seed, min, span) => {
            const rng = createRng(seed);
            for (let i = 0; i < 20; i++) {
              const x = rng.int(min, min + span);
              expect(Number.isInteger(x)).toBe(true);
              expect(x).toBeGreaterThanOrEqual(min);
              expect(x).toBeLessThanOrEqual(min + span);
            }
          },
        ),
      );
    });

    it('returns the only value when min equals max', () => {
      expect(createRng('s').int(7, 7)).toBe(7);
    });

    it('rolls a fair die (every face within 5 % of expected over 60 000 rolls)', () => {
      const rng = createRng('fairness');
      const counts = [0, 0, 0, 0, 0, 0];
      for (let i = 0; i < 60_000; i++) {
        const face = rng.int(1, 6) - 1;
        counts[face] = (counts[face] ?? 0) + 1;
      }
      for (const c of counts) {
        expect(c).toBeGreaterThan(9_500);
        expect(c).toBeLessThan(10_500);
      }
    });

    it.each([
      [1.5, 3],
      [1, Number.NaN],
      [5, 4],
      [0, 2 ** 32],
    ])('rejects invalid bounds (%s, %s)', (min, max) => {
      expect(() => createRng('s').int(min, max)).toThrow(RangeError);
    });
  });

  describe('pick', () => {
    it('returns an element of the array', () => {
      const items = ['a', 'b', 'c'] as const;
      expect(items).toContain(createRng('p').pick(items));
    });

    it('throws on an empty array', () => {
      expect(() => createRng('p').pick([])).toThrow(RangeError);
    });
  });

  describe('shuffle', () => {
    it('returns a permutation and does not mutate the input (property)', async () => {
      await fc.assert(
        fc.property(fc.string({ minLength: 1 }), fc.array(fc.integer()), (seed, items) => {
          const copy = items.slice();
          const shuffled = createRng(seed).shuffle(items);
          expect(items).toEqual(copy);
          expect(shuffled).toHaveLength(items.length);
          expect([...shuffled].sort((a, b) => a - b)).toEqual([...items].sort((a, b) => a - b));
        }),
      );
    });

    it('conserves a 52-card deck', () => {
      const deck = Array.from({ length: 52 }, (_, i) => i);
      const shuffled = createRng('deck').shuffle(deck);
      expect(new Set(shuffled).size).toBe(52);
      expect(shuffled).not.toEqual(deck);
    });
  });
});
