/**
 * Authoritative playback state shared by every client in a room (docs/05 §6.2).
 * Times are server milliseconds; positions are media seconds.
 */

export type PlaybackStatus = 'playing' | 'paused' | 'buffering_barrier' | 'ended';

export interface PlaybackState {
  /** Canonical media id, e.g. `yt:dQw4w9WgXcQ` or `netflix:81234567`. */
  readonly mediaId: string;
  readonly status: PlaybackStatus;
  /** Media position (s) that was true at server time `at`. */
  readonly position: number;
  /** Server time (ms) at which `position` was (or will be) true. */
  readonly at: number;
  /** Playback rate, 1 = normal speed. */
  readonly rate: number;
  /** Monotonic sequence number; clients drop updates with a lower `seq`. */
  readonly seq: number;
  /** Direct media URL (mp4/webm/HLS) when `mediaId` has no platform player. */
  readonly src?: string | undefined;
}

/**
 * Where playback should be at `serverNow`. A `playing` state whose `at` is in
 * the future is a scheduled start: the position holds until that moment, so
 * every client starts on the same instant.
 */
export function expectedPosition(state: PlaybackState, serverNow: number): number {
  if (!Number.isFinite(serverNow)) {
    throw new RangeError('serverNow must be a finite number');
  }
  if (state.status !== 'playing') {
    return state.position;
  }
  const elapsedSec = Math.max(0, serverNow - state.at) / 1000;
  return state.position + elapsedSec * state.rate;
}

/** True when `next` should replace `current` (newer sequence number). */
export function isNewerState(current: PlaybackState | null, next: PlaybackState): boolean {
  return current === null || next.seq > current.seq;
}
