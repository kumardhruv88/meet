import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Room, User } from '../generated/client.js';
import { createTestDb, type TestDb } from '../testing.js';
import { PartiesRepository } from './parties.js';

let t: TestDb;
let parties: PartiesRepository;
let asha: User;
let ravi: User;
let room: Room;
const HOUR = 60 * 60 * 1000;

beforeAll(async () => {
  t = await createTestDb();
  parties = new PartiesRepository(t.db);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  asha = await t.db.user.create({
    data: { username: 'asha', displayName: 'Asha', email: 'a@x.test' },
  });
  ravi = await t.db.user.create({
    data: { username: 'ravi', displayName: 'Ravi', email: 'r@x.test' },
  });
  room = await t.db.room.create({
    data: { slug: 'abc-defg-hij', name: 'Friday', ownerId: asha.id },
  });
  await t.db.roomMember.create({ data: { roomId: room.id, userId: asha.id, role: 'host' } });
});

describe('PartiesRepository', () => {
  it('schedules, lists for members, RSVPs, moves and cancels', async () => {
    const now = new Date();
    const party = await parties.create({
      roomId: room.id,
      hostId: asha.id,
      name: 'Dune night',
      startsAt: new Date(now.getTime() + 30 * HOUR),
    });
    expect(party.rsvps).toMatchObject([{ userId: asha.id, status: 'going' }]);
    const week = new Date(now.getTime() + 7 * 24 * HOUR);
    expect(await parties.upcomingFor(ravi.id, now, week)).toHaveLength(0);
    await t.db.roomMember.create({ data: { roomId: room.id, userId: ravi.id, role: 'member' } });
    expect(await parties.upcomingFor(ravi.id, now, week)).toHaveLength(1);
    expect(await parties.forRoom(room.id, now)).toHaveLength(1);
    await parties.rsvp(party.id, ravi.id, 'maybe');
    await parties.rsvp(party.id, ravi.id, 'no');
    expect((await parties.find(party.id))?.rsvps.find((r) => r.userId === ravi.id)?.status).toBe(
      'no',
    );

    await t.db.watchParty.update({ where: { id: party.id }, data: { remindedDayAt: now } });
    const moved = await parties.update(party.id, { startsAt: new Date(now.getTime() + 40 * HOUR) });
    expect(moved.remindedDayAt).toBeNull();
    const renamed = await parties.update(party.id, { name: 'Dune 2' });
    expect(renamed.name).toBe('Dune 2');
    await parties.cancel(party.id);
    expect(await parties.upcomingFor(asha.id, now, week)).toHaveLength(0);
  });

  it('finds due reminders once, for people going or maybe', async () => {
    const now = new Date();
    const party = await parties.create({
      roomId: room.id,
      hostId: asha.id,
      name: 'Soon',
      startsAt: new Date(now.getTime() + 10 * 60 * 1000),
    });
    await t.db.roomMember.create({ data: { roomId: room.id, userId: ravi.id, role: 'member' } });
    await parties.rsvp(party.id, ravi.id, 'no');
    // Made just now: no day-before reminder, but the 15-minute one is due.
    expect(await parties.dueReminders('day', now)).toHaveLength(0);
    const due = await parties.dueReminders('soon', now);
    expect(due[0]?.recipients).toEqual([
      { userId: asha.id, email: 'a@x.test', displayName: 'Asha' },
    ]);
    expect(await parties.markReminded(party.id, 'soon', now)).toBe(true);
    expect(await parties.markReminded(party.id, 'soon', now)).toBe(false);
    expect(await parties.dueReminders('soon', now)).toHaveLength(0);

    await t.db.watchParty.update({
      where: { id: party.id },
      data: { createdAt: new Date(now.getTime() - 2 * HOUR) },
    });
    expect(await parties.dueReminders('day', now)).toHaveLength(1);
  });
});
