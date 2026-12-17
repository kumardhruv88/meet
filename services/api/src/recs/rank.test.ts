import type { TasteSignal } from '@watchalong/db';
import { describe, expect, it, vi } from 'vitest';
import { hashEmbedder, miniLmEmbedder, normalize } from './embedder.js';
import {
  bayesian,
  embeddingText,
  freshness,
  leastMisery,
  meanVector,
  mmr,
  quality,
  score,
  tasteVector,
  weightOf,
  type Candidate,
} from './rank.js';

const now = new Date('2026-12-01T00:00:00Z');
const sig = (
  externalId: string,
  kind: TasteSignal['kind'],
  daysAgo = 0,
  rating?: number,
): TasteSignal => ({
  externalId,
  name: externalId,
  kind,
  at: new Date(now.getTime() - daysAgo * 86_400_000),
  ...(rating === undefined ? {} : { rating }),
});
const cand = (externalId: string, vector: number[], extra: Partial<Candidate> = {}): Candidate => ({
  externalId,
  vector: normalize(vector),
  rating: null,
  votes: null,
  year: null,
  friends: 0,
  because: null,
  ...extra,
});

describe('hash embedder', () => {
  it('is deterministic, normalized and puts similar text closer', async () => {
    const e = hashEmbedder();
    const [a, b, c, empty] = await e.embed([
      'space station astronauts survive in orbit',
      'astronauts survive on a space station',
      'a romantic comedy about cooking in Paris',
      '',
    ]);
    const dot = (x: number[] = [], y: number[] = []) =>
      x.reduce((s, v, i) => s + v * (y[i] ?? 0), 0);
    expect(dot(a, a)).toBeCloseTo(1);
    expect(dot(a, b)).toBeGreaterThan(dot(a, c));
    expect(empty?.every((x) => x === 0)).toBe(true);
    expect(e.model).toBe('hash-384');
  });

  it('MiniLM falls back to hashing when the model cannot load', async () => {
    vi.doMock('@huggingface/transformers', () => {
      throw new Error('offline');
    });
    const onError = vi.fn();
    const e = miniLmEmbedder(onError, 'unused');
    const [v] = await e.embed(['hello world']);
    expect(v).toHaveLength(384);
    expect(onError).toHaveBeenCalled();
    expect(e.model).toBe('hash-384');
    vi.doUnmock('@huggingface/transformers');
  });
});

describe('ranking', () => {
  it('weights signals, decays them and subtracts dislikes', () => {
    expect(weightOf(sig('a', 'rated', 0, 5))).toBe(1);
    expect(weightOf(sig('a', 'rated', 0, 1))).toBe(-1);
    expect(weightOf(sig('a', 'rated'))).toBe(0);
    const vectors = new Map([
      ['sci', [1, 0]],
      ['romcom', [0, 1]],
    ]);
    const taste = tasteVector([sig('sci', 'watched'), sig('romcom', 'down')], vectors, now);
    expect(taste?.[0]).toBeGreaterThan(0.7);
    expect(taste?.[1]).toBeLessThan(0);
    // Old likes count for less than fresh ones.
    const mixed = tasteVector([sig('sci', 'up', 240), sig('romcom', 'up', 0)], vectors, now);
    expect(mixed?.[1]).toBeGreaterThan(mixed?.[0] ?? 1);
    expect(tasteVector([sig('romcom', 'down')], vectors, now)).toBeNull();
    expect(tasteVector([sig('unknown', 'up')], vectors, now)).toBeNull();
  });

  it('scores quality, freshness and social, and explains why', () => {
    expect(bayesian(9.5, 12)).toBeLessThan(7);
    expect(bayesian(8.7, 2_000_000)).toBeCloseTo(8.7, 1);
    expect(quality(null, null)).toBe(0.4);
    expect(quality(9, 1_000_000)).toBeCloseTo(1, 2);
    expect(quality(8, null)).toBe(0.75);
    expect(freshness(2026, now)).toBe(1);
    expect(freshness(1990, now)).toBe(0);
    expect(freshness(null, now)).toBe(0.3);

    const taste = [1, 0];
    expect(score(cand('a', [1, 0.1], { because: 'Interstellar' }), taste, now).reason).toEqual({
      kind: 'because',
      name: 'Interstellar',
    });
    expect(score(cand('b', [0, 1], { friends: 2 }), taste, now).reason).toEqual({
      kind: 'friends',
      count: 2,
    });
    expect(score(cand('c', [0, 1], { rating: 8.8 }), taste, now).reason.kind).toBe('acclaimed');
    expect(score(cand('d', [1, 0.2]), taste, now).reason.kind).toBe('match');
    expect(score(cand('e', [0, 1], { year: 2026 }), taste, now).reason.kind).toBe('new');
    expect(score(cand('f', [0, 1]), null, now).reason.kind).toBe('popular');
    expect(score(cand('g', [1, 0]), taste, now).score).toBeGreaterThan(
      score(cand('h', [0, 1]), taste, now).score,
    );
  });

  it('diversifies with MMR and guards groups with least misery', () => {
    const scored = [
      { ...score(cand('t1', [1, 0, 0]), [1, 0, 0], now), score: 1 },
      { ...score(cand('t2', [1, 0.05, 0]), [1, 0, 0], now), score: 0.99 },
      { ...score(cand('c1', [0, 1, 0]), [1, 0, 0], now), score: 0.8 },
    ];
    expect(mmr(scored, 2).map((s) => s.item.externalId)).toEqual(['t1', 'c1']);
    expect(mmr(scored, 2, 1).map((s) => s.item.externalId)).toEqual(['t1', 't2']);

    const pool = [
      cand('both', [1, 1]),
      cand('aOnly', [1, -1]),
      cand('bOnly', [-1, 1]),
      cand('x', [1, 0.5]),
      cand('y', [0.5, 1]),
    ];
    const kept = leastMisery(pool, [normalize([1, 0]), normalize([0, 1])]).map((c) => c.externalId);
    expect(kept).not.toContain('aOnly');
    expect(kept).not.toContain('bOnly');
    expect(kept).toContain('both');
    expect(leastMisery(pool, [[1, 0]])).toHaveLength(5);
    expect(meanVector([])).toBeNull();
    expect(
      meanVector([
        [1, 0],
        [0, 1],
      ])?.[0],
    ).toBeCloseTo(Math.SQRT1_2);
    expect(
      embeddingText({ name: 'Heat', overview: '', genres: ['Crime'], people: ['Michael Mann'] }),
    ).toBe('Heat. Crime. Michael Mann');
  });
});
