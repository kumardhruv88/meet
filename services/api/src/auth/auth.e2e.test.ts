import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeMailer, createTestApp, testEnv, type TestDeps } from '../test/app.js';
import { AccessTokens } from './access-tokens.js';
import { safeRedirectPath } from './oauth.js';

let testDb: TestDb;
let app: NestFastifyApplication | undefined;
let mailer: FakeMailer;

beforeAll(async () => {
  testDb = await createTestDb();
});
afterAll(async () => {
  await testDb.close();
});
beforeEach(async () => {
  await testDb.reset();
  mailer = new FakeMailer();
});
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function start(deps: TestDeps = {}, env = testEnv) {
  app = await createTestApp(testDb.db, [], env, { mailer, ...deps });
  return app.getHttpAdapter().getInstance();
}

type Fastify = Awaited<ReturnType<typeof start>>;

const cookieOf = (res: { cookies: { name: string; value: string }[] }) =>
  res.cookies.find((c) => c.name === 'wa_rt')?.value;

async function signInByMagicLink(fastify: Fastify, email = 'Priya@Example.com') {
  const sent = await fastify.inject({
    method: 'POST',
    url: '/v1/auth/magic-link',
    payload: { email },
  });
  expect(sent.statusCode).toBe(202);
  const token = /#token=([\w-]+)/.exec(mailer.sent.at(-1)?.text ?? '')?.[1] ?? '';
  return {
    token,
    res: await fastify.inject({
      method: 'POST',
      url: '/v1/auth/magic-link/verify',
      payload: { token },
    }),
  };
}

describe('magic link', () => {
  it('signs in once, sets the refresh cookie and authenticates /v1/me', async () => {
    const fastify = await start();
    const { token, res } = await signInByMagicLink(fastify);
    expect(mailer.sent[0]?.to).toBe('priya@example.com');
    expect(res.statusCode).toBe(200);
    const body = res.json<{ accessToken: string; user: { username: string } }>();
    expect(body.user.username).toBe('priya');
    const cookie = res.cookies.find((c) => c.name === 'wa_rt');
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/v1/auth' });

    const me = await fastify.inject({
      url: '/v1/me',
      headers: { authorization: `Bearer ${body.accessToken}` },
    });
    expect(me.json()).toMatchObject({ username: 'priya', isGuest: false });

    const again = await fastify.inject({
      method: 'POST',
      url: '/v1/auth/magic-link/verify',
      payload: { token },
    });
    expect(again.statusCode).toBe(401);
  });

  it('rejects bad emails and rate-limits per IP', async () => {
    const fastify = await start();
    const bad = await fastify.inject({
      method: 'POST',
      url: '/v1/auth/magic-link',
      payload: { email: 'nope' },
    });
    expect(bad.statusCode).toBe(400);
    for (let i = 0; i < 9; i++) {
      await fastify.inject({
        method: 'POST',
        url: '/v1/auth/magic-link',
        payload: { email: 'a@b.co' },
      });
    }
    const limited = await fastify.inject({
      method: 'POST',
      url: '/v1/auth/magic-link',
      payload: { email: 'a@b.co' },
    });
    expect(limited.statusCode).toBe(429);
  });
});

describe('sessions', () => {
  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const fastify = await start();
    const first = cookieOf((await signInByMagicLink(fastify)).res) ?? '';
    const refresh = (value: string) =>
      fastify.inject({ method: 'POST', url: '/v1/auth/refresh', cookies: { wa_rt: value } });

    const rotated = await refresh(first);
    expect(rotated.statusCode).toBe(200);
    const second = cookieOf(rotated) ?? '';
    expect(second).not.toBe(first);

    expect((await refresh(first)).statusCode).toBe(401); // reuse of a rotated token
    expect((await refresh(second)).statusCode).toBe(401); // whole family revoked
  });

  it('logout ends the session', async () => {
    const fastify = await start();
    const cookie = cookieOf((await signInByMagicLink(fastify)).res) ?? '';
    const out = await fastify.inject({
      method: 'POST',
      url: '/v1/auth/logout',
      cookies: { wa_rt: cookie },
    });
    expect(out.statusCode).toBe(204);
    const after = await fastify.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      cookies: { wa_rt: cookie },
    });
    expect(after.statusCode).toBe(401);
  });

  it('guests get a session; /v1/me needs a valid token', async () => {
    const fastify = await start();
    const res = await fastify.inject({
      method: 'POST',
      url: '/v1/auth/guest',
      payload: { displayName: 'Movie Fan' },
    });
    expect(res.json()).toMatchObject({ user: { isGuest: true, displayName: 'Movie Fan' } });
    expect((await fastify.inject({ url: '/v1/me' })).statusCode).toBe(401);
    const forged = await fastify.inject({
      url: '/v1/me',
      headers: { authorization: 'Bearer abc.def.ghi' },
    });
    expect(forged.statusCode).toBe(401);
  });
});

