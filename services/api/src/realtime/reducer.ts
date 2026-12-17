import type { ClientPayload } from '@watchalong/protocol';
import { expectedPosition, type PlaybackState } from '@watchalong/sync-engine';

/**
 * Lead time for play and seek-while-playing: the state says "playing from
 * position P at server time now + delay", so every client starts on the same
 * instant instead of whenever the message happens to arrive.
 */
export const START_DELAY_MS = 300;

export type SyncCommand = ClientPayload<'sync.cmd'>;

export type ReduceResult =
  { ok: true; state: PlaybackState } | { ok: false; reason: 'no-media' | 'unchanged' };

/** Pure playback reducer: (state, command, server time) → next state. */
export function reducePlayback(
  state: PlaybackState | null,
  cmd: SyncCommand,
  now: number,
): ReduceResult {
  const seq = (state?.seq ?? 0) + 1;
  if (cmd.op === 'load') {
    return {
      ok: true,
      state: {
        mediaId: cmd.mediaId,
        status: 'paused',
        position: 0,
        at: now,
        rate: 1,
        seq,
        ...(cmd.src === undefined ? {} : { src: cmd.src }),
      },
    };
  }
  if (state === null) return { ok: false, reason: 'no-media' };
  const here = expectedPosition(state, now);

  switch (cmd.op) {
    case 'play':
      if (state.status === 'playing' && cmd.position === undefined)
        return { ok: false, reason: 'unchanged' };
      return {
        ok: true,
        state: {
          ...state,
          status: 'playing',
          position: cmd.position ?? here,
          // A countdown start never comes sooner than the sync lead.
          at: now + Math.max(START_DELAY_MS, cmd.delayMs ?? 0),
          seq,
        },
      };
    case 'pause':
      return {
        ok: true,
        state: { ...state, status: 'paused', position: cmd.position ?? here, at: now, seq },
      };
    case 'seek':
      return {
        ok: true,
        state: {
          ...state,
          status: state.status === 'ended' ? 'paused' : state.status,
          position: cmd.position,
          at: state.status === 'playing' ? now + START_DELAY_MS : now,
          seq,
        },
      };
    case 'stop':
      if (state.status === 'ended') return { ok: false, reason: 'unchanged' };
      return { ok: true, state: { ...state, status: 'ended', position: here, at: now, seq } };
    case 'rate':
      return { ok: true, state: { ...state, position: here, at: now, rate: cmd.rate, seq } };
  }
}
