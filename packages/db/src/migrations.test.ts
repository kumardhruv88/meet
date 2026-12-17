import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, readMigrations, type TestDb } from './testing.js';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
});

const insertUser = (username: string, extra = '') =>
  t.exec(
    `INSERT INTO users (id, username, display_name, updated_at${extra === '' ? '' : ', email, is_guest'})
     VALUES (gen_random_uuid(), '${username}', 'Someone', now()${extra})`,
  );

describe('migrations', () => {
  it('are named with a sortable timestamp prefix', async () => {
    const migrations = await readMigrations();
    expect(migrations.length).toBeGreaterThan(0);
    for (const m of migrations) expect(m.name).toMatch(/^\d{14}_[a-z0-9_]+$/);
  });

  it('apply cleanly and create every table', async () => {
    const tables = await t.db.$queryRaw<{ name: string }[]>`
      SELECT tablename AS name FROM pg_tables WHERE schemaname = ${t.schema} ORDER BY 1`;
    expect(tables.map((r) => r.name)).toEqual(
      expect.arrayContaining([
        'audit_log',
        'auth_identities',
        'room_members',
        'rooms',
        'sessions',
        'users',
      ]),
    );
  });
});

describe('CHECK constraints', () => {
  it('accept a valid user', async () => {
    await expect(insertUser('priya_01')).resolves.toBeUndefined();
  });

  it.each(['ab', 'Priya', 'has space', 'a'.repeat(21), 'émile'])(
    'reject username %j',
    async (username) => {
      await expect(insertUser(username)).rejects.toThrow(/users_username_format/);
    },
  );

  it('reject a mixed-case email', async () => {
    await expect(insertUser('priya', `, 'Priya@Example.com', false`)).rejects.toThrow(
      /users_email_lowercase/,
    );
  });

  it('reject a guest with an email', async () => {
    await expect(insertUser('guest_x', `, 'g@example.com', true`)).rejects.toThrow(
      /users_guest_has_no_email/,
    );
  });

  it('reject a malformed room slug (ambiguous letters l, o, 0, 1)', async () => {
    await insertUser('owner');
    const room = (slug: string) =>
      t.exec(
        `INSERT INTO rooms (id, slug, name, owner_id)
         SELECT gen_random_uuid(), '${slug}', 'Room', id FROM users WHERE username = 'owner'`,
      );
    await expect(room('abc-defg-hij')).resolves.toBeUndefined();
    for (const bad of ['abl-defg-hij', 'ab0-defg-hij', 'abc-defghij', 'ABC-DEFG-HIJ']) {
      await expect(room(bad)).rejects.toThrow(/rooms_slug_format/);
    }
  });
});
