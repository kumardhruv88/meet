import type { ClientPayload } from '@watchalong/protocol';
import type { ConnectionStatus, Ticket } from '@watchalong/realtime-client';
import type { PlaybackState } from '@watchalong/sync-engine';

/**
 * Messages between the extension's parts:
 * - the bridge (content script on the WatchAlong app) hands the background a
 *   room ticket from the signed-in call tab;
 * - the background holds the room connection and the clock;
 * - player content scripts on streaming sites follow the room and report back;
 * - the popup shows status and starts a site in the room.
 */

export type SyncCommand = ClientPayload<'sync.cmd'>;
export type MemberBadge = 'synced' | 'drifting' | 'buffering' | 'catching_up';

export interface RoomInfo {
  slug: string;
  title: string;
  /** The call page, to go back to. */
  url: string;
}

export interface Member {
  id: string;
  name: string;
  badge: MemberBadge | null;
}

export interface ChatLine {
  id: string;
  author: string;
  text: string;
  mine: boolean;
  at: number;
}

export interface BgState {
  room: RoomInfo | null;
  me: string | null;
  status: ConnectionStatus;
  playback: PlaybackState | null;
  /** Server clock minus local clock, in ms. */
  offset: number;
  members: Member[];
  chat: ChatLine[];
  /** Adapters turned off by the remote kill switch. */
  disabledSites: string[];
}

/** Player content script → background (over the `player` port). */
export type PlayerToBg =
  | { type: 'report'; report: ClientPayload<'sync.report'> }
  | { type: 'cmd'; cmd: SyncCommand }
  | { type: 'chat'; text: string }
  | { type: 'reaction'; emoji: string };

/** Background → player content script. */
export type BgToPlayer =
  | { type: 'state'; state: BgState }
  | { type: 'reaction'; emoji: string; name: string }
  | { type: 'notice'; message: string };

/** One-off runtime messages to the background. */
export type BgRequest =
  | { type: 'connect'; room: RoomInfo; me: string; ticket: Ticket }
  | { type: 'disconnect' }
  | { type: 'get-state' }
  | { type: 'leave' };

/** Background → bridge, answered by the app page. */
export interface TicketRequest {
  type: 'need-ticket';
  slug: string;
}

/** `window.postMessage` traffic between the app page and the bridge. */
export const PAGE_SOURCE = 'watchalong-app';
export const EXT_SOURCE = 'watchalong-ext';

export const PLAYER_PORT = 'player';

/** Popup → player content script: start this page for the room. */
export interface StartHere {
  type: 'start-here';
}
