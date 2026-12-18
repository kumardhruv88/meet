import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RecordingMediaAdmin } from '../rooms/media-admin.js';
import { createTestApp } from '../test/app.js';
import { actAs } from '../test/session.js';
import type { DestinationView, LiveView } from './live.service.js';

let testDb: TestDb;
let app: NestFastifyApplication;
const media = new RecordingMediaAdmin();

beforeAll(async () => {
  testDb = await createTestDb();
  app = await createTestApp(testDb.db, [], undefined, { media });
});
afterAll(async () => {
  await app.close();
  await testDb.close();
});
beforeEach(async () => {
  await testDb.reset();
  media.calls.length = 0;
});

async function room() {
  const host = await actAs(app, testDb.db, 'streamer');
  const { slug } = (await host.call('POST', '/v1/rooms', { name: 'Ranked grind' })).json<{
    slug: string;
  }>();
  await host.call('POST', `/v1/rooms/${slug}/join`);
  const viewer = await actAs(app, testDb.db, 'viewer');
  await viewer.call('POST', `/v1/rooms/${slug}/join`);
  return { host, viewer, slug };
}

const webhook = (body: object, auth = 'test') =>
  app
    .getHttpAdapter()
    .getInstance()
    .inject({
      method: 'POST',
      url: '/v1/livekit/webhook',
      headers: { 'content-type': 'application/webhook+json', authorization: auth },
      payload: JSON.stringify(body),
    });

