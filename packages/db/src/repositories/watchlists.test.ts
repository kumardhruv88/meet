import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Room, User } from '../generated/client.js';
import { createTestDb, type TestDb } from '../testing.js';
import { WatchlistsRepository } from './watchlists.js';

let t: TestDb;
let lists: WatchlistsRepository;
let asha: User;
let ravi: User;
let room: Room;

beforeAll(async () => {
  t = await createTestDb();
  lists = new WatchlistsRepository(t.db);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  asha = await t.db.user.create({ data: { username: 'asha', displayName: 'Asha' } });
  ravi = await t.db.user.create({ data: { username: 'ravi', displayName: 'Ravi' } });
  room = await t.db.room.create({
    data: { slug: 'abc-defg-hij', name: 'Friday', ownerId: asha.id },
  });
});

describe('WatchlistsRepository', () => {
  it('keeps one default list per person and orders items without renumbering', async () => {
    const [a, b] = await Promise.all([lists.defaultFor(asha.id), lists.defaultFor(asha.id)]);
    expect(a.id).toBe(b.id);
    const title = await t.db.title.create({
      data: { externalId: 'movie:603', type: 'movie', name: 'The Matrix', refreshedAt: new Date() },
    });
    const first = await lists.addItem({ watchlistId: a.id, addedById: asha.id, titleId: title.id });
    expect(first.created).toBe(true);
    const again = await lists.addItem({ watchlistId: a.id, addedById: asha.id, titleId: title.id });
    expect(again).toMatchObject({ created: false, item: { id: first.item.id } });
    const second = await lists.addItem({
      watchlistId: a.id,
      addedById: asha.id,
      url: 'https://x.dev/a.mp4',
      mediaId: 'url:abc',
    });
    const third = await lists.addItem({
      watchlistId: a.id,
      addedById: asha.id,
      mediaId: 'yt:dQw4w9WgXcQ',
      label: 'Song',
    });
    expect(await lists.listsHolding(asha.id, title.id)).toEqual([a.id]);

    await lists.moveItem(third.item.id, null);
    await lists.moveItem(first.item.id, third.item.id);
    expect((await lists.items(a.id)).map((i) => i.id)).toEqual([
      third.item.id,
      first.item.id,
      second.item.id,
    ]);
    await lists.moveItem(third.item.id, second.item.id);
    expect((await lists.items(a.id)).at(-1)?.id).toBe(third.item.id);

    const watched = await lists.updateItem(first.item.id, {
      status: 'watched',
      rating: 5,
      note: 'Classic',
    });
    expect(watched.watchedAt).not.toBeNull();
    const back = await lists.updateItem(first.item.id, {
      status: 'want',
      progress: { position: 10 },
    });
    expect(back.watchedAt).toBeNull();

    const mine = await lists.create(asha.id, 'Horror nights');
    await lists.rename(mine.id, 'Spooky');
    expect((await lists.listsOf(asha.id)).map((l) => [l.name, l._count.items])).toEqual([
      ['My list', 3],
      ['Spooky', 0],
    ]);
    await lists.removeItem(second.item.id);
    await lists.remove(mine.id);
    expect(await lists.find(mine.id)).toBeNull();
  });

  it('shares a room list with votes and records progress from the room', async () => {
    const shared = await lists.forRoom(room.id, 'Friday list');
    expect((await lists.forRoom(room.id, 'other')).id).toBe(shared.id);
    const { item } = await lists.addItem({
      watchlistId: shared.id,
      addedById: ravi.id,
      mediaId: 'netflix:81234567',
      label: 'Dark',
    });
    await lists.vote(item.id, asha.id, 1);
    await lists.vote(item.id, ravi.id, 1);
    await lists.vote(item.id, ravi.id, -1);
    expect((await lists.item(item.id))?.votes.map((v) => v.value).sort()).toEqual([-1, 1]);
    await lists.vote(item.id, ravi.id, 0);
    expect((await lists.item(item.id))?.votes).toHaveLength(1);

    expect(await lists.recordProgress(room.id, 'netflix:81234567', 1_400, false)).toBe(1);
    expect(await lists.item(item.id)).toMatchObject({
      status: 'watching',
      progress: { position: 1_400 },
    });
    expect(await lists.recordProgress(room.id, 'netflix:81234567', 3_000, true)).toBe(1);
    expect((await lists.item(item.id))?.status).toBe('watched');
    // Watched stays watched; other rooms' lists are untouched.
    expect(await lists.recordProgress(room.id, 'netflix:81234567', 5, false)).toBe(0);
  });
});
