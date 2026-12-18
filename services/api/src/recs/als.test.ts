import { describe, expect, it } from 'vitest';
import { cfScore, choleskySolve, enoughData, predict, trainAls, type Interaction } from './als.js';

describe('choleskySolve', () => {
  it('solves a symmetric positive-definite system', () => {
    // A = [[4,2],[2,3]], x = [1,2] → b = [8,8]
    const x = choleskySolve(Float64Array.from([4, 2, 2, 3]), Float64Array.from([8, 8]), 2);
    expect(x[0]).toBeCloseTo(1, 10);
    expect(x[1]).toBeCloseTo(2, 10);
  });
});

describe('enoughData', () => {
  it('needs enough users with enough distinct titles', () => {
    const rows: Interaction[] = [];
    for (let u = 0; u < 3; u++)
      for (let i = 0; i < 5; i++)
        rows.push({ user: `u${String(u)}`, item: `t${String(i)}`, weight: 1 });
    rows.push({ user: 'u3', item: 't0', weight: 1 }, { user: 'u3', item: 't0', weight: 1 });
    expect(enoughData(rows, 3, 5)).toBe(true);
    expect(enoughData(rows, 4, 5)).toBe(false);
  });
});

describe('trainAls', () => {
  // Two taste clusters of 20 titles. Each user saw ~60% of their own cluster
  // and nothing from the other; the rest of their cluster is held out.
  const action = Array.from({ length: 20 }, (_, i) => `a${String(i)}`);
  const drama = Array.from({ length: 20 }, (_, i) => `d${String(i)}`);
  const seen = (u: number, i: number) => (u * 7 + i * 13) % 10 < 6;
  const rows: Interaction[] = [];
  for (let u = 0; u < 60; u++) {
    const cluster = u % 2 === 0 ? action : drama;
    cluster.forEach((item, i) => {
      if (seen(u, i)) rows.push({ user: `u${String(u)}`, item, weight: 1 + (i % 2) });
    });
  }
  rows.push({ user: 'u0', item: 'ignored', weight: 0 });
  // Tiny data needs strong regularization, or ALS memorizes the seen pairs.
  const options = { factors: 4, iterations: 10, lambda: 5 };
  const model = trainAls(rows, options);

  it('ranks held-out titles from a user’s own cluster above the other cluster (AUC > 0.95)', () => {
    let pairs = 0;
    let correct = 0;
    for (let u = 0; u < 60; u++) {
      const mine = u % 2 === 0 ? action : drama;
      const other = u % 2 === 0 ? drama : action;
      const user = model.users.get(`u${String(u)}`);
      const held = mine.filter((_, i) => !seen(u, i)).map((t) => predict(user, model.items.get(t)));
      const negatives = other.map((t) => predict(user, model.items.get(t)));
      for (const h of held)
        for (const n of negatives) {
          pairs++;
          if (h > n) correct++;
          else if (h === n) correct += 0.5;
        }
    }
    expect(correct / pairs).toBeGreaterThan(0.95);
  });

  it('skips non-positive weights, is deterministic and scores unknowns as 0', () => {
    expect(model.items.has('ignored')).toBe(false);
    expect(trainAls(rows, options).users.get('u1')).toEqual(model.users.get('u1'));
    expect(cfScore(undefined, [1])).toBe(0);
    expect(predict([2], undefined)).toBe(0);
    expect(cfScore([10], [10])).toBe(1);
    expect(cfScore([1], [-1])).toBe(0);
  });
});