describe('OAuth (GitHub, faked provider)', () => {
  const env = { ...testEnv, GITHUB_CLIENT_ID: 'cid', GITHUB_CLIENT_SECRET: 'secret' };
  const fakeGithub: typeof fetch = (input) => {
    const url = String(input instanceof Request ? input.url : input);
    const json = (body: unknown) => Promise.resolve(Response.json(body));
    if (url.includes('access_token')) return json({ access_token: 'gho_x' });
    if (url.endsWith('/user'))
      return json({ id: 42, login: 'octo', name: 'Octo Cat', avatar_url: null });
    return json([{ email: 'Octo@GitHub.com', primary: true, verified: true }]);
  };

  it('completes the code flow once and redirects to the app', async () => {
    const fastify = await start({ fetch: fakeGithub }, env);
    const startRes = await fastify.inject({ url: '/v1/auth/oauth/github/start?redirect=/rooms' });
    expect(startRes.statusCode).toBe(302);
    const location = new URL(startRes.headers.location ?? '');
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    const state = location.searchParams.get('state') ?? '';

    const cb = await fastify.inject({
      url: `/v1/auth/oauth/github/callback?code=c&state=${state}`,
    });
    const handoff = new URL(cb.headers.location ?? '');
    expect(handoff.origin + handoff.pathname).toBe('http://localhost:7645/auth/oauth');
    expect(cookieOf(cb)).toBeUndefined();
    const fragment = new URLSearchParams(handoff.hash.slice(1));
    expect(fragment.get('next')).toBe('/rooms');
    const code = fragment.get('code') ?? '';

    const exchange = await fastify.inject({
      method: 'POST',
      url: '/v1/auth/oauth/exchange',
      payload: { code },
    });
    expect(exchange.statusCode).toBe(200);
    expect(exchange.json()).toMatchObject({ user: { displayName: 'Octo Cat' } });
    expect(cookieOf(exchange)).toBeDefined();
    const again = await fastify.inject({
      method: 'POST',
      url: '/v1/auth/oauth/exchange',
      payload: { code },
    });
    expect(again.statusCode).toBe(401);
    await expect(
      testDb.db.user.findFirst({ where: { email: 'octo@github.com' } }),
    ).resolves.toMatchObject({
      username: 'octo',
    });

    const replay = await fastify.inject({
      url: `/v1/auth/oauth/github/callback?code=c&state=${state}`,
    });
    expect(replay.headers.location).toContain('/auth/error');
  });

  it('is unavailable when the provider is not configured', async () => {
    const fastify = await start();
    expect((await fastify.inject({ url: '/v1/auth/oauth/google/start' })).statusCode).toBe(404);
    expect((await fastify.inject({ url: '/v1/auth/providers' })).json()).toEqual({
      google: false,
      github: false,
    });
  });

  it.each([
    ['/rooms/abc', '/rooms/abc'],
    ['//evil.com', '/'],
    ['/\\evil.com', '/'],
    ['https://evil.com', '/'],
    [undefined, '/'],
  ])('safeRedirectPath(%j) → %j', (input, expected) => {
    expect(safeRedirectPath(input)).toBe(expected);
  });
});

describe('AccessTokens', () => {
  it('loads a PEM key with escaped newlines and rejects other keys’ tokens', async () => {
    const { generateKeyPairSync } = await import('node:crypto');
    const pem = generateKeyPairSync('ec', { namedCurve: 'P-256' })
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .replaceAll('\n', '\\n');
    const a = await AccessTokens.create(pem);
    const b = await AccessTokens.create(undefined);
    const token = await a.sign({ sub: 'u1', guest: false });
    await expect(a.verify(token)).resolves.toEqual({ sub: 'u1', guest: false });
    await expect(b.verify(token)).resolves.toBeNull();
    await expect(a.verify(token, Date.now() + 16 * 60 * 1000)).resolves.toBeNull(); // expired
  });
});
