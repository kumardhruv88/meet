import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AccessTokens } from './auth/access-tokens.js';
import { createTestApp } from './test/app.js';

let testDb: TestDb;
let app: NestFastifyApplication;

beforeAll(async () => {
  testDb = await createTestDb();
  app = await createTestApp(testDb.db);
});
afterAll(async () => {
  await app.close();
  await testDb.close();
});

const inject = (opts: Record<string, unknown>) => app.getHttpAdapter().getInstance().inject(opts);

describe('hardening', () => {
  it('sends security headers', async () => {
    const res = await inject({ url: '/health' });
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
  });

  it('allows CORS with credentials only from the web app origin', async () => {
    const preflight = (origin: string) =>
      inject({
        method: 'OPTIONS',
        url: '/v1/rooms',
        headers: { origin, 'access-control-request-method': 'POST' },
      });
    const ok = await preflight('http://localhost:3000');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    expect(
      (await preflight('https://evil.example')).headers['access-control-allow-origin'],
    ).toBeUndefined();
  });

  it('replays a retried create with the same Idempotency-Key', async () => {
    const user = await testDb.db.user.create({ data: { username: 'idem', displayName: 'I' } });
    const token = await app.get(AccessTokens).sign({ sub: user.id, guest: false });
    const create = (key: string) =>
      inject({
        method: 'POST',
        url: '/v1/rooms',
        headers: { authorization: `Bearer ${token}`, 'idempotency-key': key },
        payload: { name: 'Once' },
      });
    const first = await create('key-12345678');
    const retry = await create('key-12345678');
    expect(retry.statusCode).toBe(first.statusCode);
    expect(retry.json()).toEqual(first.json());
    expect(retry.headers['idempotent-replayed']).toBe('true');
    await expect(testDb.db.room.count({ where: { ownerId: user.id } })).resolves.toBe(1);
    expect((await create('bad key!')).statusCode).toBe(400);
  });
});
