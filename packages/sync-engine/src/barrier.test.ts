import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  barrierStep,
  DEFAULT_BARRIER_CONFIG,
  initialBarrier,
  type BarrierAction,
  type BarrierEvent,
  type BarrierState,
} from './barrier.js';

function run(events: [number, BarrierEvent][]) {
  let state: BarrierState = initialBarrier;
  const log: [number, BarrierAction][] = [];
  for (const [now, event] of events) {
    const out = barrierStep(state, event, now);
    state = out.state;
    for (const a of out.actions) log.push([now, a]);
  }
  return { state, log };
}

const report = (memberId: string, buffering: boolean): BarrierEvent => ({
  type: 'report',
  memberId,
  buffering,
});
const tick: BarrierEvent = { type: 'tick' };

describe('buffering barrier', () => {
  it('pauses the room after 1.5 s of buffering and resumes 300 ms after everyone is ready', () => {
    const { state, log } = run([
      [0, report('a', true)],
      [1_000, tick],
      [1_500, tick],
      [1_600, report('b', true)],
      [2_000, report('a', false)],
      [2_500, tick],
      [3_000, report('b', false)],
    ]);
    expect(log).toEqual([
      [1_500, { kind: 'enter' }],
      [3_000, { kind: 'release', resumeAt: 3_300 }],
    ]);
    expect(state).toEqual(initialBarrier);
  });

  it('short hiccups never pause anyone', () => {
    const { log } = run([
      [0, report('a', true)],
      [1_000, report('a', false)],
      [5_000, tick],
    ]);
    expect(log).toEqual([]);
  });

  it('drops someone stuck for 15 s, and takes them back once they can play', () => {
    const { state, log } = run([
      [0, report('slow', true)],
      [1_500, tick],
      [14_999, tick],
      [15_000, tick],
      [20_000, tick],
      [25_000, report('slow', false)],
      [30_000, report('slow', true)],
    ]);
    expect(log).toEqual([
      [1_500, { kind: 'enter' }],
      [15_000, { kind: 'drop', memberId: 'slow' }],
      [15_000, { kind: 'release', resumeAt: 15_300 }],
    ]);
    expect(state.dropped).toEqual([]);
    expect(state.buffering).toEqual({ slow: 30_000 });
  });

  it('a dropped member who is still stuck does not pause the room again', () => {
    const { log } = run([
      [0, report('slow', true)],
      [15_000, tick],
      [40_000, tick],
    ]);
    expect(log.map(([, a]) => a.kind)).toEqual(['enter', 'drop', 'release']);
  });

  it('someone leaving releases the room', () => {
    const { log } = run([
      [0, report('a', true)],
      [2_000, tick],
      [3_000, { type: 'leave', memberId: 'a' }],
    ]);
    expect(log.at(-1)).toEqual([3_000, { kind: 'release', resumeAt: 3_300 }]);
  });

  it('rejects a non-finite time', () => {
    expect(() => barrierStep(initialBarrier, tick, Number.NaN)).toThrow(RangeError);
  });

  it('never deadlocks: once reports stop, the room is released within the drop time', async () => {
    const event = fc.oneof(
      fc.record({
        type: fc.constant('report' as const),
        memberId: fc.constantFrom('a', 'b', 'c', 'd'),
        buffering: fc.boolean(),
      }),
      fc.record({ type: fc.constant('leave' as const), memberId: fc.constantFrom('a', 'b') }),
    );
    await fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: 0, max: 4_000 }), event), { maxLength: 60 }),
        (steps) => {
          let state: BarrierState = initialBarrier;
          let now = 0;
          let enters = 0;
          let releases = 0;
          const apply = (e: BarrierEvent) => {
            const out = barrierStep(state, e, now);
            state = out.state;
            for (const a of out.actions) {
              if (a.kind === 'enter') enters += 1;
              if (a.kind === 'release') releases += 1;
            }
            // The room only ever holds for someone who is still waited for.
            if (state.phase === 'holding') {
              const waitedFor = Object.keys(state.buffering).filter(
                (id) => !state.dropped.includes(id),
              );
              expect(waitedFor.length).toBeGreaterThan(0);
            }
          };
          for (const [gap, e] of steps) {
            // Ticks every 250 ms in between, as the room actor does.
            for (let t = 250; t <= gap; t += 250) {
              now += 250;
              apply(tick);
            }
            apply(e);
          }
          // Once reports stop, ticking for the drop time always frees the room.
          for (let i = 0; i < DEFAULT_BARRIER_CONFIG.dropAfterMs / 250 + 1; i++) {
            now += 250;
            apply(tick);
          }
          expect(state.phase).toBe('idle');
          expect(releases).toBe(enters);
        },
      ),
      { numRuns: 300 },
    );
  });
});
