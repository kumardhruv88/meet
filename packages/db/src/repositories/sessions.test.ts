import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { User } from '../generated/client.js';
import { createTestDb, type TestDb } from '../testing.js';
import { SessionsRepository } from './sessions.js';

let t: TestDb;
let sessions: SessionsRepository;
let user: User;

const HOUR = 60 * 60 * 1000;
const now = new Date('2026-12-17T12:00:00Z');
const later = (ms: number) => new Date(now.getTime() + ms);

beforeAll(async () => {
  t = await createTestDb();
  sessions = new SessionsRepository(t.db);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  user = await t.db.user.create({ data: { username: 'priya', displayName: 'Priya' } });
});

async function start(hash = 'h0') {
  return sessions.create(
    {
      userId: user.id,
      refreshHash: hash,
      expiresAt: later(HOUR),
      userAgent: 'UA',
    },
    now,
  );
}

describe('SessionsRepository', () => {
  it('creates a session in a new family', async () => {
    const a = await start('a');
    const b = await start('b');
    expect(a.familyId).not.toBe(b.familyId);
    await expect(sessions.findByRefreshHash('a')).resolves.toMatchObject({ id: a.id });
  });

  it('rotates: revokes the old token and issues one in the same family', async () => {
    const first = await start('h0');
    const result = await sessions.rotate(
      'h0',
      { refreshHash: 'h1', expiresAt: later(2 * HOUR) },
      now,
    );
    expect(result.status).toBe('rotated');
    if (result.status !== 'rotated') return;
    expect(result.session).toMatchObject({
      familyId: first.familyId,
      userAgent: 'UA',
      revokedAt: null,
    });
    await expect(sessions.findByRefreshHash('h0')).resolves.toMatchObject({ revokedAt: now });
  });

  it('detects reuse of a rotated token and revokes the whole family', async () => {
    await start('h0');
    await sessions.rotate('h0', { refreshHash: 'h1', expiresAt: later(HOUR) }, now);
    const reuse = await sessions.rotate('h0', { refreshHash: 'h2', expiresAt: later(HOUR) }, now);
    expect(reuse).toEqual({ status: 'reused', userId: user.id });
    // The legitimate newer token is dead too.
    await expect(sessions.findByRefreshHash('h1')).resolves.toMatchObject({ revokedAt: now });
    await expect(sessions.findByRefreshHash('h2')).resolves.toBeNull();
  });

  it('lets only one of two concurrent rotations win', async () => {
    await start('h0');
    const [a, b] = await Promise.all([
      sessions.rotate('h0', { refreshHash: 'a1', expiresAt: later(HOUR) }, now),
      sessions.rotate('h0', { refreshHash: 'b1', expiresAt: later(HOUR) }, now),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual(['reused', 'rotated']);
    const live = await t.db.session.count({ where: { revokedAt: null } });
    expect(live).toBe(0);
  });

  it('reports unknown and expired tokens', async () => {
    await expect(
      sessions.rotate('nope', { refreshHash: 'x', expiresAt: later(HOUR) }, now),
    ).resolves.toEqual({ status: 'unknown' });
    await start('h0');
    await expect(
      sessions.rotate('h0', { refreshHash: 'x', expiresAt: later(3 * HOUR) }, later(2 * HOUR)),
    ).resolves.toEqual({ status: 'expired' });
  });

  it('revokes every session of a user', async () => {
    await start('a');
    await start('b');
    await expect(sessions.revokeAllForUser(user.id, now)).resolves.toBe(2);
    await expect(sessions.revokeAllForUser(user.id, now)).resolves.toBe(0);
  });

  it('deletes sessions expired beyond the grace period', async () => {
    await start('fresh');
    await t.db.session.create({
      data: {
        userId: user.id,
        familyId: crypto.randomUUID(),
        refreshHash: 'stale',
        createdAt: later(-30 * 24 * HOUR),
        expiresAt: later(-10 * 24 * HOUR),
      },
    });
    await expect(sessions.deleteExpired(now)).resolves.toBe(1);
    await expect(t.db.session.count()).resolves.toBe(1);
  });

  it('rejects an expiry before creation (CHECK)', async () => {
    await expect(
      t.db.session.create({
        data: {
          userId: user.id,
          familyId: crypto.randomUUID(),
          refreshHash: 'bad',
          createdAt: now,
          expiresAt: later(-1),
        },
      }),
    ).rejects.toThrow(/sessions_expiry_after_creation/);
  });
});
