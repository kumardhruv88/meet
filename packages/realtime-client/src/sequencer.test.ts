import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MAX_HELD, Sequencer } from './sequencer.js';

const ev = (seq?: number) => ({ seq, name: `e${String(seq)}` });
const seqs = (ms: { seq?: number | undefined }[]) => ms.map((m) => m.seq);

describe('Sequencer', () => {
  it('holds everything until the first snapshot, then releases what follows it', () => {
    const s = new Sequencer<ReturnType<typeof ev>>();
    expect(s.push(ev(3))).toEqual({ deliver: [], gap: false });
    expect(s.push(ev(2)).deliver).toEqual([]);
    expect(s.held).toBe(2);
    // Snapshot at 2 already includes event 2; 3 comes right after it.
    expect(seqs(s.reset(2))).toEqual([3]);
    expect(s.lastSeq).toBe(3);
    expect(s.held).toBe(0);
  });

  it('delivers in order, drops duplicates and reports gaps', () => {
    const s = new Sequencer<ReturnType<typeof ev>>();
    s.reset(0);
    expect(seqs(s.push(ev(1)).deliver)).toEqual([1]);
    expect(s.push(ev(1))).toEqual({ deliver: [], gap: false });
    expect(s.push(ev(3))).toEqual({ deliver: [], gap: true });
    expect(s.push(ev(3)).gap).toBe(true);
    expect(seqs(s.push(ev(2)).deliver)).toEqual([2, 3]);
    expect(s.push(ev(4)).gap).toBe(false);
  });

  it('passes unsequenced messages straight through', () => {
    const s = new Sequencer<ReturnType<typeof ev>>();
    expect(seqs(s.push(ev()).deliver)).toEqual([undefined]);
    s.reset(0);
    s.push(ev(2));
    expect(s.push(ev())).toMatchObject({ deliver: [{ seq: undefined }], gap: true });
  });

  it('a newer snapshot skips what it already covers', () => {
    const s = new Sequencer<ReturnType<typeof ev>>();
    s.reset(5);
    s.push(ev(9));
    s.push(ev(7));
    expect(seqs(s.reset(8))).toEqual([9]);
    expect(s.held).toBe(0);
  });

  it('flags overflow when too much is held behind a gap', () => {
    const s = new Sequencer<ReturnType<typeof ev>>();
    s.reset(0);
    for (let i = 2; i <= MAX_HELD + 2; i++) s.push(ev(i));
    expect(s.overflowing).toBe(true);
  });

  it('property: any arrival order with duplicates delivers 1..n exactly once, in order', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 60 }).chain((n) =>
          fc.tuple(
            fc.constant(n),
            // Every event at least once, some twice, in any order.
            fc
              .tuple(
                fc.shuffledSubarray(
                  Array.from({ length: n }, (_, i) => i + 1),
                  { minLength: 0 },
                ),
                fc.constant(Array.from({ length: n }, (_, i) => i + 1)),
              )
              .chain(([dupes, all]) =>
                fc.shuffledSubarray([...all, ...dupes], {
                  minLength: all.length + dupes.length,
                }),
              ),
          ),
        ),
        ([n, arrivals]) => {
          const s = new Sequencer<ReturnType<typeof ev>>();
          s.reset(0);
          const delivered: number[] = [];
          for (const seq of arrivals) {
            for (const m of s.push(ev(seq)).deliver) delivered.push(m.seq ?? -1);
          }
          expect(delivered).toEqual(Array.from({ length: n }, (_, i) => i + 1));
          expect(s.held).toBe(0);
        },
      ),
    );
  });

  it('property: a snapshot at k mid-stream never re-delivers or skips', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 40 }).chain((n) =>
          fc.tuple(
            fc.constant(n),
            fc.integer({ min: 0, max: n }),
            fc.shuffledSubarray(
              Array.from({ length: n }, (_, i) => i + 1),
              { minLength: n },
            ),
            fc.integer({ min: 0, max: n }),
          ),
        ),
        ([n, k, arrivals, snapshotAfter]) => {
          const s = new Sequencer<ReturnType<typeof ev>>();
          const delivered: number[] = [];
          const take = (ms: { seq?: number | undefined }[]) => {
            for (const m of ms) delivered.push(m.seq ?? -1);
          };
          arrivals.forEach((seq, i) => {
            if (i === snapshotAfter) take(s.reset(k));
            take(s.push(ev(seq)).deliver);
          });
          if (snapshotAfter >= arrivals.length) take(s.reset(k));
          expect(delivered).toEqual(Array.from({ length: n - k }, (_, i) => k + i + 1));
        },
      ),
    );
  });
});
