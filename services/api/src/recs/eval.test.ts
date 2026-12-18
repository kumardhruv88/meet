import { describe, expect, it } from 'vitest';
import { evaluate, fixture } from './eval.js';

/**
 * CI gate for recommendation quality (docs/19 §3.8): the pipeline must stay
 * within 5 % of the recorded baseline on the fixed synthetic dataset, and well
 * above chance (10 picks out of ~140 unseen titles ≈ 0.07 recall).
 */
const BASELINE = { recall: 0.241, ndcg: 0.128 };

describe('recommendation quality', () => {
  it('keeps Recall@10 and NDCG@10 at the baseline', async () => {
    const { titles, users } = fixture();
    const m = await evaluate(titles, users);
    expect(m.recall).toBeGreaterThanOrEqual(BASELINE.recall * 0.95);
    expect(m.ndcg).toBeGreaterThanOrEqual(BASELINE.ndcg * 0.95);
    expect(m.recall).toBeGreaterThan(0.07 * 2);
    expect(m.coverage).toBeGreaterThan(0.3);
  });
});
