import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../test/app.js';
import { actAs } from '../test/session.js';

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
beforeEach(async () => {
  await testDb.reset();
});

describe('profile', () => {
  it('updates the profile and rejects taken or invalid usernames', async () => {
    const a = await actAs(app, testDb.db, 'alice');
    await actAs(app, testDb.db, 'bob');
    const ok = await a.call('PATCH', '/v1/me', {
      displayName: 'Alice A',
      platforms: ['netflix', 'netflix', 'prime'],
      region: 'US',
    });
    expect(ok.json()).toMatchObject({
      displayName: 'Alice A',
      platforms: ['netflix', 'prime'],
      region: 'US',
    });
    expect((await a.call('PATCH', '/v1/me', { username: 'bob' })).statusCode).toBe(409);
    expect((await a.call('PATCH', '/v1/me', { username: 'No Spaces' })).statusCode).toBe(400);
    expect((await a.call('PATCH', '/v1/me', { email: 'x@y.z' })).statusCode).toBe(400); // not editable here
    expect((await a.call('GET', '/v1/me')).json()).toMatchObject({
      username: 'alice',
      email: null,
    });
  });
});

describe('friends and blocks', () => {
  it('request → accept → list → unfriend', async () => {
    const a = await actAs(app, testDb.db, 'alice');
    const b = await actAs(app, testDb.db, 'bob');
    expect((await a.call('POST', '/v1/friends/requests', { username: 'bob' })).json()).toEqual({
      status: 'requested',
    });
    expect((await a.call('POST', '/v1/friends/requests', { username: 'bob' })).json()).toEqual({
      status: 'already-requested',
    });
    expect((await b.call('GET', '/v1/friends')).json()).toMatchObject({
      incoming: [{ username: 'alice' }],
    });
    expect((await a.call('POST', `/v1/friends/requests/${b.user.id}/accept`)).statusCode).toBe(404); // not mine to accept
    expect((await b.call('POST', `/v1/friends/requests/${a.user.id}/accept`)).statusCode).toBe(204);
    expect((await a.call('GET', '/v1/friends')).json()).toMatchObject({
      friends: [{ username: 'bob' }],
      incoming: [],
      outgoing: [],
    });
    expect((await b.call('DELETE', `/v1/friends/${a.user.id}`)).statusCode).toBe(204);
    expect((await a.call('GET', '/v1/friends')).json()).toMatchObject({ friends: [] });
  });

  it('a mutual request auto-accepts', async () => {
    const a = await actAs(app, testDb.db, 'alice');
    const b = await actAs(app, testDb.db, 'bob');
    await a.call('POST', '/v1/friends/requests', { username: 'bob' });
    expect((await b.call('POST', '/v1/friends/requests', { username: 'alice' })).json()).toEqual({
      status: 'accepted',
    });
  });

  it('blocking hides profiles both ways and prevents requests', async () => {
    const a = await actAs(app, testDb.db, 'alice');
    const b = await actAs(app, testDb.db, 'bob');
    expect((await a.call('POST', `/v1/blocks/${b.user.id}`)).statusCode).toBe(204);
    expect((await b.call('GET', '/v1/users/alice')).statusCode).toBe(404);
    expect((await a.call('GET', '/v1/users/bob')).statusCode).toBe(404);
    expect((await b.call('POST', '/v1/friends/requests', { username: 'alice' })).statusCode).toBe(
      404,
    );
    expect((await b.call('DELETE', `/v1/blocks/${a.user.id}`)).statusCode).toBe(404); // only the blocker can unblock
    expect((await a.call('GET', '/v1/friends')).json()).toMatchObject({
      blocked: [{ username: 'bob' }],
    });
    expect((await a.call('DELETE', `/v1/blocks/${b.user.id}`)).statusCode).toBe(204);
    expect((await b.call('GET', '/v1/users/alice')).json()).toMatchObject({ username: 'alice' });
  });
});
