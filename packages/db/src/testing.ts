import { randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { createDb, type Db } from './client.js';
import { PrismaClient } from './generated/client.js';

const MIGRATIONS_DIR = new URL('../prisma/migrations/', import.meta.url);

/** The SQL of every migration, oldest first (the order `prisma migrate deploy` uses). */
export async function readMigrations(): Promise<{ name: string; sql: string }[]> {
  const entries = await readdir(MIGRATIONS_DIR, { withFileTypes: true });
  const names = entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  return Promise.all(
    names.map(async (name) => ({
      name,
      sql: await readFile(new URL(`${name}/migration.sql`, MIGRATIONS_DIR), 'utf8'),
    })),
  );
}

export interface TestDb {
  db: Db;
  kind: 'pglite' | 'postgres';
  /** Postgres schema holding the tables (raw SQL through `db` must qualify with it). */
  schema: string;
  /** Empties every table (fast; keeps the schema). */
  reset(): Promise<void>;
  /** Runs raw SQL in the test schema (for asserting constraints directly). */
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

async function tableNames(query: (sql: string) => Promise<{ rows: { name: string }[] }>) {
  const { rows } = await query(
    `SELECT tablename AS name FROM pg_tables WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'`,
  );
  return rows.map((r) => `"${r.name}"`).join(', ');
}

/**
 * A migrated, isolated database for tests, without Docker:
 * - `TEST_DATABASE_URL` set (CI service container): a throwaway schema on real Postgres.
 * - otherwise: in-memory PGlite (Postgres compiled to WASM).
 */
export async function createTestDb(): Promise<TestDb> {
  const migrations = await readMigrations();
  const url = process.env.TEST_DATABASE_URL;

  if (url === undefined || url === '') {
    const lite = new PGlite();
    for (const m of migrations) await lite.exec(m.sql);
    const db = new PrismaClient({ adapter: new PrismaPGlite(lite) });
    const tables = await tableNames((sql) => lite.query<{ name: string }>(sql));
    return {
      db,
      kind: 'pglite',
      schema: 'public',
      reset: async () => {
        await lite.exec(`TRUNCATE ${tables} CASCADE`);
      },
      exec: async (sql) => {
        await lite.exec(sql);
      },
      close: async () => {
        await db.$disconnect();
        await lite.close();
      },
    };
  }

  const schema = `test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await admin.query(`SET search_path TO "${schema}"`);
  for (const m of migrations) await admin.query(m.sql);
  const tables = await tableNames((sql) => admin.query<{ name: string }>(sql));
  const db = createDb(url, { schema, max: 2 });
  return {
    db,
    kind: 'postgres',
    schema,
    reset: async () => {
      await admin.query(`TRUNCATE ${tables} CASCADE`);
    },
    exec: async (sql) => {
      await admin.query(sql);
    },
    close: async () => {
      await db.$disconnect();
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    },
  };
}
