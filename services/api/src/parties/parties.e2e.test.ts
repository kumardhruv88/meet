import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestDb, type TestDb } from '@watchalong/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, FakeMailer } from '../test/app.js';
import { actAs } from '../test/session.js';
import { escapeText, fold, toIcs } from './ics.js';
import { PartiesService, type PartyView } from './parties.service.js';

let testDb: TestDb;
let app: NestFastifyApplication;
const mailer = new FakeMailer();
const HOUR = 60 * 60 * 1000;

beforeAll(async () => {
  testDb = await createTestDb();
  app = await createTestApp(testDb.db, [], undefined, { mailer });
});
afterAll(async () => {
  await app.close();
  await testDb.close();
});
beforeEach(async () => {
  await testDb.reset();
  mailer.sent.length = 0;
});

async function room() {
  const host = await actAs(app, testDb.db, 'host');
  await testDb.db.user.update({ where: { id: host.user.id }, data: { email: 'host@x.test' } });
  const { slug } = (await host.call('POST', '/v1/rooms', { name: 'Friday' })).json<{
    slug: string;
  }>();
  await host.call('POST', `/v1/rooms/${slug}/join`);
  const friend = await actAs(app, testDb.db, 'friend');
  await testDb.db.user.update({ where: { id: friend.user.id }, data: { email: 'friend@x.test' } });
  await friend.call('POST', `/v1/rooms/${slug}/join`);
  return { host, friend, slug };
}

describe('watch parties', () => {
  it('schedules, lists, RSVPs, edits, exports and cancels', async () => {
    const { host, friend, slug } = await room();
    const startsAt = new Date(Date.now() + 30 * HOUR).toISOString();
    const created = await host.call('POST', '/v1/parties', {
      roomSlug: slug,
      name: 'Dune night',
      startsAt,
      note: 'Bring snacks; popcorn, please',
    });
    expect(created.statusCode).toBe(201);
    const party = created.json<PartyView>();
    expect(party).toMatchObject({ myRsvp: 'going', canEdit: true, counts: { going: 1 } });

    expect(
      (await friend.call('GET', '/v1/parties')).json<{ parties: PartyView[] }>().parties,
    ).toHaveLength(1);
    expect(
      (await friend.call('GET', `/v1/rooms/${slug}/parties`)).json<{ parties: PartyView[] }>()
        .parties[0]?.canEdit,
    ).toBe(false);
    const rsvp = await friend.call('PUT', `/v1/parties/${party.id}/rsvp`, { status: 'maybe' });
    expect(rsvp.json<PartyView>()).toMatchObject({
      myRsvp: 'maybe',
      counts: { going: 1, maybe: 1 },
    });

    expect(
      (await friend.call('PATCH', `/v1/parties/${party.id}`, { name: 'Mine now' })).statusCode,
    ).toBe(403);
    const moved = await host.call('PATCH', `/v1/parties/${party.id}`, { durationMin: 170 });
    expect(moved.json<PartyView>().durationMin).toBe(170);
    const past = await host.call('PATCH', `/v1/parties/${party.id}`, {
      startsAt: '2020-01-01T00:00:00Z',
    });
    expect(past.statusCode).toBe(400);

    const ics = await friend.call('GET', `/v1/parties/${party.id}/ics`);
    expect(ics.headers['content-type']).toContain('text/calendar');
    expect(ics.headers['content-disposition']).toContain('dune-night.ics');
    expect(ics.body).toContain('SUMMARY:Dune night');
    expect(ics.body).toContain('Bring snacks\\; popcorn\\, please');

    const outsider = await actAs(app, testDb.db, 'outsider');
    expect((await outsider.call('GET', `/v1/parties/${party.id}`)).statusCode).toBe(404);
    expect((await outsider.call('GET', `/v1/rooms/${slug}/parties`)).statusCode).toBe(403);

    expect((await host.call('DELETE', `/v1/parties/${party.id}`)).statusCode).toBe(204);
    expect(
      (await friend.call('PUT', `/v1/parties/${party.id}/rsvp`, { status: 'going' })).statusCode,
    ).toBe(409);
    expect(
      (await friend.call('GET', '/v1/parties')).json<{ parties: PartyView[] }>().parties,
    ).toHaveLength(0);
  });

  it('emails reminders once, to people going or maybe', async () => {
    const { host, friend, slug } = await room();
    const party = (
      await host.call('POST', '/v1/parties', {
        roomSlug: slug,
        name: 'Soon',
        startsAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      })
    ).json<PartyView>();
    await friend.call('PUT', `/v1/parties/${party.id}/rsvp`, { status: 'no' });
    const parties = app.get(PartiesService);
    const now = new Date();
    expect(await parties.sweep(now)).toBe(1);
    expect(mailer.sent[0]).toMatchObject({ to: 'host@x.test', subject: 'Starting soon: Soon' });
    expect(mailer.sent[0]?.html).toContain(`/r/${slug}`);
    // Same minute: lock held. Next minute: already reminded.
    expect(await parties.sweep(now)).toBe(0);
    expect(await parties.sweep(new Date(now.getTime() + 60_000))).toBe(0);
  });

  it('builds valid calendar text', () => {
    expect(escapeText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
    const long = fold(`DESCRIPTION:${'x'.repeat(200)}`);
    expect(long.split('\r\n ').every((l) => l.length <= 75)).toBe(true);
    expect(fold('SHORT')).toBe('SHORT');
    const cancelled = toIcs({
      uid: 'u',
      start: new Date('2026-12-24T18:00:00Z'),
      durationMin: 90,
      summary: 'S',
      description: '',
      url: 'https://x.test',
      cancelled: true,
      stamp: new Date('2026-12-01T00:00:00Z'),
    });
    expect(cancelled).toContain('DTSTART:20261224T180000Z');
    expect(cancelled).toContain('DTEND:20261224T193000Z');
    expect(cancelled).toContain('STATUS:CANCELLED');
  });
});
