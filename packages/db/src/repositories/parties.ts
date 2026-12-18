import type { Db } from '../client.js';
import type { PartyRsvp, Room, Title, User, WatchParty } from '../generated/client.js';

export type RsvpStatus = 'going' | 'maybe' | 'no';

export type PartyRecord = WatchParty & {
  room: Pick<Room, 'id' | 'slug' | 'name'>;
  host: Pick<User, 'id' | 'displayName' | 'avatarUrl'>;
  title: Pick<Title, 'externalId' | 'name' | 'posterPath' | 'backdropPath' | 'year'> | null;
  rsvps: (PartyRsvp & { user: Pick<User, 'id' | 'displayName' | 'avatarUrl'> })[];
};

export interface NewParty {
  roomId: string;
  hostId: string;
  name: string;
  startsAt: Date;
  durationMin?: number;
  note?: string;
  titleId?: string | null;
}

export type ReminderKind = 'day' | 'soon';

/** Someone to remind: by email when they have one, and by push on their browsers. */
export interface Recipient {
  userId: string;
  email: string | null;
  displayName: string;
}

/** Reminder windows: a day before, and 15 minutes before (docs/07 §7). */
export const REMINDER_LEAD_MS: Record<ReminderKind, number> = {
  day: 24 * 60 * 60 * 1000,
  soon: 15 * 60 * 1000,
};

const person = { select: { id: true, displayName: true, avatarUrl: true } } as const;
const include = {
  room: { select: { id: true, slug: true, name: true } },
  host: person,
  title: {
    select: { externalId: true, name: true, posterPath: true, backdropPath: true, year: true },
  },
  rsvps: { include: { user: person }, orderBy: { updatedAt: 'asc' } },
} as const;

/** Scheduled watch parties, RSVPs and their reminders. */
export class PartiesRepository {
  constructor(private readonly db: Db) {}

  async create(input: NewParty): Promise<PartyRecord> {
    return this.db.$transaction(async (tx) => {
      const party = await tx.watchParty.create({
        data: {
          roomId: input.roomId,
          hostId: input.hostId,
          name: input.name,
          startsAt: input.startsAt,
          durationMin: input.durationMin ?? 120,
          note: input.note ?? '',
          titleId: input.titleId ?? null,
        },
      });
      // The host is going to their own party.
      await tx.partyRsvp.create({
        data: { partyId: party.id, userId: input.hostId, status: 'going' },
      });
      return tx.watchParty.findUniqueOrThrow({ where: { id: party.id }, include });
    });
  }

  find(id: string): Promise<PartyRecord | null> {
    return this.db.watchParty.findUnique({ where: { id }, include });
  }

  update(
    id: string,
    patch: { name?: string; note?: string; startsAt?: Date; durationMin?: number },
  ): Promise<PartyRecord> {
    // Moving the start time re-arms the reminders.
    const rearm = patch.startsAt === undefined ? {} : { remindedDayAt: null, remindedSoonAt: null };
    return this.db.watchParty.update({ where: { id }, data: { ...patch, ...rearm }, include });
  }

  cancel(id: string, now = new Date()): Promise<PartyRecord> {
    return this.db.watchParty.update({ where: { id }, data: { cancelledAt: now }, include });
  }

  /**
   * Parties in rooms this user belongs to (not banned) that have not ended
   * before `from` and start before `to`, soonest first.
   */
  upcomingFor(userId: string, from: Date, to: Date, limit = 50): Promise<PartyRecord[]> {
    return this.db.watchParty
      .findMany({
        where: {
          cancelledAt: null,
          startsAt: { gte: new Date(from.getTime() - 12 * 60 * 60 * 1000), lt: to },
          room: { archivedAt: null, members: { some: { userId, banned: false } } },
        },
        orderBy: { startsAt: 'asc' },
        take: limit,
        include,
      })
      .then((rows) =>
        rows.filter((p) => p.startsAt.getTime() + p.durationMin * 60_000 >= from.getTime()),
      );
  }

  forRoom(roomId: string, from: Date, limit = 20): Promise<PartyRecord[]> {
    return this.db.watchParty.findMany({
      where: { roomId, cancelledAt: null, startsAt: { gte: from } },
      orderBy: { startsAt: 'asc' },
      take: limit,
      include,
    });
  }

  async rsvp(partyId: string, userId: string, status: RsvpStatus): Promise<void> {
    await this.db.partyRsvp.upsert({
      where: { partyId_userId: { partyId, userId } },
      create: { partyId, userId, status },
      update: { status },
    });
  }

  /**
   * Parties whose `kind` reminder is due (start within the lead time, not yet
   * sent, not started), with the people going or maybe going.
   */
  async dueReminders(
    kind: ReminderKind,
    now = new Date(),
  ): Promise<(PartyRecord & { recipients: Recipient[] })[]> {
    const field = kind === 'day' ? 'remindedDayAt' : 'remindedSoonAt';
    const rows = await this.db.watchParty.findMany({
      where: {
        cancelledAt: null,
        [field]: null,
        startsAt: { gt: now, lte: new Date(now.getTime() + REMINDER_LEAD_MS[kind]) },
        // A day-before reminder is pointless for a party made an hour ago.
        ...(kind === 'day' ? { createdAt: { lt: new Date(now.getTime() - 60 * 60 * 1000) } } : {}),
      },
      take: 100,
      include,
    });
    const ids = rows.flatMap((p) => p.rsvps.filter((r) => r.status !== 'no').map((r) => r.userId));
    const users = await this.db.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, email: true, displayName: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    return rows.map((p) => ({
      ...p,
      recipients: p.rsvps.flatMap((r) => {
        const u = byId.get(r.userId);
        return r.status === 'no' || u === undefined
          ? []
          : [{ userId: u.id, email: u.email, displayName: u.displayName }];
      }),
    }));
  }

  /** Marks a reminder sent; false when another worker got there first. */
  async markReminded(id: string, kind: ReminderKind, now = new Date()): Promise<boolean> {
    const field = kind === 'day' ? 'remindedDayAt' : 'remindedSoonAt';
    const { count } = await this.db.watchParty.updateMany({
      where: { id, [field]: null },
      data: { [field]: now },
    });
    return count === 1;
  }
}
