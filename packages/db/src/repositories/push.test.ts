import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { User } from '../generated/client.js';
import { createTestDb, type TestDb } from '../testing.js';
import { MAX_PUSH_PER_USER, PushRepository } from './push.js';

let t: TestDb;
let push: PushRepository;
let asha: User;
let ravi: User;
const keys = { p256dh: 'p', auth: 'a' };

beforeAll(async () => {
  t = await createTestDb();
  push = new PushRepository(t.db);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  asha = await t.db.user.create({ data: { username: 'asha', displayName: 'Asha' } });
  ravi = await t.db.user.create({ data: { username: 'ravi', displayName: 'Ravi' } });
});

describe('PushRepository', () => {
  it('saves, moves, caps and removes subscriptions', async () => {
    await push.save(asha.id, { endpoint: 'https://push.test/1', keys });
    await push.save(ravi.id, { endpoint: 'https://push.test/1', keys });
    expect(await push.count(asha.id)).toBe(0);
    expect(await push.forUsers([ravi.id])).toEqual([
      { userId: ravi.id, endpoint: 'https://push.test/1', keys },
    ]);
    for (let i = 0; i < MAX_PUSH_PER_USER + 2; i++)
      await push.save(asha.id, { endpoint: `https://push.test/a${String(i)}`, keys });
    expect(await push.count(asha.id)).toBe(MAX_PUSH_PER_USER);
    await push.remove(ravi.id, 'https://push.test/1');
    expect(await push.count(ravi.id)).toBe(0);
    await push.forget(`https://push.test/a${String(MAX_PUSH_PER_USER + 1)}`);
    expect(await push.count(asha.id)).toBe(MAX_PUSH_PER_USER - 1);
    expect(await push.forUsers([])).toEqual([]);
  });
});