describe('stream destinations', () => {
  it('saves keys sealed and never returns them', async () => {
    const { host, viewer } = await room();
    const created = await host.call('POST', '/v1/stream/destinations', {
      platform: 'twitch',
      key: 'live_123456_abcd',
    });
    expect(created.statusCode).toBe(201);
    const twitch = created.json<DestinationView>();
    expect(twitch).toMatchObject({
      name: 'Twitch',
      url: 'rtmp://live.twitch.tv/app',
      keyHint: '••••abcd',
    });
    expect(created.body).not.toContain('live_123456');
    const row = await testDb.db.streamDestination.findUniqueOrThrow({ where: { id: twitch.id } });
    expect(row.keySealed).not.toContain('live_123456');

    expect(
      (await host.call('POST', '/v1/stream/destinations', { platform: 'kick', key: 'abcd1234' }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await host.call('POST', '/v1/stream/destinations', {
          platform: 'custom',
          key: 'k1234',
          url: 'https://x.test/live',
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await host.call('POST', '/v1/stream/destinations', { platform: 'twitch', key: 'has/slash' }))
        .statusCode,
    ).toBe(400);

    const patched = await host.call('PATCH', `/v1/stream/destinations/${twitch.id}`, {
      key: 'newkey9876',
      enabled: false,
    });
    expect(patched.json<DestinationView>()).toMatchObject({ keyHint: '••••9876', enabled: false });
    expect(
      (await viewer.call('PATCH', `/v1/stream/destinations/${twitch.id}`, { name: 'x' }))
        .statusCode,
    ).toBe(404);
    expect((await viewer.call('GET', '/v1/stream/destinations')).json()).toEqual({
      destinations: [],
    });
    expect((await host.call('DELETE', `/v1/stream/destinations/${twitch.id}`)).statusCode).toBe(
      204,
    );
    expect((await host.call('GET', '/v1/stream/destinations')).json()).toEqual({
      destinations: [],
    });
  });
});

describe('go live', () => {
  it('multistreams through egress, follows webhooks and stops', async () => {
    const { host, viewer, slug } = await room();
    const base = `/v1/rooms/${slug}/live`;
    const yt = (
      await host.call('POST', '/v1/stream/destinations', {
        platform: 'youtube',
        key: 'yt-key-0001',
      })
    ).json<DestinationView>();
    const custom = (
      await host.call('POST', '/v1/stream/destinations', {
        platform: 'custom',
        key: 'secret42',
        url: 'rtmps://ingest.example/app/',
      })
    ).json<DestinationView>();

    // In the room only: no egress.
    expect(
      (await host.call('POST', base, { source: 'Valorant' })).json<LiveView>().destinations,
    ).toEqual([]);
    expect(media.calls).toEqual([]);
    expect((await viewer.call('GET', base)).json<{ live: LiveView }>().live.userId).toBe(
      host.user.id,
    );
    expect((await viewer.call('POST', base, {})).statusCode).toBe(409);

    // Streaming-service content is never restreamed.
    const blocked = await host.call('POST', base, {
      destinations: [yt.id],
      source: 'Stranger Things | Netflix',
    });
    expect(blocked.statusCode).toBe(403);

    const live = (
      await host.call('POST', base, {
        destinations: [yt.id, custom.id],
        quality: '720p60',
        source: 'Elden Ring',
      })
    ).json<LiveView>();
    expect(live.destinations.map((d) => d.state)).toEqual(['starting', 'starting']);
    const started = media.calls.find((c) => c.action === 'startStream');
    expect(started?.urls).toEqual([
      'rtmp://a.rtmp.youtube.com/live2/yt-key-0001',
      'rtmps://ingest.example/app/secret42',
    ]);
    // Keys stay out of what the room sees.
    expect(JSON.stringify((await viewer.call('GET', base)).json())).not.toContain('secret42');

    expect(
      (await webhook({ egressId: 'EG_1', state: 'active', streams: [] }, 'forged')).statusCode,
    ).toBe(401);
    const hook = await webhook({
      egressId: 'EG_1',
      state: 'active',
      streams: [
        { url: 'rtmp://a.rtmp.youtube.com/live2/yt-key-0001', state: 'live' },
        {
          url: 'rtmps://ingest.example/app/secret42',
          state: 'failed',
          error: 'connection refused',
        },
      ],
    });
    expect(hook.statusCode).toBe(204);
    expect((await host.call('GET', base)).json<{ live: LiveView }>().live.destinations).toEqual([
      expect.objectContaining({ state: 'live' }),
      expect.objectContaining({ state: 'failed', error: 'connection refused' }),
    ]);
    expect(
      (await webhook({ egressId: 'EG_unknown', state: 'active', streams: [] })).statusCode,
    ).toBe(204);
    await webhook({ egressId: 'EG_1', state: 'ended', streams: [] });
    expect(
      (await host.call('GET', base))
        .json<{ live: LiveView }>()
        .live.destinations.map((d) => d.state),
    ).toEqual(['stopped', 'stopped']);

    // Nothing shared: the SFU refuses.
    media.failNextStream = true;
    expect((await host.call('POST', base, { destinations: [yt.id] })).statusCode).toBe(503);
    expect(
      (await host.call('POST', base, { destinations: ['00000000-0000-7000-8000-000000000000'] }))
        .statusCode,
    ).toBe(404);

    await host.call('POST', base, { destinations: [yt.id] });
    expect((await viewer.call('DELETE', base)).statusCode).toBe(403);
    expect((await host.call('DELETE', base)).statusCode).toBe(204);
    expect(media.calls.at(-1)).toMatchObject({ action: 'stopStream' });
    expect((await host.call('GET', base)).json()).toEqual({ live: null });
    expect((await host.call('DELETE', base)).statusCode).toBe(204);
  });

  it('restarts egress, handles failures and lets a host stop someone else', async () => {
    const { host, viewer, slug } = await room();
    const base = `/v1/rooms/${slug}/live`;
    await testDb.db.roomMember.updateMany({
      where: { userId: viewer.user.id },
      data: { role: 'cohost' },
    });
    const tw = (
      await host.call('POST', '/v1/stream/destinations', {
        platform: 'twitch',
        key: 'tw-key-0001',
        name: 'Main',
      })
    ).json<DestinationView>();
    const renamed = await host.call('PATCH', `/v1/stream/destinations/${tw.id}`, {
      name: 'Twitch alt',
      url: 'rtmps://ingest.example/app',
    });
    expect(renamed.json<DestinationView>()).toMatchObject({
      name: 'Twitch alt',
      url: 'rtmps://ingest.example/app',
      keyHint: '••••0001',
    });

    await host.call('POST', base, { destinations: [tw.id] });
    const first = media.lastEgressId;
    await host.call('POST', base, { destinations: [tw.id] });
    expect(media.calls.filter((c) => c.action === 'stopStream')).toHaveLength(1);
    await webhook({
      egressId: media.lastEgressId,
      state: 'failed',
      error: 'ingest closed',
      streams: [],
    });
    expect(
      (await host.call('GET', base)).json<{ live: LiveView }>().live.destinations[0],
    ).toMatchObject({
      state: 'failed',
      error: 'ingest closed',
    });
    // A stale egress id no longer matches the session.
    expect((await webhook({ egressId: first, state: 'active', streams: [] })).statusCode).toBe(204);
    expect((await viewer.call('DELETE', base)).statusCode).toBe(204);
    expect((await viewer.call('GET', base)).json()).toEqual({ live: null });
    const outsider = await actAs(app, testDb.db, 'outsider');
    expect((await outsider.call('GET', base)).statusCode).toBe(403);
    expect((await outsider.call('GET', '/v1/rooms/abc-defg-hij/live')).statusCode).toBe(404);
  });
});
