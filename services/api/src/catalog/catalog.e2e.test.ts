import { gzipSync } from 'node:zlib';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { loadEnv } from '@watchalong/config';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../kv.js';
import { createTestApp } from '../test/app.js';
import { actAs } from '../test/session.js';
import { MATRIX } from '../test/tmdb-fixtures.js';
import { CatalogService, type TitleView } from './catalog.service.js';

let testDb: TestDb;
let app: NestFastifyApplication;
let tmdbUp = true;
const kv = memoryStore();

const fetchFn = vi.fn((url: string | URL | Request) => {
  const href = url instanceof Request ? url.url : url.toString();
  if (href.startsWith('https://api.themoviedb.org')) {
    if (!tmdbUp) return Promise.resolve(new Response('', { status: 502 }));
    if (href.includes('/movie/603?')) return Promise.resolve(Response.json(MATRIX));
    if (href.includes('/search/multi'))
      return Promise.resolve(Response.json({ results: [{ ...MATRIX, media_type: 'movie' }] }));
    if (href.includes('/discover/'))
      return Promise.resolve(Response.json({ results: [MATRIX, { ...MATRIX, id: 604 }] }));
    if (href.includes('/trending/movie/week'))
      return Promise.resolve(Response.json({ results: [MATRIX] }));
    return Promise.resolve(new Response('{}', { status: 404 }));
  }
  if (href.startsWith('https://www.omdbapi.com'))
    return Promise.resolve(
      Response.json({
        Response: 'True',
        Ratings: [
          { Source: 'Rotten Tomatoes', Value: '83%' },
          { Source: 'Metacritic', Value: '73/100' },
        ],
      }),
    );
  if (href.includes('datasets.imdbws.com'))
    return Promise.resolve(
      new Response(gzipSync('tconst\taverageRating\tnumVotes\ntt0133093\t8.7\t2100000\n')),
    );
  return Promise.resolve(new Response('', { status: 404 }));
});

beforeAll(async () => {
  testDb = await createTestDb();
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
    REDIS_URL: 'redis://localhost:6379',
    TMDB_API_KEY: 'test-key',
    OMDB_API_KEY: 'omdb-key',
  });
  app = await createTestApp(testDb.db, [], env, { fetch: fetchFn, kv });
});
afterAll(async () => {
  await app.close();
  await testDb.close();
});
beforeEach(async () => {
  await testDb.reset();
  tmdbUp = true;
});

describe('discover', () => {
  it('serves the home rows, genre browse and mood picks', async () => {
    const me = await actAs(app, testDb.db, 'browser');
    const home = await me.call('GET', '/v1/discover/home?region=in');
    expect(home.statusCode).toBe(200);
    const body = home.json<{ hero: { key: string }[]; rows: { id: string }[] }>();
    expect(body.hero[0]?.key).toBe('movie-603');
    expect(body.rows.map((r) => r.id)).toEqual(
      expect.arrayContaining(['trending_movie', 'streaming_here', 'local_hits']),
    );
    const browse = await me.call('GET', '/v1/discover/browse?genre=scifi&sort=new');
    expect(browse.json<{ results: unknown[] }>().results).toHaveLength(2);
    const pick = await me.call('GET', '/v1/discover/pick?mood=wonder&maxRuntime=150');
    expect(pick.json<{ results: unknown[] }>().results.length).toBeGreaterThan(0);
    const tv = await me.call('GET', '/v1/discover/pick?mood=laugh&type=tv');
    expect(tv.statusCode).toBe(200);
    expect((await me.call('GET', '/v1/discover/pick?mood=bored')).statusCode).toBe(400);

    tmdbUp = false;
    const down = await me.call('GET', '/v1/discover/home?region=us');
    expect(down.statusCode).toBe(503);
  });
});

describe('catalog', () => {
  it('searches, lists and serves a title page with ratings and where to watch', async () => {
    const me = await actAs(app, testDb.db, 'cinephile');
    const search = await me.call('GET', '/v1/catalog/search?q=matrix');
    expect(search.json<{ results: { key: string }[] }>().results[0]?.key).toBe('movie-603');
    const trending = await me.call('GET', '/v1/catalog/lists/trending?type=movie&region=in');
    expect(trending.statusCode).toBe(200);
    expect((await me.call('GET', '/v1/catalog/lists/everything')).statusCode).toBe(400);

    const res = await me.call('GET', '/v1/catalog/titles/movie-603?region=IN');
    expect(res.statusCode).toBe(200);
    const title = res.json<TitleView>();
    expect(title).toMatchObject({
      key: 'movie-603',
      name: 'The Matrix',
      trailerKey: 'vKQi3bBA1y8',
      certification: 'R',
      ratings: { rottenTomatoes: 83, metacritic: 73, tmdb: { value: 8.2, votes: 25_000 } },
      watch: { region: 'IN', flatrate: [{ name: 'Netflix' }] },
    });
    expect(
      (await me.call('GET', '/v1/catalog/titles/movie-603?region=US')).json<TitleView>().watch,
    ).toBeNull();

    // The nightly job adds IMDb, once per day across instances.
    const catalog = app.get(CatalogService);
    expect(await catalog.runNightly()).toEqual({ imdb: 1, omdb: 0 });
    expect(await catalog.runNightly()).toBeNull();
    const after = (await me.call('GET', '/v1/catalog/titles/movie-603')).json<TitleView>();
    expect(after.ratings.imdb).toEqual({ value: 8.7, votes: 2_100_000 });

    // TMDB down: a cached title still shows; an unknown one says so.
    tmdbUp = false;
    const stale = await catalog.title('movie-603', 'IN', new Date(Date.now() + 2 * 86_400_000));
    expect(stale.name).toBe('The Matrix');
    expect((await me.call('GET', '/v1/catalog/titles/movie-77')).statusCode).toBe(503);
    expect((await me.call('GET', '/v1/catalog/search?q=x')).statusCode).toBe(503);
    tmdbUp = true;
    expect((await me.call('GET', '/v1/catalog/titles/movie-404')).statusCode).toBe(404);
    expect((await me.call('GET', '/v1/catalog/titles/person-1')).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/v1/catalog/search?q=x' })).statusCode).toBe(
      401,
    );
  });
});
