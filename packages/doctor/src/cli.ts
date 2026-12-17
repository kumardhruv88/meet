#!/usr/bin/env node
/**
 * `pnpm dev:doctor` — verifies the local development services are reachable.
 * Reads configuration from the environment (`.env` is loaded by the root script).
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { ConfigError, loadEnv } from '@watchalong/config';
import { Redis } from 'ioredis';
import pg from 'pg';
import { httpCheck, livekitHttpUrl, postgresCheck, redisCheck, storageCheck } from './checks.js';
import { exitCode, formatReport, runChecks } from './runner.js';

const TIMEOUT_MS = 15_000;

async function main(): Promise<number> {
  let env;
  try {
    env = loadEnv();
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`${error.message}\n\nCopy .env.example to .env and fill in the values.`);
      return 1;
    }
    throw error;
  }

  const results = await runChecks(
    [
      postgresCheck(
        env.DATABASE_URL,
        (url) => new pg.Client({ connectionString: url, connectionTimeoutMillis: TIMEOUT_MS }),
      ),
      redisCheck(
        env.REDIS_URL,
        env.REDIS_KEY_PREFIX,
        (url) =>
          new Redis(url, {
            lazyConnect: true,
            connectTimeout: TIMEOUT_MS,
            maxRetriesPerRequest: 1,
            retryStrategy: () => null,
          }),
      ),
      storageCheck(env.STORAGE_DIR, { mkdir, writeFile, readFile, rm }),
      httpCheck({
        name: 'LiveKit',
        url: livekitHttpUrl(env.LIVEKIT_URL),
        required: false,
        hint: 'Needed from step 2.5. Run livekit-server.exe --dev (see docs/13 §2).',
        fetch,
      }),
      httpCheck({
        name: 'Mailpit',
        url: new URL('/api/v1/info', env.MAILPIT_URL).toString(),
        required: false,
        hint: 'Needed from step 1.3. Run mailpit.exe (see docs/13 §2).',
        fetch,
      }),
    ],
    { timeoutMs: TIMEOUT_MS },
  );

  console.warn(`WatchAlong doctor (${env.NODE_ENV})\n`);
  console.warn(formatReport(results));
  return exitCode(results);
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  },
);
