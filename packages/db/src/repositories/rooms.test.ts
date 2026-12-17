import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { User } from '../generated/client.js';
import { createTestDb, type TestDb } from '../testing.js';
import { AuditRepository } from './audit.js';
import { RoomsRepository } from './rooms.js';

let t: TestDb;
let audit: AuditRepository;
let rooms: RoomsRepository;
let host: User;
let guest: User;

beforeAll(async () => {
  t = await createTestDb();
  audit = new AuditRepository(t.db);
  rooms = new RoomsRepository(t.db, audit);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  host = await t.db.user.create({ data: { username: 'host', displayName: 'Host' } });
  guest = await t.db.user.create({ data: { username: 'guest', displayName: 'Guest' } });
});

/** Deterministic random source: every call yields the same bytes. */
const constant = (value: number) => (bytes: Uint8Array<ArrayBuffer>) => bytes.fill(value);

describe('RoomsRepository', () => {
  it('creates a room with the owner as host, audited, in one transaction', async () => {
    const room = await rooms.create({ ownerId: host.id, name: '  Friday Movie  ' });
    expect(room).toMatchObject({
      name: 'Friday Movie',
      type: 'instant',
      access: 'link',
      locked: false,
    });
    expect(room.slug).toMatch(/^[a-z2-9]{3}-[a-z2-9]{4}-[a-z2-9]{3}$/);
    await expect(rooms.member(room.id, host.id)).resolves.toMatchObject({ role: 'host' });
    const log = await audit.listForRoom(room.id);
    expect(log.map((e) => e.action)).toEqual(['room.created']);
  });

  it('retries on a slug collision, then gives up cleanly', async () => {
    const fixed = new RoomsRepository(t.db, audit, constant(7));
    await fixed.create({ ownerId: host.id, name: 'A' });
    await expect(fixed.create({ ownerId: host.id, name: 'B' })).rejects.toMatchObject({
      code: 'P2002',
    });
    // The failed attempts left nothing behind.
    await expect(t.db.room.count()).resolves.toBe(1);
    await expect(t.db.auditLog.count()).resolves.toBe(1);
  });

  it('finds rooms by slug but not archived ones', async () => {
    const room = await rooms.create({ ownerId: host.id, name: 'R' });
    await expect(rooms.findBySlug(room.slug)).resolves.toMatchObject({ id: room.id });
    await rooms.archive(room.id, host.id);
    await expect(rooms.findBySlug(room.slug)).resolves.toBeNull();
  });

  it('join is idempotent and keeps an existing role', async () => {
    const room = await rooms.create({ ownerId: host.id, name: 'R' });
    await expect(rooms.join(room.id, guest.id)).resolves.toMatchObject({ role: 'member' });
    await expect(rooms.join(room.id, host.id, 'member')).resolves.toMatchObject({ role: 'host' });
    await expect(t.db.roomMember.count()).resolves.toBe(2);
  });

  it('banned users cannot rejoin', async () => {
    const room = await rooms.create({ ownerId: host.id, name: 'R' });
    await rooms.join(room.id, guest.id);
    await rooms.setBanned(room.id, host.id, guest.id, true);
    await expect(rooms.join(room.id, guest.id)).resolves.toBeNull();
    await rooms.setBanned(room.id, host.id, guest.id, false);
    await expect(rooms.join(room.id, guest.id)).resolves.toMatchObject({ banned: false });
  });

  it('role changes, locks and archive are audited with details', async () => {
    const room = await rooms.create({ ownerId: host.id, name: 'R' });
    await rooms.join(room.id, guest.id);
    await rooms.setRole(room.id, host.id, guest.id, 'cohost');
    await rooms.setLocked(room.id, host.id, true);
    await rooms.setLocked(room.id, host.id, false);
    await rooms.archive(room.id, null);
    const log = await audit.listForRoom(room.id);
    expect(log.map((e) => e.action)).toEqual([
      'room.archived',
      'room.unlocked',
      'room.locked',
      'member.role_changed',
      'room.created',
    ]);
    expect(log[3]?.data).toEqual({ userId: guest.id, from: 'member', to: 'cohost' });
  });

  it('setRole on a non-member fails without auditing', async () => {
    const room = await rooms.create({ ownerId: host.id, name: 'R' });
    await expect(rooms.setRole(room.id, host.id, guest.id, 'cohost')).rejects.toMatchObject({
      code: 'P2025',
    });
    await expect(t.db.auditLog.count()).resolves.toBe(1);
  });

  it('lists a user’s active rooms, most recent first', async () => {
    const older = await rooms.create({ ownerId: host.id, name: 'Older' });
    const newer = await rooms.create({ ownerId: host.id, name: 'Newer' });
    const archived = await rooms.create({ ownerId: host.id, name: 'Gone' });
    const banned = await rooms.create({ ownerId: guest.id, name: 'Banned' });
    await rooms.join(banned.id, host.id);
    await rooms.setBanned(banned.id, guest.id, host.id, true);
    await rooms.archive(archived.id, host.id);
    await rooms.join(older.id, host.id); // touches lastActiveAt
    const list = await rooms.listForUser(host.id);
    expect(list.map((r) => r.id)).toEqual([older.id, newer.id]);
  });

  it('owners cannot be hard-deleted while they own rooms', async () => {
    await rooms.create({ ownerId: host.id, name: 'R' });
    await expect(t.db.user.delete({ where: { id: host.id } })).rejects.toThrow();
  });
});
