import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { loadEnv } from '@watchalong/config';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../test/app.js';
import { actAs } from '../test/session.js';

let testDb: TestDb;
let app: NestFastifyApplication;

let oembedCalls = 0;
const youtubeFetch = (url: string | URL | Request) => {
  const href = url instanceof Request ? url.url : url.toString();
  oembedCalls++;
  // A private video answers 401; an unreachable YouTube throws.
  if (href.includes('PrivateVid0')) return Promise.resolve(new Response('', { status: 401 }));
  if (href.includes('Unreachabl0')) return Promise.reject(new Error('network down'));
  return Promise.resolve(
    new Response(JSON.stringify({ title: 'Never Gonna Give You Up', author_name: 'Rick Astley' })),
  );
};

beforeAll(async () => {
  testDb = await createTestDb();
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
    REDIS_URL: 'redis://localhost:6379',
    EXTENSION_DISABLED_SITES: 'Prime, hulu',
  });
  app = await createTestApp(testDb.db, [], env, { fetch: youtubeFetch });
});
afterAll(async () => {
  await app.close();
  await testDb.close();
});
beforeEach(async () => {
  await testDb.reset();
});

describe('sources', () => {
  it('publishes the extension kill switch without a login', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/sources/sites' });
    expect(res.statusCode).toBe(200);
    const sites = res.json<{ sites: { key: string; enabled: boolean }[] }>().sites;
    expect(sites.filter((s) => !s.enabled).map((s) => s.key)).toEqual(['prime', 'hulu']);
    expect(sites.find((s) => s.key === 'netflix')?.enabled).toBe(true);
  });

  it('resolves YouTube, direct files and synced streaming titles', async () => {
    const me = await actAs(app, testDb.db, 'resolver');
    const resolve = (url: string) =>
      me.call('GET', `/v1/sources/resolve?url=${encodeURIComponent(url)}`);

    const yt = await resolve('https://youtu.be/dQw4w9WgXcQ');
    expect(yt.json()).toMatchObject({ kind: 'youtube', title: 'Never Gonna Give You Up' });

    const file = await resolve('https://cdn.example.com/movie_night.mp4');
    expect(file.json()).toMatchObject({ kind: 'direct', title: 'movie night', format: 'file' });

    const netflix = await resolve('https://www.netflix.com/watch/81234567?trackId=9');
    expect(netflix.json()).toEqual({
      kind: 'sync',
      site: 'netflix',
      siteName: 'Netflix',
      mediaId: 'netflix:81234567',
      watchUrl: 'https://www.netflix.com/watch/81234567',
    });

    // Cached: a second look does not ask YouTube again.
    const before = oembedCalls;
    await resolve('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(oembedCalls).toBe(before);

    expect((await resolve('https://youtu.be/PrivateVid0')).json()).toMatchObject({
      kind: 'youtube',
      title: null,
      channel: null,
    });
    expect((await resolve('https://youtu.be/Unreachabl0')).json()).toMatchObject({ title: null });

    const hotstar = await resolve('hotstar.com/in/movies/x');
    expect(hotstar.statusCode).toBe(400);
    expect(hotstar.json<{ detail: string }>().detail).toContain('Cinema share');
    expect((await resolve('https://www.netflix.com/browse')).statusCode).toBe(400);
    expect((await resolve('nothing here')).statusCode).toBe(400);
  });
});
