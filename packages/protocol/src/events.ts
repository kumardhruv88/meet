import { z } from 'zod';
import { MediaId } from './ids.js';
import { ProblemDetails } from './problem.js';

/**
 * Realtime WebSocket events (docs/07 §4). Every message is an envelope
 * `{ t, id?, seq?, ts?, d }`; `d` is validated against the schema registered
 * for `t`. Client and server both import these schemas, so a breaking change
 * fails type-checking on both sides.
 */

/** Media position in seconds (bounded to a week of content). */
const Position = z.number().min(0).max(604_800);
const Rate = z.number().min(0.25).max(4);
const Millis = z.number().min(0);
const ClientMessageId = z.string().min(1).max(64);

// ---- shared payloads --------------------------------------------------------

export const PlaybackStatus = z.enum(['playing', 'paused', 'buffering_barrier', 'ended']);

export const PlaybackState = z.object({
  mediaId: MediaId,
  status: PlaybackStatus,
  position: Position,
  at: Millis,
  rate: Rate,
  seq: z.number().int().min(0),
});
export type PlaybackStateWire = z.infer<typeof PlaybackState>;

export const SyncCommand = z.discriminatedUnion('op', [
  z.object({ op: z.literal('play'), position: Position.optional() }),
  z.object({ op: z.literal('pause'), position: Position.optional() }),
  z.object({ op: z.literal('seek'), position: Position }),
  z.object({ op: z.literal('rate'), rate: Rate }),
  z.object({ op: z.literal('load'), mediaId: MediaId }),
]);

const ParticipantId = z.string().min(1).max(64);

// ---- registries -------------------------------------------------------------

export const clientEvents = {
  'clock.ping': z.object({ t0: Millis }),
  'presence.update': z.object({
    status: z.enum(['active', 'away']),
    inPiP: z.boolean().optional(),
  }),
  'sync.cmd': SyncCommand,
  'sync.report': z.object({
    mediaId: MediaId,
    position: Position,
    rate: Rate,
    buffering: z.boolean(),
    adPlaying: z.boolean().default(false),
  }),
  resume: z.object({ lastSeq: z.number().int().min(0) }),
} as const;

export const serverEvents = {
  'clock.pong': z.object({ t0: Millis, ts: Millis }),
  ack: z.object({ id: ClientMessageId, ok: z.boolean(), error: ProblemDetails.optional() }),
  error: ProblemDetails,
  'presence.join': z.object({
    participantId: ParticipantId,
    displayName: z.string().min(1).max(50),
  }),
  'presence.leave': z.object({ participantId: ParticipantId }),
  'presence.update': z.object({ participantId: ParticipantId, status: z.enum(['active', 'away']) }),
  'sync.state': PlaybackState,
  /** Full room state: sent on connect, and on resume when the gap is too old to replay. */
  'room.snapshot': z.object({
    /** Latest room event sequence; send it back in `resume` after a reconnect. */
    seq: z.number().int().min(0),
    playback: PlaybackState.nullable(),
    participants: z
      .array(
        z.object({
          participantId: ParticipantId,
          displayName: z.string().min(1).max(50),
          status: z.enum(['active', 'away']),
        }),
      )
      .max(100),
    /** People waiting in the lobby (moderators fetch who they are over REST). */
    lobbyPending: z.number().int().min(0).default(0),
  }),
  /** The lobby changed: someone knocked, or a moderator admitted or denied someone. */
  'room.lobby': z.object({ pending: z.number().int().min(0) }),
  'sync.correct': z.union([
    z.object({ kind: z.literal('rate'), rate: Rate, durationMs: Millis.max(30_000) }),
    z.object({ kind: z.literal('seek'), position: Position }),
  ]),
} as const;

export type ClientEventType = keyof typeof clientEvents;
export type ServerEventType = keyof typeof serverEvents;
export type ClientPayload<T extends ClientEventType> = z.infer<(typeof clientEvents)[T]>;
export type ServerPayload<T extends ServerEventType> = z.infer<(typeof serverEvents)[T]>;

/** Discriminated union of every client→server message. */
export type ClientMessage = {
  [T in ClientEventType]: { t: T; id?: string; d: ClientPayload<T> };
}[ClientEventType];

/** Discriminated union of every server→client message. */
export type ServerMessage = {
  [T in ServerEventType]: { t: T; seq?: number; ts?: number; d: ServerPayload<T> };
}[ServerEventType];

// ---- envelope ---------------------------------------------------------------

export const Envelope = z.object({
  t: z.string().min(1).max(64),
  id: ClientMessageId.optional(),
  seq: z.number().int().min(0).optional(),
  ts: Millis.optional(),
  d: z.unknown(),
});
