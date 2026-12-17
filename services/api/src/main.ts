import { ConfigError, loadEnv, redactUrl } from '@watchalong/config';
import { createDb } from '@watchalong/db';
import { Redis } from 'ioredis';
import { Logger } from 'nestjs-pino';
import { createApp } from './create-app.js';
import { redisStore } from './kv.js';
import { smtpMailer } from './mailer.js';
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

  // One Prisma client (and pool) per process; DATABASE_URL is the pooled Neon URL.
  const db = createDb(env.DATABASE_URL, {
    onPoolError: (error) => {
      console.error('Postgres pool error:', error.message);
    },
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
        await db.$queryRaw`SELECT 1`;
      },
    },
    {
      name: 'redis',
      check: async () => {
        await redis.ping();
      },
    },
  ];

  const app = await createApp({
    env,
    db,
    kv: redisStore(redis),
    mailer: smtpMailer(env),
    readinessChecks,
  });
  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onClose', async () => {
      await Promise.allSettled([db.$disconnect(), redis.quit()]);
    });

  await app.listen({ port: env.API_PORT, host: '0.0.0.0' });
  app
    .get(Logger)
    .log(`API listening on :${String(env.API_PORT)} (db ${redactUrl(env.DATABASE_URL)})`);
}

void main();
