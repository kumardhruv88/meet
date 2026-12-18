import { describe, expect, it } from 'vitest';
import { ludo } from '../ludo/rules.js';
import { commitSeed, newSeed, verifySeed } from './commit.js';
import { playout, replay } from './harness.js';

describe('commit-reveal', () => {
  it('commits to a fresh seed and verifies it', async () => {
    const seed = newSeed();
    expect(seed).toMatch(/^[0-9a-f]{64}$/);
    expect(newSeed()).not.toBe(seed);
    const commitment = await commitSeed(seed);
    expect(commitment).toMatch(/^[0-9a-f]{64}$/);
    expect(await verifySeed(seed, commitment.toUpperCase())).toBe(true);
    expect(await verifySeed(`${seed}x`, commitment)).toBe(false);
    expect(await commitSeed('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('harness', () => {
  it('rejects invalid replays and stops playouts at the step cap', () => {
    expect(() => replay(ludo, ['a', 'b'], 's', [{ player: 'b', move: { type: 'roll' } }])).toThrow(
      /step 0: NOT_YOUR_TURN/,
    );
    const short = playout(
      ludo,
      ['a', 'b'],
      's',
      (m) => m[0] ?? { type: 'roll' as const },
      undefined,
      5,
    );
    expect(short.steps).toHaveLength(5);
    expect(() =>
      playout(ludo, ['a', 'b'], 's', () => ({ type: 'move' as const, token: 9 })),
    ).toThrow(/illegal generated move/);
  });
});
