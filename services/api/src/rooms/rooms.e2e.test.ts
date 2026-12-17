import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import { decodeJwt } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../test/app.js';
import { actAs } from '../test/session.js';
import { RecordingMediaAdmin } from './media-admin.js';
import { can, outranks } from './permissions.js';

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

interface Created {
  slug: string;
  myRole: string;
}

async function setup(access: 'link' | 'knock' | 'invite' = 'link') {
  const host = await actAs(app, testDb.db, 'host');
  const viewer = await actAs(app, testDb.db, 'viewer');
  const guest = await actAs(app, testDb.db, 'guest_one', true);
  const room = (
    await host.call('POST', '/v1/rooms', { name: 'Movie Night', access })
  ).json<Created>();
  return { host, viewer, guest, slug: room.slug, room };
}

const sourcesOf = (token: string) =>
  (decodeJwt(token).video as { canPublishSources: string[] }).canPublishSources;

describe('rooms', () => {
  it('creates a room with the creator as host; guests cannot create', async () => {
    const { room, guest } = await setup();
    expect(room).toMatchObject({ myRole: 'host' });
    expect((await guest.call('POST', '/v1/rooms', { name: 'x' })).statusCode).toBe(403);
  });

  it('link rooms: join returns a LiveKit token whose grants follow the role', async () => {
    const { slug, viewer, guest } = await setup();
    const joined = (await viewer.call('POST', `/v1/rooms/${slug}/join`)).json<{
      status: string;
      livekit: { token: string };
    }>();
    expect(joined.status).toBe('joined');
    expect(sourcesOf(joined.livekit.token)).toContain('screen_share');
    const asGuest = (await guest.call('POST', `/v1/rooms/${slug}/join`)).json<{
      livekit: { token: string };
    }>();
    expect(sourcesOf(asGuest.livekit.token)).not.toContain('screen_share');
    expect((await viewer.call('GET', `/v1/rooms/${slug}/members`)).json()).toHaveLength(3);
  });

  it('knock rooms: waiting until a host admits', async () => {
    const { slug, host, viewer } = await setup('knock');
    expect((await viewer.call('POST', `/v1/rooms/${slug}/join`)).json()).toMatchObject({
      status: 'waiting',
    });
    expect((await viewer.call('GET', `/v1/rooms/${slug}/requests`)).statusCode).toBe(403);
    expect((await host.call('GET', `/v1/rooms/${slug}/requests`)).json()).toMatchObject([
      { username: 'viewer' },
    ]);
    expect(
      (await host.call('POST', `/v1/rooms/${slug}/requests/${viewer.user.id}/admit`)).statusCode,
    ).toBe(204);
    expect((await viewer.call('POST', `/v1/rooms/${slug}/join`)).json()).toMatchObject({
      status: 'joined',
    });
  });

  it('invite-only and locked rooms keep newcomers out', async () => {
    const invite = await setup('invite');
    expect((await invite.viewer.call('POST', `/v1/rooms/${invite.slug}/join`)).statusCode).toBe(
      403,
    );
    await testDb.reset();
    const { slug, host, viewer } = await setup();
    await host.call('PATCH', `/v1/rooms/${slug}`, { locked: true });
    expect((await viewer.call('POST', `/v1/rooms/${slug}/join`)).statusCode).toBe(423);
  });

  it('roles, kick and ban follow the permission matrix', async () => {
    const { slug, host, viewer, guest } = await setup();
    await viewer.call('POST', `/v1/rooms/${slug}/join`);
    await guest.call('POST', `/v1/rooms/${slug}/join`);
    // Members cannot moderate or rename.
    expect(
      (await viewer.call('POST', `/v1/rooms/${slug}/members/${guest.user.id}/kick`)).statusCode,
    ).toBe(403);
    expect((await viewer.call('PATCH', `/v1/rooms/${slug}`, { name: 'Mine' })).statusCode).toBe(
      403,
    );
    // Host promotes; cohost can ban a guest but not the host.
    expect(
      (await host.call('PATCH', `/v1/rooms/${slug}/members/${viewer.user.id}`, { role: 'cohost' }))
        .statusCode,
    ).toBe(204);
    expect(
      (await viewer.call('POST', `/v1/rooms/${slug}/members/${host.user.id}/kick`)).statusCode,
    ).toBe(403);
    expect(
      (await viewer.call('POST', `/v1/rooms/${slug}/members/${guest.user.id}/ban`)).statusCode,
    ).toBe(204);
    expect((await guest.call('POST', `/v1/rooms/${slug}/join`)).statusCode).toBe(403);
    expect(
      (await host.call('DELETE', `/v1/rooms/${slug}/members/${guest.user.id}/ban`)).statusCode,
    ).toBe(204);
    expect((await guest.call('POST', `/v1/rooms/${slug}/join`)).json()).toMatchObject({
      status: 'joined',
    });
    // Only the host archives.
    expect((await viewer.call('DELETE', `/v1/rooms/${slug}`)).statusCode).toBe(403);
    expect((await host.call('DELETE', `/v1/rooms/${slug}`)).statusCode).toBe(204);
    expect((await host.call('GET', `/v1/rooms/${slug}`)).statusCode).toBe(404);
  });

  it('enforces the participant cap', async () => {
    const { slug, host, viewer, guest } = await setup();
    await host.call('PATCH', `/v1/rooms/${slug}`, { settings: { maxParticipants: 2 } });
    await viewer.call('POST', `/v1/rooms/${slug}/join`);
    expect((await guest.call('POST', `/v1/rooms/${slug}/join`)).statusCode).toBe(409);
  });
});

describe('call moderation', () => {
  it('hosts mute one or everyone and kicks drop people from the call', async () => {
    const { slug, host, viewer, guest } = await setup();
    await viewer.call('POST', `/v1/rooms/${slug}/join`);
    await guest.call('POST', `/v1/rooms/${slug}/join`);
    const roomId = (await host.call('GET', `/v1/rooms/${slug}`)).json<{ id: string }>().id;

    expect((await viewer.call('POST', `/v1/rooms/${slug}/mute-all`)).statusCode).toBe(403);
    expect(
      (await viewer.call('POST', `/v1/rooms/${slug}/members/${guest.user.id}/mute`)).statusCode,
    ).toBe(403);
    expect(
      (await host.call('POST', `/v1/rooms/${slug}/members/${guest.user.id}/mute`)).statusCode,
    ).toBe(204);
    expect((await host.call('POST', `/v1/rooms/${slug}/mute-all`)).statusCode).toBe(204);
    expect(
      (await host.call('POST', `/v1/rooms/${slug}/members/${viewer.user.id}/kick`)).statusCode,
    ).toBe(204);
    expect(media.calls).toEqual([
      { action: 'mute', roomId, userId: guest.user.id },
      { action: 'muteAll', roomId, userId: host.user.id },
      { action: 'remove', roomId, userId: viewer.user.id },
    ]);
  });
});

describe('permission matrix', () => {
  it('ranks roles', () => {
    expect(can('cohost', 'member.remove')).toBe(true);
    expect(can('cohost', 'room.delete')).toBe(false);
    expect(can(null, 'room.update')).toBe(false);
    expect(outranks('cohost', 'member')).toBe(true);
    expect(outranks('cohost', 'cohost')).toBe(false);
  });
});
