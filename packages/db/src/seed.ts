import { loadEnv } from '@watchalong/config';
import { createDb } from './client.js';

/**
 * Development data: two users and a persistent room, idempotent (safe to rerun).
 * Run with `pnpm --filter @watchalong/db seed` after `migrate:deploy`.
 */
async function seed(): Promise<void> {
  const env = loadEnv();
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed a production database.');
  }
  const db = createDb(env.DATABASE_URL, { max: 1 });
  try {
    const alice = await db.user.upsert({
      where: { username: 'alice' },
      update: {},
      create: {
        username: 'alice',
        displayName: 'Alice',
        email: 'alice@watchalong.local',
        platforms: ['netflix', 'youtube'],
      },
    });
    const bob = await db.user.upsert({
      where: { username: 'bob' },
      update: {},
      create: {
        username: 'bob',
        displayName: 'Bob',
        email: 'bob@watchalong.local',
        platforms: ['prime'],
      },
    });
    const room = await db.room.upsert({
      where: { slug: 'mvn-ight-wat' },
      update: {},
      create: {
        slug: 'mvn-ight-wat',
        name: 'Movie Night',
        type: 'persistent',
        ownerId: alice.id,
        members: {
          create: [
            { userId: alice.id, role: 'host' },
            { userId: bob.id, role: 'member' },
          ],
        },
      },
    });
    console.warn(`Seeded users alice, bob and room ${room.slug}.`);
  } finally {
    await db.$disconnect();
  }
}

await seed();
