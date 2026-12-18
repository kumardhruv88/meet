/**
 * Seeds a throwaway database for the k6 load tests (load/README.md): creates
 * users and prints signed access tokens as JSON. Rooms are created and joined
 * through the API by k6 itself. Refuses to run in production.
 *
 *   node dist/load-seed.js --users 400 > load/users.json
 */
import { parseArgs } from 'node:util';
import { loadEnv } from '@watchalong/config';
import { createDb } from '@watchalong/db';
import { AccessTokens } from './auth/access-tokens.js';

const env = loadEnv(process.env);
if (env.NODE_ENV === 'production') throw new Error('load-seed never runs in production');
if (env.JWT_PRIVATE_KEY === undefined) throw new Error('JWT_PRIVATE_KEY must match the API');

const { values } = parseArgs({ options: { users: { type: 'string', default: '400' } } });
const count = Number(values.users);
const run = Date.now().toString(36).slice(-6);

const db = createDb(env.DATABASE_URL);
const signer = await AccessTokens.create(env.JWT_PRIVATE_KEY);
const tokens: string[] = [];
for (let start = 0; start < count; start += 100) {
  const batch = await Promise.all(
    Array.from({ length: Math.min(100, count - start) }, (_, i) =>
      db.user.create({
        data: {
          username: `ld${run}_${String(start + i)}`,
          displayName: `Load ${String(start + i)}`,
        },
        select: { id: true },
      }),
    ),
  );
  tokens.push(...(await Promise.all(batch.map((u) => signer.sign({ sub: u.id, guest: false })))));
}
await db.$disconnect();
process.stdout.write(JSON.stringify({ tokens }));
