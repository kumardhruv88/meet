import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ProblemDetails } from '@watchalong/protocol';
import { RoomsRepository, AuditRepository } from '@watchalong/db';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { BODY_LIMIT_BYTES } from './create-app.js';
import type { ReadinessCheck } from './health/readiness.js';
import { createTestApp, testEnv } from './test/app.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let app: NestFastifyApplication | undefined;
let testDb: TestDb;

beforeAll(async () => {
  testDb = await createTestDb();
});

afterAll(async () => {
  await testDb.close();
});

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function start(checks?: readonly ReadinessCheck[], env = testEnv) {
  app = await createTestApp(testDb.db, checks, env);
  return app.getHttpAdapter().getInstance();
}

function expectProblem(body: unknown, code: string, status: number) {
  const parsed = ProblemDetails.parse(body);
  expect(parsed.code).toBe(code);
  expect(parsed.status).toBe(status);
  expect(parsed.traceId).toMatch(UUID);
  return parsed;
}

describe('GET /health', () => {
  it('answers 200 without touching dependencies', async () => {
    const failing: ReadinessCheck = { name: 'db', check: () => Promise.reject(new Error('down')) };
    const fastify = await start([failing]);
    const res = await fastify.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', uptimeSeconds: expect.any(Number) as number });
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('GET /ready', () => {
  it('is 200 when every check passes', async () => {
    const fastify = await start([
      { name: 'postgres', check: () => Promise.resolve() },
      { name: 'redis', check: () => Promise.resolve() },
    ]);
    const res = await fastify.inject({ method: 'GET', url: '/ready' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ready', checks: { postgres: 'ok', redis: 'ok' } });
  });

  it('is 503 and names the failing check without leaking its error', async () => {
    const fastify = await start([
      {
        name: 'postgres',
        check: () => Promise.reject(new Error('password authentication failed')),
      },
      { name: 'redis', check: () => Promise.resolve() },
    ]);
    const res = await fastify.inject({ method: 'GET', url: '/ready' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      status: 'unavailable',
      checks: { postgres: 'fail', redis: 'ok' },
    });
    expect(res.body).not.toContain('password');
  });
});

describe('request IDs', () => {
  it('generates a UUID and returns it in x-request-id', async () => {
    const fastify = await start();
    const res = await fastify.inject({ method: 'GET', url: '/health' });
    expect(res.headers['x-request-id']).toMatch(UUID);
  });

  it('reuses a well-formed incoming ID', async () => {
    const fastify = await start();
    const res = await fastify.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-request-id': 'edge-1234abcd' },
    });
    expect(res.headers['x-request-id']).toBe('edge-1234abcd');
  });

  it('replaces an unsafe incoming ID (log injection)', async () => {
    const fastify = await start();
    const res = await fastify.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-request-id': 'bad id with spaces and "quotes"' },
    });
    expect(res.headers['x-request-id']).toMatch(UUID);
  });

  it('uses the request ID as the problem traceId', async () => {
    const fastify = await start();
    const res = await fastify.inject({ method: 'GET', url: '/nope' });
    expect(res.json<ProblemDetails>().traceId).toBe(res.headers['x-request-id']);
  });
});

describe('error shape (RFC 9457 Problem Details)', () => {
  it('unknown route → 404 NOT_FOUND', async () => {
    const fastify = await start();
    const res = await fastify.inject({ method: 'GET', url: '/does-not-exist' });
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expectProblem(res.json(), 'NOT_FOUND', 404);
  });

  it('unhandled error → 500 INTERNAL without the internal message', async () => {
    const fastify = await start();
    const res = await fastify.inject({ method: 'GET', url: '/_test/boom' });
    expect(res.statusCode).toBe(500);
    expectProblem(res.json(), 'INTERNAL', 500);
    expect(res.body).not.toContain('secret');
  });

  it('a ProblemException is sent as-is with a traceId', async () => {
    const fastify = await start();
    const res = await fastify.inject({ method: 'GET', url: '/_test/locked' });
    expect(res.statusCode).toBe(423);
    const body = expectProblem(res.json(), 'ROOM_LOCKED', 423);
    expect(body.detail).toBe('The host locked this room.');
  });

  it('malformed JSON → 400 BAD_MESSAGE', async () => {
    const fastify = await start();
    const res = await fastify.inject({
      method: 'POST',
      url: '/_test/things',
      headers: { 'content-type': 'application/json' },
      payload: '{"name":',
    });
    expect(res.statusCode).toBe(400);
    expectProblem(res.json(), 'BAD_MESSAGE', 400);
  });

  it('oversized body → 413 PAYLOAD_TOO_LARGE', async () => {
    const fastify = await start();
    const res = await fastify.inject({
      method: 'POST',
      url: '/_test/things',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ name: 'x'.repeat(BODY_LIMIT_BYTES) }),
    });
    expect(res.statusCode).toBe(413);
    expectProblem(res.json(), 'PAYLOAD_TOO_LARGE', 413);
  });
});

