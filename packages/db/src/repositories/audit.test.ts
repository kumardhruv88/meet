import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../testing.js';
import { AuditRepository } from './audit.js';

let t: TestDb;
let audit: AuditRepository;
let roomId: string;

beforeAll(async () => {
  t = await createTestDb();
  audit = new AuditRepository(t.db);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  const owner = await t.db.user.create({ data: { username: 'owner', displayName: 'O' } });
  roomId = (
    await t.db.room.create({ data: { slug: 'abc-defg-hij', name: 'R', ownerId: owner.id } })
  ).id;
});

describe('AuditRepository', () => {
  it('records entries with defaults', async () => {
    const entry = await audit.record({ action: 'room.locked', roomId });
    expect(entry).toMatchObject({ action: 'room.locked', roomId, actorId: null, data: {} });
  });

  it('pages newest first with a limit and a cursor', async () => {
    const base = Date.parse('2026-12-01T00:00:00Z');
    for (let i = 0; i < 5; i++) {
      const e = await audit.record({ action: 'room.locked', roomId, data: { i } });
      await t.db.auditLog.update({ where: { id: e.id }, data: { at: new Date(base + i * 1000) } });
    }
    const page1 = await audit.listForRoom(roomId, { limit: 2 });
    expect(page1.map((e) => (e.data as { i: number }).i)).toEqual([4, 3]);
    const cursor = page1[1];
    if (cursor === undefined) throw new Error('expected a second entry');
    const page2 = await audit.listForRoom(roomId, { limit: 2, before: cursor.at });
    expect(page2.map((e) => (e.data as { i: number }).i)).toEqual([2, 1]);
  });

  it('clamps silly limits', async () => {
    await audit.record({ action: 'room.locked', roomId });
    await expect(audit.listForRoom(roomId, { limit: 0 })).resolves.toHaveLength(1);
  });

  it('keeps entries when the actor or room is deleted (SET NULL)', async () => {
    const actor = await t.db.user.create({ data: { username: 'actor', displayName: 'A' } });
    await audit.record({ action: 'member.banned', actorId: actor.id, roomId });
    await t.db.user.delete({ where: { id: actor.id } });
    await t.db.room.delete({ where: { id: roomId } });
    const [entry] = await t.db.auditLog.findMany();
    expect(entry).toMatchObject({ actorId: null, roomId: null, action: 'member.banned' });
  });

  it('deletes entries older than the retention cutoff', async () => {
    const old = await audit.record({ action: 'room.locked', roomId });
    await t.db.auditLog.update({ where: { id: old.id }, data: { at: new Date('2025-01-01') } });
    await audit.record({ action: 'room.unlocked', roomId });
    await expect(audit.deleteOlderThan(new Date('2026-01-01'))).resolves.toBe(1);
    await expect(t.db.auditLog.count()).resolves.toBe(1);
  });
});
