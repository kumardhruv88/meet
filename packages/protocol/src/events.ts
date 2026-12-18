import { z } from 'zod';
import { Id, MediaId } from './ids.js';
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
const HttpsUrl = z.url({ protocol: /^https$/ }).max(2048);

// ---- shared payloads --------------------------------------------------------

export const PlaybackStatus = z.enum(['playing', 'paused', 'buffering_barrier', 'ended']);

export const PlaybackState = z.object({
  mediaId: MediaId,
  status: PlaybackStatus,
  position: Position,
  at: Millis,
  rate: Rate,
  seq: z.number().int().min(0),
  /** Direct media (mp4/webm/HLS): the https URL every client plays. */
  src: HttpsUrl.optional(),
});
export type PlaybackStateWire = z.infer<typeof PlaybackState>;

export const SyncCommand = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('play'),
    position: Position.optional(),
    /** Countdown: start this many ms from now (at least the 300 ms sync lead). */
    delayMs: z.number().int().min(0).max(60_000).optional(),
  }),
  z.object({ op: z.literal('pause'), position: Position.optional() }),
  z.object({ op: z.literal('seek'), position: Position }),
  z.object({ op: z.literal('rate'), rate: Rate }),
  /** End the video for everyone (back to the call). */
  z.object({ op: z.literal('stop') }),
  z.object({ op: z.literal('load'), mediaId: MediaId, src: HttpsUrl.optional() }),
]);

const ParticipantId = z.string().min(1).max(64);

// ---- chat (docs/09) -----------------------------------------------------------

export const CHAT_MAX_LENGTH = 4000;
export const CHAT_EDIT_WINDOW_MS = 15 * 60 * 1000;

const ChatText = z.string().trim().min(1).max(CHAT_MAX_LENGTH);
/** One emoji (with modifiers and joiners), never free text. */
const Emoji = z
  .string()
  .min(1)
  .max(16)
  .regex(/^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\u200d|\ufe0f)+$/u, 'must be an emoji');

export const ChatReactions = z
  .array(z.object({ emoji: Emoji, userIds: z.array(Id).max(200) }))
  .max(50);

export const ChatGif = z.object({
  id: z.string().min(1).max(64),
  url: HttpsUrl,
  preview: HttpsUrl,
  width: z.number().int().positive().max(4096),
  height: z.number().int().positive().max(4096),
});

export const LinkPreview = z.object({
  url: z.url({ protocol: /^https?$/ }).max(2048),
  title: z.string().max(300).nullable(),
  description: z.string().max(500).nullable(),
  image: HttpsUrl.nullable(),
  siteName: z.string().max(100).nullable(),
});

