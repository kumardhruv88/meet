import type { ChatMessageWire } from '@watchalong/protocol';
import { describe, expect, it } from 'vitest';
import {
  addPending,
  applyChatEvent,
  createChatStore,
  failPending,
  TYPING_TTL_MS,
  typingNames,
  upsertMessages,
} from './chat-store';

const msg = (n: number, authorId = 'other', clientId = `c${String(n)}`): ChatMessageWire => ({
  id: `0193f1a2-7b3c-7d4e-8f5a-${String(n).padStart(12, '0')}`,
  clientId,
  authorId,
  authorName: authorId,
  kind: 'text',
  text: `m${String(n)}`,
  replyTo: null,
  spoiler: false,
  mediaTs: null,
  mediaId: null,
  createdAt: n,
  editedAt: null,
  deleted: false,
  reactions: [],
  gif: null,
  preview: null,
  attachments: [],
  poll: null,
});

describe('chat store', () => {
  it('replaces the optimistic copy when the server confirms, and never duplicates', () => {
    const store = createChatStore();
    addPending(store, {
      clientId: 'mine',
      text: 'hi',
      spoiler: false,
      replyTo: null,
      createdAt: 1,
      status: 'sending',
    });
    failPending(store, 'mine', 'offline');
    expect(store.getState().pending[0]).toMatchObject({ status: 'failed', error: 'offline' });
    const confirmed = msg(2, 'me', 'mine');
    applyChatEvent(store, { t: 'chat.message', seq: 1, d: confirmed }, 'me');
    applyChatEvent(store, { t: 'chat.message', seq: 2, d: confirmed }, 'me'); // republished retry
    expect(store.getState().pending).toEqual([]);
    expect(store.getState().order).toHaveLength(1);
    expect(store.getState().unread).toBe(0); // own message
  });

  it('keeps send order when history arrives after live messages, and counts unread', () => {
    const store = createChatStore();
    applyChatEvent(store, { t: 'chat.message', seq: 5, d: msg(5) }, 'me');
    upsertMessages(store, [msg(1), msg(3), msg(5)]);
    expect(store.getState().order.map((id) => store.getState().byId[id]?.text)).toEqual([
      'm1',
      'm3',
      'm5',
    ]);
    expect(store.getState().unread).toBe(1);
  });

  it('applies edits, reactions and deletes; ignores unknown ids', () => {
    const store = createChatStore();
    upsertMessages(store, [msg(1)]);
    const id = msg(1).id;
    applyChatEvent(
      store,
      { t: 'chat.updated', seq: 2, d: { id, text: 'fixed', editedAt: 9 } },
      'me',
    );
    applyChatEvent(
      store,
      {
        t: 'chat.reactions',
        seq: 3,
        d: { messageId: id, reactions: [{ emoji: '🔥', userIds: [id] }] },
      },
      'me',
    );
    expect(store.getState().byId[id]).toMatchObject({
      text: 'fixed',
      editedAt: 9,
      reactions: [{ emoji: '🔥' }],
    });
    applyChatEvent(store, { t: 'chat.deleted', seq: 4, d: { id } }, 'me');
    expect(store.getState().byId[id]).toMatchObject({ text: '', deleted: true, reactions: [] });
    const before = store.getState();
    applyChatEvent(store, { t: 'chat.deleted', seq: 5, d: { id: msg(9).id } }, 'me');
    expect(store.getState()).toBe(before);
  });

  it('adds link previews and poll results; deleting clears all media', () => {
    const store = createChatStore();
    const m = msg(1);
    upsertMessages(store, [m]);
    const preview = {
      url: 'https://a.example/',
      title: 'A',
      description: null,
      image: null,
      siteName: null,
    };
    applyChatEvent(store, { t: 'chat.preview', seq: 2, d: { id: m.id, preview } }, null);
    const poll = { question: 'Q', options: [{ text: 'a', voterIds: ['u'] }], closesAt: null };
    applyChatEvent(store, { t: 'chat.poll', seq: 3, d: { messageId: m.id, poll } }, null);
    expect(store.getState().byId[m.id]).toMatchObject({ preview, poll });
    applyChatEvent(store, { t: 'chat.poll', seq: 4, d: { messageId: 'nope', poll } }, null);
    applyChatEvent(store, { t: 'chat.deleted', seq: 5, d: { id: m.id } }, null);
    expect(store.getState().byId[m.id]).toMatchObject({ preview: null, poll: null, deleted: true });
    applyChatEvent(store, { t: 'chat.preview', seq: 6, d: { id: m.id, preview } }, null);
    expect(store.getState().byId[m.id]?.preview).toBeNull();
  });

  it('tracks chat mutes and rule changes', () => {
    const store = createChatStore();
    applyChatEvent(
      store,
      { t: 'chat.muted', seq: 1, d: { participantId: 'u1', until: 500 } },
      null,
    );
    expect(store.getState().mutedUntil).toEqual({ u1: 500 });
    applyChatEvent(
      store,
      { t: 'chat.muted', seq: 2, d: { participantId: 'u1', until: null } },
      null,
    );
    expect(store.getState().mutedUntil).toEqual({});
    const rules = { slowModeSeconds: 10, profanityFilter: true };
    applyChatEvent(store, { t: 'chat.settings', seq: 3, d: rules }, null);
    expect(store.getState().rules).toEqual(rules);
  });

  it('shows typing for others until it expires or they send', () => {
    const store = createChatStore();
    applyChatEvent(
      store,
      { t: 'chat.typing', d: { participantId: 'me', displayName: 'Me' } },
      'me',
      0,
    );
    applyChatEvent(
      store,
      { t: 'chat.typing', d: { participantId: 'other', displayName: 'Ravi' } },
      'me',
      0,
    );
    expect(typingNames(store.getState(), 1)).toEqual(['Ravi']);
    expect(typingNames(store.getState(), TYPING_TTL_MS + 1)).toEqual([]);
    upsertMessages(store, [msg(1)]);
    expect(store.getState().typing).toEqual({});
  });
});
