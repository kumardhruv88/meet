/**
 * Deterministic, seedable random number generator for game rules (docs/10 §2).
 *
 * The server picks a seed from a CSPRNG at game start and publishes
 * `hash(seed)`; every dice roll and shuffle is then derived from the seed, so
 * the full game can be replayed and, after the seed is revealed, verified by
 * players (commit-reveal). Algorithm: cyrb128 string hash → sfc32 generator.
 * Not for cryptographic use; only the seed needs to be unpredictable.
 */

export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform integer in [min, max] (inclusive), without modulo bias. */
  int(min: number, max: number): number;
  /** Uniformly chosen element. Throws on an empty array. */
  pick<T>(items: readonly T[]): T;
  /** New array with the items in uniformly random order (Fisher–Yates). Input is not mutated. */
  shuffle<T>(items: readonly T[]): T[];
}

const UINT32_RANGE = 2 ** 32;

function cyrb128(input: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < input.length; i++) {
    const k = input.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

function sfc32(seed: [number, number, number, number]): () => number {
  let [a, b, c, d] = seed;
  return () => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return t >>> 0;
  };
}

export function createRng(seed: string): Rng {
  if (seed.length === 0) {
    throw new RangeError('seed must be a non-empty string');
  }
  const nextUint32 = sfc32(cyrb128(seed));
  // Discard the first outputs: sfc32 needs a few rounds to mix the state.
  for (let i = 0; i < 12; i++) nextUint32();

  const int = (min: number, max: number): number => {
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) {
      throw new RangeError('min and max must be safe integers');
    }
    if (min > max) throw new RangeError('min must not be greater than max');
    const range = max - min + 1;
    if (range > UINT32_RANGE) throw new RangeError('range must not exceed 2^32');
    // Rejection sampling: discard values from the incomplete top bucket.
    const limit = UINT32_RANGE - (UINT32_RANGE % range);
    let x = nextUint32();
    while (x >= limit) x = nextUint32();
    return min + (x % range);
  };

  return {
    next: () => nextUint32() / UINT32_RANGE,
    int,
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) throw new RangeError('cannot pick from an empty array');
      return items[int(0, items.length - 1)] as T;
    },
    shuffle<T>(items: readonly T[]): T[] {
      const out = items.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(0, i);
        const tmp = out[i] as T;
        out[i] = out[j] as T;
        out[j] = tmp;
      }
      return out;
    },
  };
}
