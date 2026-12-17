import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { loadEnv } from '@watchalong/config';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SyncService } from '../realtime/sync.service.js';
import { createTestApp } from '../test/app.js';
import { actAs } from '../test/session.js';
import { MATRIX } from '../test/tmdb-fixtures.js';
import type { ItemView } from './watchlist.service.js';

let testDb: TestDb;
let app: NestFastifyApplication;

const fetchFn = vi.fn((url: string | URL | Request) => {
  const href = url instanceof Request ? url.url : url.toString();
  if (href.includes('/movie/603?')) return Promise.resolve(Response.json(MATRIX));
  return Promise.resolve(new Response('{}', { status: 404 }));
});

beforeAll(async () => {
  testDb = await createTestDb();
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
    REDIS_URL: 'redis://localhost:6379',
    TMDB_API_KEY: 'test-key',
  });
  app = await createTestApp(testDb.db, [], env, { fetch: fetchFn });
});
afterAll(async () => {
  await app.close();
  await testDb.close();
});
beforeEach(async () => {
  await testDb.reset();
});

interface ListBody {
  id: string;
  name: string;
  isDefault: boolean;
  itemCount: number;
  items: ItemView[];
}

describe('watchlists', () => {
  it('saves titles and links to a personal list, edits, reorders and removes them', async () => {
    const me = await actAs(app, testDb.db, 'saver');
    const mine = await me.call('GET', '/v1/watchlists');
    const [def] = mine.json<{ lists: ListBody[] }>().lists;
    expect(def).toMatchObject({ name: 'My list', isDefault: true, itemCount: 0 });
    const listId = def?.id ?? '';

    const add = await me.call('POST', `/v1/watchlists/${listId}/items`, { titleKey: 'movie-603' });
    expect(add.statusCode).toBe(201);
    const matrix = add.json<{ item: ItemView; created: boolean }>();
    expect(matrix).toMatchObject({ created: true, item: { status: 'want' } });
    expect(matrix.item.title).toMatchObject({ key: 'movie-603', name: 'The Matrix' });

    // Saving again is idempotent.
    const again = await me.call('POST', `/v1/watchlists/${listId}/items`, {
      titleKey: 'movie-603',
    });
    expect(again.json<{ created: boolean }>().created).toBe(false);

    const link = await me.call('POST', `/v1/watchlists/${listId}/items`, {
      url: 'https://youtu.be/dQw4w9WgXcQ',
    });
    expect(link.json<{ item: ItemView }>().item.mediaId).toBe('yt:dQw4w9WgXcQ');
    const linkId = link.json<{ item: ItemView }>().item.id;
    const junk = await me.call('POST', `/v1/watchlists/${listId}/items`, { url: 'not a link' });
    expect(junk.statusCode).toBe(400);

    const holding = await me.call('GET', '/v1/watchlists/holding?title=movie-603');
    expect(holding.json()).toEqual({ holding: [{ listId, itemId: matrix.item.id }] });

    // Move the link above the movie, then mark the movie watched with a rating.
    const moved = await me.call('PATCH', `/v1/watchlists/${listId}/items/${linkId}`, {
      afterId: null,
    });
    expect(moved.statusCode).toBe(200);
    const watched = await me.call('PATCH', `/v1/watchlists/${listId}/items/${matrix.item.id}`, {
      status: 'watched',
      rating: 5,
    });
    expect(watched.json<ItemView>()).toMatchObject({ status: 'watched', rating: 5 });
    expect(watched.json<ItemView>().watchedAt).not.toBeNull();

    const full = (await me.call('GET', `/v1/watchlists/${listId}`)).json<ListBody>();
    expect(full.items.map((i) => i.id)).toEqual([linkId, matrix.item.id]);

    // Votes are only for room lists; the default list can't be deleted.
    const vote = await me.call('PUT', `/v1/watchlists/${listId}/items/${linkId}/vote`, {
      value: 1,
    });
    expect(vote.statusCode).toBe(403);
    expect((await me.call('DELETE', `/v1/watchlists/${listId}`)).statusCode).toBe(403);

    const removed = await me.call('DELETE', `/v1/watchlists/${listId}/items/${linkId}`);
    expect(removed.statusCode).toBe(204);

    // Extra lists can be created, renamed and deleted.
    const extra = (await me.call('POST', '/v1/watchlists', { name: 'Weekend' })).json<ListBody>();
    const renamed = await me.call('PATCH', `/v1/watchlists/${extra.id}`, { name: 'Sunday' });
    expect(renamed.json<ListBody>().name).toBe('Sunday');
    expect((await me.call('DELETE', `/v1/watchlists/${extra.id}`)).statusCode).toBe(204);

    // Someone else's list looks like it doesn't exist.
    const other = await actAs(app, testDb.db, 'snoop');
    expect((await other.call('GET', `/v1/watchlists/${listId}`)).statusCode).toBe(404);
  });

  it('shares a room list with members, who vote, and records playback progress', async () => {
    const host = await actAs(app, testDb.db, 'host');
    const { slug } = (await host.call('POST', '/v1/rooms', { name: 'Movie night' })).json<{
      slug: string;
    }>();
    const guest = await actAs(app, testDb.db, 'guest');
    const outsider = await actAs(app, testDb.db, 'outsider');
    await host.call('POST', `/v1/rooms/${slug}/join`);
    await guest.call('POST', `/v1/rooms/${slug}/join`);

    expect((await outsider.call('GET', `/v1/rooms/${slug}/watchlist`)).statusCode).toBe(403);
    const list = (await host.call('GET', `/v1/rooms/${slug}/watchlist`)).json<ListBody>();
    expect(list.name).toBe('Movie night');

    const added = await guest.call('POST', `/v1/watchlists/${list.id}/items`, {
      mediaId: 'yt:dQw4w9WgXcQ',
      label: 'Never gonna',
    });
    const itemId = added.json<{ item: ItemView }>().item.id;

    await host.call('PUT', `/v1/watchlists/${list.id}/items/${itemId}/vote`, { value: 1 });
    const voted = await guest.call('PUT', `/v1/watchlists/${list.id}/items/${itemId}/vote`, {
      value: 1,
    });
    expect(voted.json<ItemView>()).toMatchObject({ score: 2, myVote: 1 });
    expect((await outsider.call('GET', `/v1/watchlists/${list.id}`)).statusCode).toBe(404);
    expect((await host.call('DELETE', `/v1/watchlists/${list.id}`)).statusCode).toBe(403);

    // Playing it for a while, then loading something else, saves the progress.
    const room = await testDb.db.room.findUniqueOrThrow({ where: { slug } });
    const sync = app.get(SyncService);
    const t0 = Date.now();
    await sync.command(room.id, { op: 'load', mediaId: 'yt:dQw4w9WgXcQ' }, t0);
    await sync.command(room.id, { op: 'play' }, t0);
    await sync.command(room.id, { op: 'load', mediaId: 'yt:aaaaaaaaaaa' }, t0 + 90_300);
    await vi.waitFor(async () => {
      const item = await testDb.db.watchlistItem.findUniqueOrThrow({ where: { id: itemId } });
      expect(item.status).toBe('watching');
      expect(item.progress).toEqual({ position: 90 });
    });
  });
});
