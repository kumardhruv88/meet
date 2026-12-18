import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { loadEnv } from '@watchalong/config';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestApp } from '../test/app.js';
import { actAs } from '../test/session.js';
import { MATRIX } from '../test/tmdb-fixtures.js';
import { RecsService, blend, tasteOf } from './recs.service.js';

let testDb: TestDb;
let app: NestFastifyApplication;

const movie = (id: number, title: string, overview: string, year = '2003-05-15') => ({
  ...MATRIX,
  id,
  title,
  overview,
  release_date: year,
});
const RELOADED = movie(
  604,
  'The Matrix Reloaded',
  'Neo and the hackers fight the machines inside the simulation',
);
const ROMCOM = movie(
  901,
  'Paris Kitchen',
  'A chef falls in love while cooking in a small Paris bistro',
  '2003-01-01',
);
const REVOLUTIONS = movie(
  605,
  'The Matrix Revolutions',
  'The war against the machines and the simulation ends',
);

const STARSHIP = movie(
  700,
  'Starship Odyssey',
  'A crew of explorers crosses the galaxy to save a dying star',
);

const fetchFn = vi.fn((url: string | URL | Request) => {
  const href = url instanceof Request ? url.url : url.toString();
  if (href.includes('/discover/movie'))
    return Promise.resolve(Response.json({ results: [STARSHIP] }));
  if (href.includes('/movie/603/recommendations'))
    return Promise.resolve(Response.json({ results: [RELOADED, MATRIX] }));
  if (href.includes('/movie/603?')) return Promise.resolve(Response.json(MATRIX));
  if (href.includes('/trending/movie/week'))
    return Promise.resolve(Response.json({ results: [ROMCOM, REVOLUTIONS, MATRIX] }));
  if (href.includes('/movie/top_rated') || href.includes('/movie/popular'))
    return Promise.resolve(Response.json({ results: [ROMCOM] }));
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

interface Rec {
  key: string;
  reason: { kind: string; name?: string };
}

describe('recommendations', () => {
  it('starts popular, learns from feedback and explains picks', async () => {
    const me = await actAs(app, testDb.db, 'viewer');
    const cold = (await me.call('GET', '/v1/discover/for-you?region=in')).json<{
      results: Rec[];
    }>();
    expect(cold.results.map((r) => r.key)).toContain('movie-603');
    expect(cold.results.every((r) => r.reason.kind !== 'because')).toBe(true);

    const up = await me.call('PUT', '/v1/feedback', { titleKey: 'movie-603', signal: 'up' });
    expect(up.json()).toEqual({ signals: ['up'] });
    expect((await me.call('GET', '/v1/feedback?title=movie-603')).json()).toEqual({
      signals: ['up'],
    });
    expect((await me.call('GET', '/v1/feedback?title=movie-1')).json()).toEqual({ signals: [] });

    const warm = (await me.call('GET', '/v1/discover/for-you?region=in')).json<{
      results: Rec[];
    }>();
    const keys = warm.results.map((r) => r.key);
    // The liked title itself is gone; a sequel leads, and MMR mixes in something different
    // before the second near-identical sequel.
    expect(keys).not.toContain('movie-603');
    expect(['movie-604', 'movie-605']).toContain(keys[0]);
    expect(keys[1]).toBe('movie-901');
    expect(warm.results.find((r) => r.key === 'movie-604')?.reason).toEqual({
      kind: 'because',
      name: 'The Matrix',
    });

    await me.call('PUT', '/v1/feedback', { titleKey: 'movie-603', signal: 'up', on: false });
    expect((await me.call('DELETE', '/v1/feedback')).json()).toEqual({ removed: 0 });
    const bad = await me.call('PUT', '/v1/feedback', { titleKey: 'movie-603', signal: 'meh' });
    expect(bad.statusCode).toBe(400);
  });

  it('trains collaborative filtering once there is enough activity', async () => {
    const recs = app.get(RecsService);
    const a = await actAs(app, testDb.db, 'cf_a');
    const b = await actAs(app, testDb.db, 'cf_b');
    await a.call('PUT', '/v1/feedback', { titleKey: 'movie-603', signal: 'up' });
    await b.call('PUT', '/v1/feedback', { titleKey: 'movie-603', signal: 'up' });

    // docs/19 §3.3: off until thousands of users are active.
    expect(await recs.trainCf()).toEqual({ trained: false, users: 0, items: 0 });
    expect(await recs.trainCf(2, 1)).toEqual({ trained: true, users: 2, items: 1 });
    // The cf term now feeds the row; it still serves the same picks.
    const row = await a.call('GET', '/v1/discover/for-you?region=in');
    expect(row.statusCode).toBe(200);
    expect(row.json<{ results: unknown[] }>().results.length).toBeGreaterThan(0);

    // Once a day across instances: the lock lets one run through.
    const first = await recs.nightlyCf();
    expect(first).toEqual({ trained: false, users: 0, items: 0 });
    expect(await recs.nightlyCf()).toBeNull();
  });

  it('seeds a new user from onboarding picks', async () => {
    const me = await actAs(app, testDb.db, 'newbie');
    expect((await me.call('GET', '/v1/me/taste')).json()).toEqual({
      genres: [],
      languages: [],
      platforms: [],
    });
    const saved = await me.call('PUT', '/v1/me/taste', {
      genres: ['scifi', 'scifi', 'drama'],
      languages: ['hi'],
      platforms: ['netflix'],
    });
    expect(saved.json()).toEqual({
      genres: ['scifi', 'drama'],
      languages: ['hi'],
      platforms: ['netflix'],
    });
    expect((await me.call('GET', '/v1/me/taste')).json<{ genres: string[] }>().genres).toEqual([
      'scifi',
      'drama',
    ]);
    const recs = (await me.call('GET', '/v1/discover/for-you?region=in')).json<{
      results: Rec[];
    }>();
    expect(recs.results[0]?.key).toBe('movie-700');
    const bad = await me.call('PUT', '/v1/me/taste', {
      genres: ['opera'],
      languages: [],
      platforms: [],
    });
    expect(bad.statusCode).toBe(400);
  });

  it('blends activity with the onboarding seed and reads stored settings safely', () => {
    expect(blend(null, null)).toBeNull();
    expect(blend([1, 0], null)).toEqual([1, 0]);
    expect(blend(null, [0, 1])).toEqual([0, 1]);
    const mixed = blend([1, 0], [0, 1]) ?? [];
    expect(mixed[0]).toBeGreaterThan(mixed[1] ?? 1);
    expect(tasteOf(null, [])).toEqual({ genres: [], languages: [], platforms: [] });
    expect(
      tasteOf({ taste: { genres: ['scifi', 'opera', 3], languages: 'hi' } }, ['prime']),
    ).toEqual({
      genres: ['scifi'],
      languages: [],
      platforms: ['prime'],
    });
  });

  it('recommends for a room, to members only', async () => {
    const host = await actAs(app, testDb.db, 'host');
    const { slug } = (await host.call('POST', '/v1/rooms', { name: 'R' })).json<{ slug: string }>();
    await host.call('POST', `/v1/rooms/${slug}/join`);
    await host.call('PUT', '/v1/feedback', { titleKey: 'movie-603', signal: 'up' });
    const recs = await host.call('GET', `/v1/rooms/${slug}/recommendations`);
    expect(recs.statusCode).toBe(200);
    expect(recs.json<{ results: Rec[] }>().results.length).toBeGreaterThan(0);
    const outsider = await actAs(app, testDb.db, 'outsider');
    expect((await outsider.call('GET', `/v1/rooms/${slug}/recommendations`)).statusCode).toBe(403);
  });
});
