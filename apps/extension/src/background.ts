import type { ServerMessage } from '@watchalong/protocol';
import { RealtimeClient, RealtimeError, type Ticket } from '@watchalong/realtime-client';
import { isNewerState } from '@watchalong/sync-engine';
import {
  PLAYER_PORT,
  type BgRequest,
  type BgState,
  type BgToPlayer,
  type ChatLine,
  type MemberBadge,
  type PlayerToBg,
  type RoomInfo,
  type TicketRequest,
} from './messages';

/**
 * Background service worker: one room connection for the whole browser. The
 * signed-in call tab hands over tickets (the extension never sees cookies or
 * tokens); player tabs get the room state and the server clock from here.
 */

const SITES_REFRESH_MS = 30 * 60_000;
const CHAT_KEEP = 60;

interface Session {
  room: RoomInfo;
  me: string;
  /** The call tab that answers ticket requests. */
  appTabId: number;
}

let session: Session | null = null;
let client: RealtimeClient | null = null;
let unsubscribe: (() => void)[] = [];
let sitesTimer: ReturnType<typeof setInterval> | null = null;
const ports = new Set<chrome.runtime.Port>();
const names = new Map<string, string>();
const badges = new Map<string, MemberBadge>();
const state: BgState = {
  room: null,
  me: null,
  status: 'idle',
  playback: null,
  offset: 0,
  members: [],
  chat: [],
  disabledSites: [],
};

// ---- broadcasting ---------------------------------------------------------------

let pendingBroadcast = false;
function changed(): void {
  if (pendingBroadcast) return;
  pendingBroadcast = true;
  queueMicrotask(() => {
    pendingBroadcast = false;
    state.members = [...names].map(([id, name]) => ({ id, name, badge: badges.get(id) ?? null }));
    post({ type: 'state', state });
    void chrome.action.setBadgeText({ text: state.status === 'open' ? 'ON' : '' });
  });
}

function post(message: BgToPlayer): void {
  for (const port of ports) {
    try {
      port.postMessage(message);
    } catch {
      ports.delete(port);
    }
  }
}

// ---- room connection ------------------------------------------------------------

/** Asks the call tab for a fresh single-use ticket. */
async function requestTicket(): Promise<Ticket> {
  if (session === null) throw new RealtimeError('CLOSED', 'Not in a room');
  const request: TicketRequest = { type: 'need-ticket', slug: session.room.slug };
  const ticket = await chrome.tabs.sendMessage<TicketRequest, Ticket | null>(
    session.appTabId,
    request,
  );
  if (ticket === null) throw new Error('The call tab did not answer');
  return ticket;
}

function onRoomMessage(m: ServerMessage): void {
  switch (m.t) {
    case 'room.snapshot':
      names.clear();
      for (const p of m.d.participants) names.set(p.participantId, p.displayName);
      if (
        m.d.playback === null ||
        state.playback === null ||
        isNewerState(state.playback, m.d.playback)
      )
        state.playback = m.d.playback;
      break;
    case 'presence.join':
      names.set(m.d.participantId, m.d.displayName);
      break;
    case 'presence.leave':
      names.delete(m.d.participantId);
      badges.delete(m.d.participantId);
      break;
    case 'sync.state':
      if (isNewerState(state.playback, m.d)) state.playback = m.d;
      break;
    case 'sync.member':
      badges.set(m.d.participantId, m.d.status);
      break;
    case 'reaction':
      post({ type: 'reaction', emoji: m.d.emoji, name: names.get(m.d.participantId) ?? '' });
      return;
    case 'chat.message': {
      const text =
        m.d.kind === 'poll'
          ? `📊 ${m.d.poll?.question ?? ''}`
          : m.d.kind === 'gif'
            ? 'GIF'
            : m.d.text;
      if (text === '' && m.d.attachments.length > 0) break;
      const line: ChatLine = {
        id: m.d.id,
        author: m.d.authorName ?? 'WatchAlong',
        text: m.d.spoiler ? '⚠ Spoiler (open the call to see it)' : text,
        mine: m.d.authorId === session?.me,
        at: m.d.createdAt,
      };
      state.chat = [...state.chat.filter((c) => c.id !== line.id), line].slice(-CHAT_KEEP);
      break;
    }
    case 'chat.deleted':
      state.chat = state.chat.filter((c) => c.id !== m.d.id);
      break;
    case 'clock.pong': {
      const offset = client?.clock.estimate?.offset ?? 0;
      if (Math.abs(offset - state.offset) < 5) return;
      state.offset = offset;
      break;
    }
    default:
      return;
  }
  changed();
}

