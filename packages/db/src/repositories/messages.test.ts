import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Room, User } from '../generated/client.js';
import { createTestDb, type TestDb } from '../testing.js';
import { MessagesRepository } from './messages.js';

let t: TestDb;
let repo: MessagesRepository;
let asha: User;
let ravi: User;
let room: Room;

beforeAll(async () => {
  t = await createTestDb();
  repo = new MessagesRepository(t.db);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  asha = await t.db.user.create({ data: { username: 'asha', displayName: 'Asha' } });
  ravi = await t.db.user.create({ data: { username: 'ravi', displayName: 'Ravi' } });
  room = await t.db.room.create({ data: { slug: 'abc-defg-hij', name: 'R', ownerId: asha.id } });
});

const send = (clientId: string, body = clientId, authorId = asha.id) =>
  repo.create({ roomId: room.id, authorId, clientId, body });

describe('MessagesRepository', () => {
  it('stores a message once per client id, even under concurrent retries', async () => {
    const results = await Promise.all([
      send('c1', 'hello'),
      send('c1', 'hello'),
      send('c1', 'hello'),
    ]);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(new Set(results.map((r) => r.message.id)).size).toBe(1);
    expect(results[0].message.author?.displayName).toBe('Asha');
    await expect(t.db.message.count()).resolves.toBe(1);
  });

  it('pages newest-first windows, returned oldest first', async () => {
    for (let i = 1; i <= 5; i++) await send(`c${String(i)}`);
    const first = await repo.page(room.id, { limit: 2 });
    expect(first.messages.map((m) => m.body)).toEqual(['c4', 'c5']);
    const second = await repo.page(room.id, { limit: 2, before: first.nextCursor ?? '' });
    expect(second.messages.map((m) => m.body)).toEqual(['c2', 'c3']);
    const last = await repo.page(room.id, { limit: 2, before: second.nextCursor ?? '' });
    expect(last).toMatchObject({ messages: [{ body: 'c1' }], nextCursor: null });
  });

  it('edits, reacts and deletes as a tombstone', async () => {
    const { message } = await send('c1', 'helo');
    await expect(repo.edit(message.id, 'hello')).resolves.toMatchObject({ body: 'hello' });
    await repo.react(message.id, ravi.id, '🔥', true);
    await repo.react(message.id, ravi.id, '🔥', true);
    expect(await repo.react(message.id, asha.id, '🔥', true)).toHaveLength(2);
    expect(await repo.react(message.id, asha.id, '🔥', false)).toEqual([
      { emoji: '🔥', userId: ravi.id },
    ]);
    await repo.remove(message.id);
    await expect(repo.find(message.id)).resolves.toMatchObject({ body: '', reactions: [] });
  });

  it('tracks unread messages from others with a forward-only marker', async () => {
    const a = await send('a', 'a', ravi.id);
    await send('mine');
    const b = await send('b', 'b', ravi.id);
    await expect(repo.unread(room.id, asha.id)).resolves.toEqual({ lastReadId: null, count: 2 });
    await repo.markRead(room.id, asha.id, b.message.id);
    await repo.markRead(room.id, asha.id, a.message.id); // older: ignored
    await expect(repo.unread(room.id, asha.id)).resolves.toEqual({
      lastReadId: b.message.id,
      count: 0,
    });
  });

  it('rejects oversized bodies (CHECK)', async () => {
    await expect(send('big', 'x'.repeat(4001))).rejects.toThrow(/messages_body_length/);
  });
});
