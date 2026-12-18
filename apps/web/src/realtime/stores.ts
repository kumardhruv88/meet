import type { ServerMessage, ServerPayload } from '@watchalong/protocol';
import { isNewerState, type PlaybackState } from '@watchalong/sync-engine';
import type { CloseReason, ConnectionStatus } from '@watchalong/realtime-client';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { applyChatEvent, createChatStore, type ChatState } from './chat-store';

/**
 * Client state fed by the realtime connection (docs/06 §5). Stores are split
 * by domain so a component only re-renders for the slice it selects: video
 * tiles never wake up for playback or presence changes they do not show.
 */

export type { CloseReason, ConnectionStatus } from '@watchalong/realtime-client';

export interface Presence {
  displayName: string;
  status: 'active' | 'away';
}

export interface RoomState {
  connection: { status: ConnectionStatus; attempt: number; reason: CloseReason | null };
  /** People connected to the room's realtime channel, by user id. */
  participants: Readonly<Record<string, Presence>>;
  /** People waiting in the lobby. */
  lobbyPending: number;
  /** Recent emoji bursts over the video, newest last. */
  reactions: readonly { id: number; emoji: string; participantId: string; at: number }[];
  /** When the room's watchlist last changed (receipt time): open panels refetch on change. */
  watchlistAt: number;
  /** Version of the room's game, bumped on every move: the game panel refetches its view. */
  gameAt: string;
  /** Who is live (Go Live), by participant id, with their multistream destinations. */
  live: Readonly<Record<string, ServerPayload<'live.status'>['destinations']>>;
  liveAt: number;
}

export type Correction = ServerPayload<'sync.correct'> & { receivedAt: number };

export interface SyncState {
  playback: PlaybackState | null;
  /** Add to a local timestamp to get server time; null until the first pong. */
  clock: { offset: number; rtt: number } | null;
  /** The latest drift correction the server asked this client to make. */
  correction: Correction | null;
  /** Members' sync badges, by user id (absent = in sync). */
  badges: Readonly<Record<string, SyncBadge>>;
}

export type SyncBadge = ServerPayload<'sync.member'>['status'];

export interface RealtimeStores {
  /** The signed-in user (own messages are never unread, own typing is ignored). */
  myId: string | null;
  room: StoreApi<RoomState>;
  sync: StoreApi<SyncState>;
  chat: StoreApi<ChatState>;
}

export function createRealtimeStores(myId: string | null = null): RealtimeStores {
  return {
    myId,
    chat: createChatStore(),
    room: createStore<RoomState>()(() => ({
      connection: { status: 'idle', attempt: 0, reason: null },
      participants: {},
      lobbyPending: 0,
      reactions: [],
      watchlistAt: 0,
      gameAt: '',
      live: {},
      liveAt: 0,
    })),
    sync: createStore<SyncState>()(() => ({
      playback: null,
      clock: null,
      correction: null,
      badges: {},
    })),
  };
}

/**
 * The single dispatcher from realtime events to stores. Every handler sets
 * values rather than adjusting them, so applying an event twice, or replaying
 * events on top of a snapshot that already includes them, ends in the same state.
 */
export function applyServerMessage(
  stores: RealtimeStores,
  message: ServerMessage,
  now: number = Date.now(),
): void {
  const { room, sync } = stores;
  switch (message.t) {
    case 'room.snapshot': {
      const participants: Record<string, Presence> = {};
      for (const p of message.d.participants)
        participants[p.participantId] = { displayName: p.displayName, status: p.status };
      room.setState({ participants, lobbyPending: message.d.lobbyPending });
      const playback = message.d.playback;
      const current = sync.getState().playback;
      // A snapshot is authoritative unless we already hold a newer playback state.
      if (playback === null || current === null || isNewerState(current, playback))
        sync.setState({ playback });
      return;
    }
    case 'presence.join':
      room.setState((s) => ({
        participants: {
          ...s.participants,
          [message.d.participantId]: {
            displayName: message.d.displayName,
            status: s.participants[message.d.participantId]?.status ?? 'active',
          },
        },
      }));
      return;
    case 'presence.leave':
      room.setState((s) => {
        if (!(message.d.participantId in s.participants)) return s;
        const { [message.d.participantId]: _gone, ...rest } = s.participants;
        return { participants: rest };
      });
      return;
    case 'presence.update':
      room.setState((s) => {
        const who = s.participants[message.d.participantId];
        if (who === undefined || who.status === message.d.status) return s;
        return {
          participants: {
            ...s.participants,
            [message.d.participantId]: { ...who, status: message.d.status },
          },
        };
      });
      return;
    case 'room.lobby':
      room.setState({ lobbyPending: message.d.pending });
      return;
    case 'sync.state': {
      const current = sync.getState().playback;
      if (isNewerState(current, message.d)) sync.setState({ playback: message.d });
      return;
    }
    case 'sync.member':
      sync.setState((s) => ({
        badges: { ...s.badges, [message.d.participantId]: message.d.status },
      }));
      return;
    case 'sync.correct':
      sync.setState({ correction: { ...message.d, receivedAt: now } });
      return;
    case 'reaction':
      room.setState((s) => ({
        reactions: [
          ...s.reactions.filter((r) => now - r.at < 4_000).slice(-29),
          {
            id: now + Math.random(),
            emoji: message.d.emoji,
            participantId: message.d.participantId,
            at: now,
          },
        ],
      }));
      return;
    case 'chat.message':
    case 'chat.updated':
    case 'chat.deleted':
    case 'chat.reactions':
    case 'chat.preview':
    case 'chat.poll':
    case 'chat.muted':
    case 'chat.settings':
    case 'chat.typing':
      applyChatEvent(stores.chat, message, stores.myId, now);
      return;
    case 'watchlist.changed':
      room.setState({ watchlistAt: now });
      return;
    case 'live.status': {
      const { participantId, state, destinations } = message.d;
      const live = Object.fromEntries(
        Object.entries(room.getState().live).filter(([id]) => id !== participantId),
      );
      if (state === 'live') live[participantId] = destinations;
      room.setState({ live, liveAt: now });
      return;
    }
    case 'game.changed':
      room.setState({ gameAt: `${message.d.gameId}:${String(message.d.version)}` });
      return;
    case 'clock.pong':
    case 'ack':
    case 'error':
      // Handled by the client itself (clock sync, pending commands).
      return;
  }
}
