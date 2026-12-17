import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Local development reads the repo-root .env; CI and production inject real env vars.
const rootEnv = new URL('../../.env', import.meta.url);
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

// Migrations must bypass the connection pooler (Neon: the non "-pooler" host).
// `prisma generate` needs no database, so a placeholder keeps it working without one.
const url =
  process.env.DIRECT_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgresql://placeholder@localhost:5432/placeholder';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url,
    // Only for `prisma migrate diff --from-migrations` (CI drift check); never production.
    ...(process.env.SHADOW_DATABASE_URL
      ? { shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL }
      : {}),
  },
});
