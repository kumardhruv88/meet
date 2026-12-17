/**
 * Buffering barrier (docs/05 §6.4). When someone has been buffering for a
 * while, the whole room pauses; when everyone can play again, playback resumes
 * on a short schedule so all clients start together. Someone stuck for too
 * long is dropped from the barrier ("catching up") so one bad connection never
 * freezes the room.
 *
 * Pure and time-explicit: feed it events and `tick`s with the current server
 * time; it returns the new state and what the room should do.
 */

export interface BarrierConfig {
  /** Buffering this long (ms) puts the room into the barrier. */
  readonly enterAfterMs: number;
  /** Play resumes this long (ms) after the last member is ready. */
  readonly resumeDelayMs: number;
  /** A member buffering this long (ms) is dropped from the barrier. */
  readonly dropAfterMs: number;
}

export const DEFAULT_BARRIER_CONFIG: BarrierConfig = Object.freeze({
  enterAfterMs: 1_500,
  resumeDelayMs: 300,
  dropAfterMs: 15_000,
});

export interface BarrierState {
  readonly phase: 'idle' | 'holding';
  /** Members currently buffering → since when (ms). */
  readonly buffering: Readonly<Record<string, number>>;
  /** Members left out of the barrier until they can play again. */
  readonly dropped: readonly string[];
  /** When the room entered the barrier (ms), while holding. */
  readonly heldSince: number | null;
}

export type BarrierEvent =
  | { readonly type: 'report'; readonly memberId: string; readonly buffering: boolean }
  | { readonly type: 'leave'; readonly memberId: string }
  | { readonly type: 'tick' };

export type BarrierAction =
  | { readonly kind: 'enter' }
  | { readonly kind: 'release'; readonly resumeAt: number }
  | { readonly kind: 'drop'; readonly memberId: string };

export const initialBarrier: BarrierState = Object.freeze({
  phase: 'idle',
  buffering: {},
  dropped: [],
  heldSince: null,
});

const without = (record: Readonly<Record<string, number>>, id: string) =>
  Object.fromEntries(Object.entries(record).filter(([key]) => key !== id));

/** Applies one event at server time `now`. */
export function barrierStep(
  state: BarrierState,
  event: BarrierEvent,
  now: number,
  config: BarrierConfig = DEFAULT_BARRIER_CONFIG,
): { state: BarrierState; actions: BarrierAction[] } {
  if (!Number.isFinite(now)) throw new RangeError('now must be a finite number');
  let { buffering, dropped } = state;
  let { phase, heldSince } = state;

  if (event.type === 'report') {
    if (event.buffering) {
      if (!(event.memberId in buffering)) buffering = { ...buffering, [event.memberId]: now };
    } else {
      buffering = without(buffering, event.memberId);
      // Caught up: they take part in barriers again.
      dropped = dropped.filter((id) => id !== event.memberId);
    }
  } else if (event.type === 'leave') {
    buffering = without(buffering, event.memberId);
    dropped = dropped.filter((id) => id !== event.memberId);
  }

  const actions: BarrierAction[] = [];
  const counted = Object.entries(buffering).filter(([id]) => !dropped.includes(id));

  if (phase === 'idle') {
    if (counted.some(([, since]) => now - since >= config.enterAfterMs)) {
      phase = 'holding';
      heldSince = now;
      actions.push({ kind: 'enter' });
    }
  }

  if (phase === 'holding') {
    for (const [id, since] of counted) {
      if (now - since >= config.dropAfterMs) {
        dropped = [...dropped, id];
        actions.push({ kind: 'drop', memberId: id });
      }
    }
    const waiting = Object.keys(buffering).some((id) => !dropped.includes(id));
    if (!waiting) {
      phase = 'idle';
      heldSince = null;
      actions.push({ kind: 'release', resumeAt: now + config.resumeDelayMs });
    }
  }

  return { state: { phase, buffering, dropped, heldSince }, actions };
}
