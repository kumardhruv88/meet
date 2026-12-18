import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestApp, testEnv } from '../test/app.js';

let testDb: TestDb;
let app: NestFastifyApplication;

beforeAll(async () => {
  testDb = await createTestDb();
  app = await createTestApp(testDb.db, [], { ...testEnv, RATE_LIMITS: 'off' });
});
afterAll(async () => {
  await app.close();
  await testDb.close();
});

it('lets load tests past the limits when RATE_LIMITS is off', async () => {
  const server = app.getHttpAdapter().getInstance();
  for (let i = 0; i < 12; i++) {
    const res = await server.inject({
      method: 'POST',
      url: '/v1/auth/guest',
      payload: { displayName: `Load ${String(i)}` },
    });
    expect(res.statusCode).toBe(200);
  }
});
