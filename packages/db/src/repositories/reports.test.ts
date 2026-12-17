import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Room, User } from '../generated/client.js';
import { createTestDb, type TestDb } from '../testing.js';
import { MessagesRepository } from './messages.js';
import { ReportsRepository } from './reports.js';

let t: TestDb;
let reports: ReportsRepository;
let messages: MessagesRepository;
let users: User[];
let room: Room;

beforeAll(async () => {
  t = await createTestDb();
  reports = new ReportsRepository(t.db);
  messages = new MessagesRepository(t.db);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  users = await Promise.all(
    ['asha', 'ravi', 'meera', 'kabir'].map((u) =>
      t.db.user.create({ data: { username: u, displayName: u } }),
    ),
  );
  room = await t.db.room.create({
    data: { slug: 'abc-defg-hij', name: 'R', ownerId: users[0]?.id ?? '' },
  });
});

describe('ReportsRepository', () => {
  it('takes one report per reporter, groups open ones and counts distinct reporters', async () => {
    const [asha, ravi, meera, kabir] = users as [User, User, User, User];
    const { message: m1 } = await messages.create({
      roomId: room.id,
      authorId: asha.id,
      clientId: 'c1',
      body: 'rude',
    });
    const { message: m2 } = await messages.create({
      roomId: room.id,
      authorId: asha.id,
      clientId: 'c2',
      body: 'spam',
    });
    const file = (messageId: string, reporterId: string, reason: 'spam' | 'hate') =>
      reports.create({ roomId: room.id, messageId, reporterId, authorId: asha.id, reason });

    expect(await file(m1.id, ravi.id, 'hate')).toBe(true);
    expect(await file(m1.id, ravi.id, 'spam')).toBe(false);
    await file(m1.id, meera.id, 'spam');
    await file(m2.id, kabir.id, 'spam');
    await file(m2.id, ravi.id, 'spam');

    expect(await reports.distinctReporters(room.id, asha.id, new Date(0))).toBe(3);
    expect(await reports.distinctReporters(room.id, asha.id, new Date(Date.now() + 60_000))).toBe(
      0,
    );
    const open = await reports.open(room.id);
    expect(open).toHaveLength(2);
    expect(open[0]).toMatchObject({
      messageId: m1.id,
      authorName: 'asha',
      text: 'rude',
      count: 2,
      reasons: ['hate', 'spam'],
    });

    expect(await reports.resolve(room.id, m1.id)).toBe(2);
    expect((await reports.open(room.id)).map((r) => r.messageId)).toEqual([m2.id]);
    await expect(
      t.db.messageReport.create({
        data: { roomId: room.id, messageId: m2.id, reporterId: meera.id, reason: 'bogus' },
      }),
    ).rejects.toThrow();
  });
});
