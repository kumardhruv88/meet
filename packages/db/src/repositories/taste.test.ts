import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Title, User } from '../generated/client.js';
import { createTestDb, type TestDb } from '../testing.js';
import { TasteRepository } from './taste.js';
import { WatchlistsRepository } from './watchlists.js';

let t: TestDb;
let taste: TasteRepository;
let asha: User;
let ravi: User;
let matrix: Title;
let heat: Title;

beforeAll(async () => {
  t = await createTestDb();
  taste = new TasteRepository(t.db);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  asha = await t.db.user.create({ data: { username: 'asha', displayName: 'Asha' } });
  ravi = await t.db.user.create({ data: { username: 'ravi', displayName: 'Ravi' } });
  const now = new Date();
  matrix = await t.db.title.create({
    data: { externalId: 'movie:603', type: 'movie', name: 'The Matrix', refreshedAt: now },
  });
  heat = await t.db.title.create({
    data: { externalId: 'movie:949', type: 'movie', name: 'Heat', refreshedAt: now },
  });
});

describe('TasteRepository', () => {
  it('swaps thumbs, clears and resets feedback', async () => {
    await taste.setFeedback(asha.id, matrix.id, 'up');
    await taste.setFeedback(asha.id, matrix.id, 'down');
    await taste.setFeedback(asha.id, matrix.id, 'click');
    expect((await taste.feedbackOn(asha.id, matrix.id)).sort()).toEqual(['click', 'down']);
    await taste.clearFeedback(asha.id, matrix.id, 'down');
    expect(await taste.feedbackOn(asha.id, matrix.id)).toEqual(['click']);
    expect(await taste.resetFeedback(asha.id)).toBe(1);
  });

  it('derives signals from feedback, lists and room votes, and friends titles', async () => {
    const lists = new WatchlistsRepository(t.db);
    const mine = await lists.defaultFor(asha.id);
    const { item } = await lists.addItem({
      watchlistId: mine.id,
      addedById: asha.id,
      titleId: matrix.id,
    });
    await lists.updateItem(item.id, { status: 'watched', rating: 5 });
    await taste.setFeedback(asha.id, heat.id, 'not_interested');
    const room = await t.db.room.create({
      data: { slug: 'abc-defg-hij', name: 'R', ownerId: ravi.id },
    });
    const shared = await lists.forRoom(room.id, 'R');
    const voted = await lists.addItem({
      watchlistId: shared.id,
      addedById: ravi.id,
      titleId: heat.id,
    });
    await lists.vote(voted.item.id, asha.id, -1);

    const kinds = (await taste.signalsOf(asha.id)).map((s) => `${s.kind}:${s.externalId}`).sort();
    expect(kinds).toEqual([
      'not_interested:movie:949',
      'rated:movie:603',
      'voted_down:movie:949',
      'watched:movie:603',
    ]);

    expect((await taste.friendsTitles(ravi.id)).size).toBe(0);
    const [low, high] = [asha.id, ravi.id].sort() as [string, string];
    await t.db.friendship.create({
      data: { userLowId: low, userHighId: high, requesterId: asha.id, status: 'accepted' },
    });
    expect(Object.fromEntries(await taste.friendsTitles(ravi.id))).toEqual({ 'movie:603': 1 });
  });

  it('exports positive interactions for collaborative filtering', async () => {
    const lists = new WatchlistsRepository(t.db);
    const mine = await lists.defaultFor(asha.id);
    const saved = await lists.addItem({
      watchlistId: mine.id,
      addedById: asha.id,
      titleId: matrix.id,
    });
    await lists.addItem({ watchlistId: mine.id, addedById: asha.id, titleId: heat.id });
    await lists.updateItem(saved.item.id, { status: 'watched' });
    await taste.setFeedback(ravi.id, matrix.id, 'up');
    await taste.setFeedback(ravi.id, heat.id, 'down');
    const room = await t.db.room.create({
      data: { slug: 'abc-defg-hjk', name: 'R', ownerId: ravi.id },
    });
    const shared = await lists.forRoom(room.id, 'R');
    const voted = await lists.addItem({
      watchlistId: shared.id,
      addedById: ravi.id,
      titleId: heat.id,
    });
    await lists.vote(voted.item.id, ravi.id, 1);
    await lists.vote(voted.item.id, asha.id, -1);

    const rows = (await taste.interactions())
      .map((r) => `${r.userId === asha.id ? 'asha' : 'ravi'}:${r.kind}:${r.externalId}`)
      .sort();
    // Room lists have no owner, thumbs-down and down-votes are not positive.
    expect(rows).toEqual([
      'asha:watched:movie:603',
      'asha:watchlist:movie:949',
      'ravi:up:movie:603',
      'ravi:voted_up:movie:949',
    ]);
  });

  it('stores embeddings per model', async () => {
    await taste.saveEmbeddings(
      [{ externalId: 'movie:603', vector: [0.5, 0.25, ...Array<number>(14).fill(0)] }],
      'hash',
    );
    expect((await taste.embeddings(['movie:603', 'movie:1'], 'hash')).get('movie:603')?.[0]).toBe(
      0.5,
    );
    expect((await taste.embeddings(['movie:603'], 'minilm')).size).toBe(0);
    expect((await taste.embeddings([], 'hash')).size).toBe(0);
  });
});
