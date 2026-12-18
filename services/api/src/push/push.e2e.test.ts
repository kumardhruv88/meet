import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { loadEnv } from '@watchalong/config';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PartiesService } from '../parties/parties.service.js';
import { createTestApp } from '../test/app.js';
import { actAs } from '../test/session.js';
import { PushService, webpush } from './push.service.js';

let testDb: TestDb;
let app: NestFastifyApplication;
const vapid = webpush.generateVAPIDKeys();
const sub = (n: number) => ({
  endpoint: `https://push.example.test/send/${String(n)}`,
  keys: { p256dh: 'BPk-key', auth: 'auth-secret' },
});

beforeAll(async () => {
  testDb = await createTestDb();
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
    REDIS_URL: 'redis://localhost:6379',
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
  });
  app = await createTestApp(testDb.db, [], env);
});
afterAll(async () => {
  await app.close();
  await testDb.close();
});
beforeEach(async () => {
  await testDb.reset();
  vi.restoreAllMocks();
});

describe('web push', () => {
  it('subscribes, delivers party reminders and forgets dead endpoints', async () => {
    const host = await actAs(app, testDb.db, 'host');
    const status = await host.call('GET', '/v1/push');
    expect(status.json()).toEqual({ publicKey: vapid.publicKey, subscribed: false });
    expect((await host.call('POST', '/v1/push/subscriptions', sub(1))).statusCode).toBe(204);
    expect((await host.call('POST', '/v1/push/subscriptions', sub(2))).statusCode).toBe(204);
    expect(
      (
        await host.call('POST', '/v1/push/subscriptions', {
          endpoint: 'http://x.test',
          keys: sub(1).keys,
        })
      ).statusCode,
    ).toBe(400);
    expect((await host.call('GET', '/v1/push')).json<{ subscribed: boolean }>().subscribed).toBe(
      true,
    );

    const deliveries: { endpoint: string; body: string }[] = [];
    vi.spyOn(
      PushService.prototype as unknown as {
        deliver: (t: { endpoint: string }, b: string) => Promise<void>;
      },
      'deliver',
    ).mockImplementation((target, body) => {
      if (target.endpoint.endsWith('/2'))
        return Promise.reject(Object.assign(new Error('gone'), { statusCode: 410 }));
      deliveries.push({ endpoint: target.endpoint, body });
      return Promise.resolve();
    });

    const { slug } = (await host.call('POST', '/v1/rooms', { name: 'Friday' })).json<{
      slug: string;
    }>();
    await host.call('POST', `/v1/rooms/${slug}/join`);
    await host.call('POST', '/v1/parties', {
      roomSlug: slug,
      name: 'Dune',
      startsAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    // No email on file: the push is the reminder.
    expect(await app.get(PartiesService).sweep(new Date())).toBe(1);
    expect(deliveries).toHaveLength(1);
    expect(JSON.parse(deliveries[0]?.body ?? '{}')).toMatchObject({
      title: 'Starting in 15 minutes: Dune',
      url: `/r/${slug}`,
    });
    // The 410 endpoint was dropped; the other one is removed by the user.
    expect(await testDb.db.pushSubscription.count()).toBe(1);
    const gone = await host.call(
      'DELETE',
      `/v1/push/subscriptions?endpoint=${encodeURIComponent(sub(1).endpoint)}`,
    );
    expect(gone.statusCode).toBe(204);
    expect(await testDb.db.pushSubscription.count()).toBe(0);
  });

  it('logs other failures and stays off without keys', async () => {
    const user = await actAs(app, testDb.db, 'pusher');
    await user.call('POST', '/v1/push/subscriptions', sub(3));
    vi.spyOn(
      PushService.prototype as unknown as { deliver: () => Promise<void> },
      'deliver',
    ).mockRejectedValue(Object.assign(new Error('rate limited'), { statusCode: 429 }));
    const push = app.get(PushService);
    expect(await push.notify([user.user.id], { title: 't', body: 'b', url: '/' })).toBe(0);
    expect(await testDb.db.pushSubscription.count()).toBe(1);

    const off = new PushService(
      testDb.db,
      loadEnv({
        NODE_ENV: 'test',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
        REDIS_URL: 'redis://localhost:6379',
      }),
    );
    expect(off.publicKey()).toBeNull();
    expect(await off.notify([user.user.id], { title: 't', body: 'b', url: '/' })).toBe(0);
  });
});
