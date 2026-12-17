import type { ChatMessageWire, ServerMessage } from '@watchalong/protocol';
import { createStore, type StoreApi } from 'zustand/vanilla';

/** A message the user sent that the server has not confirmed yet. */
export interface PendingMessage {
  clientId: string;
  text: string;
  spoiler: boolean;
  replyTo: string | null;
  createdAt: number;
  status: 'sending' | 'failed';
  error?: string;
  /** A GIF picked from the proxy (sent by id; `preview` only for display). */
  gif?: { id: string; preview: string };
  /** Images already uploaded; sent by id. */
  attachments?: { id: string; thumbUrl: string }[];
  poll?: { question: string; options: string[] };
}

export interface ChatState {
  /** Confirmed messages by id. */
  byId: Readonly<Record<string, ChatMessageWire>>;
  /** Confirmed message ids, oldest first (UUID v7 ids sort by send time). */
  order: readonly string[];
  /** Optimistic sends, oldest first. */
  pending: readonly PendingMessage[];
  /** Who is typing: user id → name and when the hint expires (local ms). */
  typing: Readonly<Record<string, { name: string; until: number }>>;
  /** Cursor for older history; null when the start of the room is loaded. */
  olderCursor: string | null;
  historyLoaded: boolean;
  /** Messages from others the user has not seen yet. */
  unread: number;
  /** Chat mutes heard this session: user id → muted until (ms). */
  mutedUntil: Readonly<Record<string, number>>;
  /** Chat rules, once the server announces a change (null: use the room's settings). */
  rules: { slowModeSeconds: number; profanityFilter: boolean } | null;
}

/** How long a typing hint lasts without a new `chat.typing`. */
export const TYPING_TTL_MS = 4_000;

export function createChatStore(): StoreApi<ChatState> {
  return createStore<ChatState>()(() => ({
    byId: {},
    order: [],
    pending: [],
    typing: {},
    olderCursor: null,
    historyLoaded: false,
    unread: 0,
    mutedUntil: {},
    rules: null,
  }));
}

/** Inserts ids keeping order; ignores ids already present. */
function mergeOrder(order: readonly string[], ids: string[]): string[] {
  const seen = new Set(order);
  const fresh = ids.filter((id) => !seen.has(id));
  if (fresh.length === 0) return order as string[];
  return [...order, ...fresh].sort();
}

/** Adds confirmed messages (live or history), replacing any optimistic copy. */
export function upsertMessages(
  store: StoreApi<ChatState>,
  messages: ChatMessageWire[],
  opts: { myId?: string | null; countUnread?: boolean } = {},
): void {
  if (messages.length === 0) return;
  store.setState((s) => {
    const byId = { ...s.byId };
    let unread = s.unread;
    for (const m of messages) {
      if (opts.countUnread === true && !(m.id in byId) && m.authorId !== opts.myId) unread += 1;
      byId[m.id] = m;
    }
    const confirmed = new Set(messages.map((m) => m.clientId));
    // Someone who just sent a message has stopped typing.
    const authors = new Set(messages.map((m) => m.authorId));
    const typing = Object.fromEntries(Object.entries(s.typing).filter(([id]) => !authors.has(id)));
    return {
      byId,
      order: mergeOrder(
        s.order,
        messages.map((m) => m.id),
      ),
      pending: s.pending.filter((p) => !confirmed.has(p.clientId)),
      typing,
      unread,
    };
  });
}

/** Applies a chat event from the room channel. */
export function applyChatEvent(
  store: StoreApi<ChatState>,
  message: ServerMessage,
  myId: string | null,
  now: number = Date.now(),
): void {
  switch (message.t) {
    case 'chat.message':
      upsertMessages(store, [message.d], { myId, countUnread: true });
      return;
    case 'chat.updated':
      store.setState((s) => {
        const m = s.byId[message.d.id];
        if (m === undefined) return s;
        return {
          byId: { ...s.byId, [m.id]: { ...m, text: message.d.text, editedAt: message.d.editedAt } },
        };
      });
      return;
    case 'chat.deleted':
      store.setState((s) => {
        const m = s.byId[message.d.id];
        if (m === undefined) return s;
        return {
          byId: {
            ...s.byId,
            [m.id]: {
              ...m,
              text: '',
              deleted: true,
              reactions: [],
              gif: null,
              preview: null,
              attachments: [],
              poll: null,
            },
          },
        };
      });
      return;
    case 'chat.preview':
      store.setState((s) => {
        const m = s.byId[message.d.id];
        if (m === undefined || m.deleted) return s;
        return { byId: { ...s.byId, [m.id]: { ...m, preview: message.d.preview } } };
      });
      return;
    case 'chat.poll':
      store.setState((s) => {
        const m = s.byId[message.d.messageId];
        if (m === undefined || m.deleted) return s;
        return { byId: { ...s.byId, [m.id]: { ...m, poll: message.d.poll } } };
      });
      return;
    case 'chat.reactions':
      store.setState((s) => {
        const m = s.byId[message.d.messageId];
        if (m === undefined) return s;
        return { byId: { ...s.byId, [m.id]: { ...m, reactions: message.d.reactions } } };
      });
      return;
    case 'chat.muted': {
      const { participantId, until } = message.d;
      store.setState((s) => ({
        mutedUntil:
          until === null
            ? Object.fromEntries(
                Object.entries(s.mutedUntil).filter(([id]) => id !== participantId),
              )
            : { ...s.mutedUntil, [participantId]: until },
      }));
      return;
    }
    case 'chat.settings':
      store.setState({ rules: message.d });
      return;
    case 'chat.typing':
      if (message.d.participantId === myId) return;
      store.setState((s) => ({
        typing: {
          ...s.typing,
          [message.d.participantId]: { name: message.d.displayName, until: now + TYPING_TTL_MS },
        },
      }));
      return;
    default:
      return;
  }
}

export function addPending(store: StoreApi<ChatState>, pending: PendingMessage): void {
  store.setState((s) => ({
    pending: [...s.pending.filter((p) => p.clientId !== pending.clientId), pending],
  }));
}

export function failPending(store: StoreApi<ChatState>, clientId: string, error: string): void {
  store.setState((s) => ({
    pending: s.pending.map((p) =>
      p.clientId === clientId ? { ...p, status: 'failed' as const, error } : p,
    ),
  }));
}

export function dropPending(store: StoreApi<ChatState>, clientId: string): void {
  store.setState((s) => ({ pending: s.pending.filter((p) => p.clientId !== clientId) }));
}

/** Names of people typing right now. */
export function typingNames(state: ChatState, now: number): string[] {
  return Object.values(state.typing)
    .filter((t) => t.until > now)
    .map((t) => t.name);
}
