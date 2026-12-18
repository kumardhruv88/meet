import { ConfigError, loadEnv, redactUrl } from '@watchalong/config';
import { createDb } from '@watchalong/db';
import { Redis } from 'ioredis';
import { Logger } from 'nestjs-pino';
import { createApp } from './create-app.js';
import { redisStore } from './redis-kv.js';
import { logMailer, smtpMailer } from './mailer.js';
import { redisRoomBus } from './realtime/redis-room-bus.js';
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
    max: env.DATABASE_POOL_SIZE,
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

  // A subscribed connection can't run other commands, so pub/sub gets its own.
  const bus = redisRoomBus(redis, redis.duplicate(), env.REDIS_KEY_PREFIX);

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
    mailer:
      (env.MAIL_DRIVER ?? (env.NODE_ENV === 'production' ? 'smtp' : 'log')) === 'log'
        ? logMailer()
        : smtpMailer(env),
    bus,
    readinessChecks,
  });
  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onClose', async () => {
      await Promise.allSettled([db.$disconnect(), bus.close(), redis.quit()]);
    });

  await app.listen({ port: env.API_PORT, host: '0.0.0.0' });
  app
    .get(Logger)
    .log(`API listening on :${String(env.API_PORT)} (db ${redactUrl(env.DATABASE_URL)})`);
}

void main();
