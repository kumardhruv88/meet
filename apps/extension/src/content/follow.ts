import { decideCorrection, expectedPosition, type PlaybackState } from '@watchalong/sync-engine';

/** What the page's player is doing right now. */
export interface PlayerSnapshot {
  time: number;
  paused: boolean;
  adPlaying: boolean;
}

export type FollowAction =
  | { kind: 'play' }
  | { kind: 'pause' }
  | { kind: 'seek'; position: number }
  | { kind: 'rate'; rate: number };

export interface FollowResult {
  actions: FollowAction[];
  /** Whole seconds left before a scheduled start, or null. */
  countdown: number | null;
}

const SEEK_LATENCY_SEC = 0.4;
/** Paused players only move when they are visibly off. */
const PAUSED_TOLERANCE_SEC = 0.5;

/**
 * One step of following the room (docs/05 §6.3), the same rules as the web
 * player: hold until the scheduled start, then play, fix small drift by rate
 * where the site allows it and big drift by seeking. During an ad nothing is
 * forced; the room's buffering barrier waits for this viewer instead.
 */
export function follow(
  state: PlaybackState,
  serverNow: number,
  player: PlayerSnapshot,
  supportsRate: boolean,
): FollowResult {
  if (player.adPlaying) return { actions: [], countdown: null };
  const expected = expectedPosition(state, serverNow);
  const waiting = state.status === 'playing' && state.at > serverNow;
  const countdown = waiting ? Math.ceil((state.at - serverNow) / 1000) : null;
  const actions: FollowAction[] = [];

  if (state.status === 'playing' && !waiting) {
    const decision = decideCorrection({
      localPosition: player.time,
      expectedPosition: expected,
      baseRate: state.rate,
      supportsRate,
      seekLatencySec: SEEK_LATENCY_SEC,
    });
    if (decision.kind === 'seek') actions.push({ kind: 'seek', position: decision.position });
    if (supportsRate)
      actions.push({ kind: 'rate', rate: decision.kind === 'rate' ? decision.rate : state.rate });
    if (player.paused) actions.push({ kind: 'play' });
  } else {
    if (!player.paused) actions.push({ kind: 'pause' });
    if (Math.abs(player.time - expected) > PAUSED_TOLERANCE_SEC)
      actions.push({ kind: 'seek', position: expected });
  }
  return { actions, countdown };
}