describe('zod validation pipe', () => {
  it('returns the parsed body with defaults applied and unknown keys stripped', async () => {
    const fastify = await start();
    const res = await fastify.inject({
      method: 'POST',
      url: '/_test/things',
      payload: { name: 'popcorn', extra: 'ignored' },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ name: 'popcorn', count: 1 });
  });

  it('rejects invalid input with 400 VALIDATION_FAILED and per-field errors', async () => {
    const fastify = await start();
    const res = await fastify.inject({
      method: 'POST',
      url: '/_test/things',
      payload: { name: '', count: -1 },
    });
    expect(res.statusCode).toBe(400);
    const body = expectProblem(res.json(), 'VALIDATION_FAILED', 400);
    expect(body.errors?.map((e) => e.path).sort()).toEqual(['count', 'name']);
  });

  it('reports a missing body as a root error', async () => {
    const fastify = await start();
    const res = await fastify.inject({ method: 'POST', url: '/_test/things' });
    expect(res.statusCode).toBe(400);
    const body = expectProblem(res.json(), 'VALIDATION_FAILED', 400);
    expect(body.errors?.[0]?.path).toBe('(root)');
  });
});

describe('database wiring', () => {
  it('injects repositories backed by the shared client', async () => {
    const owner = await testDb.db.user.create({ data: { username: 'owner', displayName: 'O' } });
    const room = await new RoomsRepository(testDb.db, new AuditRepository(testDb.db)).create({
      ownerId: owner.id,
      name: 'Movie Night',
    });
    const fastify = await start();
    const found = await fastify.inject({ url: `/_test/rooms/${room.slug}` });
    expect(found.json()).toEqual({ name: 'Movie Night', slug: room.slug });
    const missing = await fastify.inject({ url: '/_test/rooms/zzz-zzzz-zzz' });
    expectProblem(missing.json(), 'NOT_FOUND', 404);
  });
});

describe('client IP behind the proxy', () => {
  const forwarded = { 'x-forwarded-for': '203.0.113.7' };

  it('ignores X-Forwarded-For outside production', async () => {
    const fastify = await start();
    const res = await fastify.inject({
      url: '/_test/ip',
      headers: forwarded,
      remoteAddress: '10.0.0.2',
    });
    expect(res.json()).toEqual({ ip: '10.0.0.2' });
  });

  it('trusts X-Forwarded-For from a private proxy address in production', async () => {
    const fastify = await start([], { ...testEnv, NODE_ENV: 'production' });
    const res = await fastify.inject({
      url: '/_test/ip',
      headers: forwarded,
      remoteAddress: '172.18.0.3',
    });
    expect(res.json()).toEqual({ ip: '203.0.113.7' });
  });

  it('ignores X-Forwarded-For sent straight from the internet in production', async () => {
    const fastify = await start([], { ...testEnv, NODE_ENV: 'production' });
    const res = await fastify.inject({
      url: '/_test/ip',
      headers: forwarded,
      remoteAddress: '198.51.100.9',
    });
    expect(res.json()).toEqual({ ip: '198.51.100.9' });
  });
});

describe('shutdown', () => {
  it('closes cleanly and runs onClose hooks', async () => {
    const fastify = await start();
    let closed = false;
    fastify.addHook('onClose', () => {
      closed = true;
    });
    await app?.close();
    app = undefined;
    expect(closed).toBe(true);
  });
});