async function refreshSites(): Promise<void> {
  try {
    const res = await fetch(`${__API_URL__}/v1/sources/sites`);
    if (!res.ok) return;
    const body = (await res.json()) as { sites: { key: string; enabled: boolean }[] };
    state.disabledSites = body.sites.filter((s) => !s.enabled).map((s) => s.key);
    changed();
  } catch {
    // Offline: keep the last list.
  }
}

function connect(next: Session, ticket?: Ticket): void {
  disconnect();
  session = next;
  state.room = next.room;
  state.me = next.me;
  void chrome.storage.session.set({ session: next });
  client = new RealtimeClient({
    getTicket: requestTicket,
    initialTicket: ticket,
    network: self,
  });
  unsubscribe = [
    client.subscribe(onRoomMessage),
    client.onStatus((s) => {
      state.status = s.status;
      if (s.status === 'closed') {
        state.room = null;
        session = null;
        void chrome.storage.session.remove('session');
      }
      changed();
    }),
  ];
  client.start();
  void refreshSites();
  sitesTimer = setInterval(() => void refreshSites(), SITES_REFRESH_MS);
  changed();
}

function disconnect(): void {
  for (const off of unsubscribe) off();
  unsubscribe = [];
  client?.close();
  client = null;
  session = null;
  if (sitesTimer !== null) clearInterval(sitesTimer);
  sitesTimer = null;
  names.clear();
  badges.clear();
  Object.assign(state, { room: null, me: null, status: 'idle', playback: null, chat: [] });
  void chrome.storage.session.remove('session');
  changed();
}

function notifyError(error: unknown): void {
  post({
    type: 'notice',
    message: error instanceof RealtimeError ? error.message : 'That did not reach the room.',
  });
}

// ---- wiring ----------------------------------------------------------------------

chrome.runtime.onMessage.addListener((raw: BgRequest, sender, reply) => {
  switch (raw.type) {
    case 'connect':
      // Only the bridge on the WatchAlong app may hand over a room.
      if (sender.tab?.id === undefined || !sender.url?.startsWith(__APP_URL__)) return false;
      if (session?.room.slug === raw.room.slug && client !== null) {
        session.appTabId = sender.tab.id;
        reply(true);
        return false;
      }
      connect({ room: raw.room, me: raw.me, appTabId: sender.tab.id }, raw.ticket);
      reply(true);
      return false;
    case 'disconnect':
      if (sender.tab?.id === session?.appTabId) disconnect();
      return false;
    case 'get-state':
      reply(state);
      return false;
    case 'leave':
      disconnect();
      reply(true);
      return false;
  }
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PLAYER_PORT) return;
  ports.add(port);
  port.postMessage({ type: 'state', state } satisfies BgToPlayer);
  port.onDisconnect.addListener(() => {
    ports.delete(port);
  });
  port.onMessage.addListener((msg: PlayerToBg) => {
    const room = client;
    if (room === null) return;
    switch (msg.type) {
      case 'report':
        room.notify('sync.report', msg.report);
        return;
      case 'cmd':
        room.send('sync.cmd', msg.cmd).catch(notifyError);
        return;
      case 'reaction':
        room.notify('reaction', { emoji: msg.emoji });
        return;
      case 'chat':
        room
          .send('chat.send', {
            clientId: crypto.randomUUID(),
            text: msg.text,
            spoiler: false,
          })
          .catch(notifyError);
        return;
    }
  });
});

// Closing the call tab leaves the room.
chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === session?.appTabId) disconnect();
});

// The worker can be stopped and restarted by the browser: pick the room back up.
void chrome.storage.session.get('session').then((stored) => {
  const saved = stored.session as Session | undefined;
  if (saved !== undefined && session === null) connect(saved);
});