export const ChatAttachment = z.object({
  id: Id,
  url: z.url().max(2048),
  thumbUrl: z.url().max(2048),
  mime: z.string().max(100),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

export const POLL_MAX_OPTIONS = 10;

/** Why a message was reported (the database checks the same set). */
export const REPORT_REASONS = ['spam', 'harassment', 'hate', 'sexual', 'spoiler', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
/** Most @mentions one message may carry. */
export const CHAT_MAX_MENTIONS = 10;

export const ChatPoll = z.object({
  question: z.string().max(300),
  /** Each option's label and who voted for it. */
  options: z
    .array(z.object({ text: z.string().max(100), voterIds: z.array(Id).max(500) }))
    .max(POLL_MAX_OPTIONS),
  closesAt: Millis.nullable(),
});

export const ChatMessage = z.object({
  id: Id,
  clientId: ClientMessageId,
  /** Null for system messages and deleted accounts. */
  authorId: Id.nullable(),
  authorName: z.string().max(50).nullable(),
  kind: z.enum(['text', 'system', 'gif', 'poll']),
  /** Empty once deleted. */
  text: z.string().max(CHAT_MAX_LENGTH),
  replyTo: Id.nullable(),
  spoiler: z.boolean(),
  mediaTs: Position.nullable(),
  mediaId: MediaId.nullable(),
  createdAt: Millis,
  editedAt: Millis.nullable(),
  deleted: z.boolean(),
  reactions: ChatReactions,
  gif: ChatGif.nullable(),
  preview: LinkPreview.nullable(),
  attachments: z.array(ChatAttachment).max(4),
  poll: ChatPoll.nullable(),
});
export type ChatMessageWire = z.infer<typeof ChatMessage>;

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
  /** An emoji burst over the video (not stored, not acked). */
  reaction: z.object({ emoji: Emoji }),
  'chat.send': z
    .object({
      /** Stable across retries: the server stores a message once per client id. */
      clientId: ClientMessageId,
      /** May be empty when the message carries a GIF, images or a poll. */
      text: z.string().trim().max(CHAT_MAX_LENGTH).default(''),
      replyTo: Id.optional(),
      spoiler: z.boolean().default(false),
      mediaTs: Position.optional(),
      mediaId: MediaId.optional(),
      /** A GIF id from `/v1/gifs`; the server looks it up (clients never send URLs). */
      gifId: z
        .string()
        .regex(/^\d{1,32}$/)
        .optional(),
      attachmentIds: z.array(Id).min(1).max(4).optional(),
      poll: z
        .object({
          question: z.string().trim().min(1).max(300),
          options: z.array(z.string().trim().min(1).max(100)).min(2).max(POLL_MAX_OPTIONS),
        })
        .optional(),
    })
    .refine(
      (m) =>
        m.text !== '' ||
        m.gifId !== undefined ||
        m.attachmentIds !== undefined ||
        m.poll !== undefined,
      { error: 'a message needs text, a GIF, images or a poll', path: ['text'] },
    ),
  /** Vote for an option, or `null` to take the vote back. */
  'chat.vote': z.object({
    messageId: Id,
    option: z
      .number()
      .int()
      .min(0)
      .max(POLL_MAX_OPTIONS - 1)
      .nullable(),
  }),
  'chat.edit': z.object({ messageId: Id, text: ChatText }),
  'chat.delete': z.object({ messageId: Id }),
  'chat.react': z.object({ messageId: Id, emoji: Emoji, on: z.boolean() }),
  'chat.typing': z.object({}),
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
  /** A member's sync badge changed (not sequenced: only the latest matters). */
  'sync.member': z.object({
    participantId: ParticipantId,
    status: z.enum(['synced', 'drifting', 'buffering', 'catching_up']),
  }),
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
  'chat.message': ChatMessage,
  'chat.updated': z.object({ id: Id, text: ChatText, editedAt: Millis }),
  'chat.deleted': z.object({ id: Id }),
  'chat.reactions': z.object({ messageId: Id, reactions: ChatReactions }),
  'chat.preview': z.object({ id: Id, preview: LinkPreview }),
  'chat.poll': z.object({ messageId: Id, poll: ChatPoll }),
  /** A member's chat mute changed; `until` null means unmuted. */
  'chat.muted': z.object({ participantId: ParticipantId, until: Millis.nullable() }),
  /** Chat rules changed (hosts' room settings). */
  'chat.settings': z.object({
    slowModeSeconds: z.number().int().min(0).max(300),
    profanityFilter: z.boolean(),
  }),
  /** Someone's emoji burst over the video (not sequenced). */
  reaction: z.object({ participantId: ParticipantId, emoji: Emoji }),
  /** Not sequenced or replayed: only meaningful right now. */
  'chat.typing': z.object({ participantId: ParticipantId, displayName: z.string().min(1).max(50) }),
  /** The room's watchlist changed (not sequenced): clients refetch it over REST. */
  'watchlist.changed': z.object({ watchlistId: Id }),
  /** Someone went live or changed their multistream (not sequenced): docs/17 �6. */
  'live.status': z.object({
    participantId: ParticipantId,
    state: z.enum(['live', 'stopped']),
    destinations: z
      .array(
        z.object({
          id: Id,
          platform: z.enum(['twitch', 'youtube', 'kick', 'custom']),
          name: z.string().min(1).max(60),
          state: z.enum(['starting', 'live', 'failed', 'stopped']),
          error: z.string().max(200).optional(),
        }),
      )
      .max(5),
  }),
  /** The room's game moved on (not sequenced): clients refetch their private view over REST. */
  'game.changed': z.object({ gameId: Id, version: z.number().int().min(0) }),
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
