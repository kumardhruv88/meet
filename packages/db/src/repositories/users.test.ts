import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../testing.js';
import { AuditRepository } from './audit.js';
import { GUEST_TTL_MS, UsersRepository } from './users.js';

let t: TestDb;
let users: UsersRepository;

beforeAll(async () => {
  t = await createTestDb();
  users = new UsersRepository(t.db, new AuditRepository(t.db));
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
});

const google = (sub: string, email: string | null, displayName = 'Priya Sharma') => ({
  provider: 'google' as const,
  providerSub: sub,
  email,
  displayName,
});

describe('UsersRepository', () => {
  it('creates a user with an identity and derives the username from the email', async () => {
    const { user, created } = await users.upsertFromIdentity(google('g-1', 'Priya.S@Gmail.com'));
    expect(created).toBe(true);
    expect(user).toMatchObject({ username: 'priya_s', email: 'priya.s@gmail.com', isGuest: false });
    expect(user.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/); // UUID v7
    await expect(users.findByIdentity('google', 'g-1')).resolves.toMatchObject({ id: user.id });
  });

  it('returns the same user on the next sign-in', async () => {
    const first = await users.upsertFromIdentity(google('g-1', 'p@x.com'));
    const again = await users.upsertFromIdentity(google('g-1', 'p@x.com'));
    expect(again).toEqual({ user: first.user, created: false });
  });

  it('links a new provider to the account with the same email', async () => {
    const { user } = await users.upsertFromIdentity(google('g-1', 'p@x.com'));
    const linked = await users.upsertFromIdentity({
      provider: 'github',
      providerSub: 'gh-9',
      email: 'P@X.com',
      displayName: 'p',
    });
    expect(linked).toEqual({ user, created: false });
    await expect(users.findByIdentity('github', 'gh-9')).resolves.toMatchObject({ id: user.id });
  });

  it('adds a random suffix when the username is taken', async () => {
    await users.upsertFromIdentity(google('g-1', 'sam@a.com', 'Sam'));
    const { user } = await users.upsertFromIdentity(google('g-2', 'sam@b.com', 'Sam'));
    expect(user.username).toMatch(/^sam_[a-z2-9]{4}$/);
  });

  it('uses the display name when there is no email', async () => {
    const { user } = await users.upsertFromIdentity(google('g-1', null, 'Arjun Mehta'));
    expect(user).toMatchObject({ username: 'arjun_mehta', email: null });
  });

  it('finds by email case-insensitively and ignores deleted users', async () => {
    const { user } = await users.upsertFromIdentity(google('g-1', 'a@x.com'));
    await expect(users.findByEmail(' A@X.COM ')).resolves.toMatchObject({ id: user.id });
    await expect(users.findById(user.id)).resolves.toMatchObject({ id: user.id });
    await users.softDelete(user.id);
    await expect(users.findByEmail('a@x.com')).resolves.toBeNull();
    await expect(users.findById(user.id)).resolves.toBeNull();
    await expect(users.findByIdentity('google', 'g-1')).resolves.toBeNull();
  });

  it('soft delete frees the email, revokes sessions and is audited', async () => {
    const { user } = await users.upsertFromIdentity(google('g-1', 'a@x.com'));
    await t.db.session.create({
      data: {
        userId: user.id,
        familyId: crypto.randomUUID(),
        refreshHash: 'h1',
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    await users.softDelete(user.id);
    const sessions = await t.db.session.findMany({ where: { userId: user.id } });
    expect(sessions.every((s) => s.revokedAt !== null)).toBe(true);
    const audit = await t.db.auditLog.findMany({ where: { actorId: user.id } });
    expect(audit.map((a) => a.action)).toEqual(['user.deleted']);
    // The email can be used by a new account.
    const fresh = await users.upsertFromIdentity(google('g-2', 'a@x.com'));
    expect(fresh.created).toBe(true);
  });

  it('creates guests with a generated username and no email', async () => {
    const guest = await users.createGuest('  Movie Fan ');
    expect(guest).toMatchObject({ isGuest: true, email: null, displayName: 'Movie Fan' });
    expect(guest.username).toMatch(/^guest_[a-z2-9]{8}$/);
  });

  it('deletes only expired guests that own no rooms', async () => {
    const now = new Date();
    const old = new Date(now.getTime() - GUEST_TTL_MS - 1_000);
    const expired = await users.createGuest('old');
    const ownsRoom = await users.createGuest('host');
    await users.createGuest('fresh');
    await t.db.user.updateMany({
      where: { id: { in: [expired.id, ownsRoom.id] } },
      data: { createdAt: old },
    });
    await t.db.room.create({ data: { slug: 'abc-defg-hij', name: 'R', ownerId: ownsRoom.id } });
    await expect(users.deleteExpiredGuests(now)).resolves.toBe(1);
    await expect(t.db.user.count()).resolves.toBe(2);
  });
});
