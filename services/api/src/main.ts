import { ConfigError, loadEnv, redactUrl } from '@watchalong/config';
import { Redis } from 'ioredis';
import pg from 'pg';
import { Logger } from 'nestjs-pino';
import { createApp } from './create-app.js';
import type { ReadinessCheck } from './health/readiness.js';

/** Process entry point: wires real dependencies and starts listening. */
async function main(): Promise<void> {
  let env;
  try {
    env = loadEnv();
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }

  // Step 1.2 replaces this pool with Prisma; until then it backs /ready only.
  const pool = new pg.Pool({
    connectionString: env.DATABASE_URL,
    max: 2,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  pool.on('error', (error) => {
    console.error('Postgres pool error:', error.message);
  });
  const redis = new Redis(env.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    keyPrefix: env.REDIS_KEY_PREFIX,
  });
  redis.on('error', (error: Error) => {
    console.error('Redis error:', error.message);
  });

  const readinessChecks: ReadinessCheck[] = [
    {
      name: 'postgres',
      check: async () => {
        await pool.query('SELECT 1');
      },
    },
    {
      name: 'redis',
      check: async () => {
        await redis.ping();
      },
    },
  ];

  const app = await createApp({ env, readinessChecks });
  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onClose', async () => {
      await Promise.allSettled([pool.end(), redis.quit()]);
    });

  await app.listen({ port: env.API_PORT, host: '0.0.0.0' });
  app
    .get(Logger)
    .log(`API listening on :${String(env.API_PORT)} (db ${redactUrl(env.DATABASE_URL)})`);
}

void main();
