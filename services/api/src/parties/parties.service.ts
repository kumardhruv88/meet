import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Env } from '@watchalong/config';
import {
  PartiesRepository,
  type Db,
  type PartyRecord,
  type ReminderKind,
  type RsvpStatus,
} from '@watchalong/db';
import { CatalogService } from '../catalog/catalog.service.js';
import { keyOfExternal } from '../catalog/tmdb.js';
import { fail } from '../common/http.js';
import type { KeyValueStore } from '../kv.js';
import type { Mailer } from '../mailer.js';
import { PushService } from '../push/push.service.js';
import { can } from '../rooms/permissions.js';
import { DB, ENV, KV, MAILER } from '../tokens.js';
import { toIcs } from './ics.js';

const SWEEP_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Parties can be planned up to a year ahead. */
const MAX_AHEAD_MS = 365 * DAY_MS;

export interface PartyView {
  id: string;
  name: string;
  note: string;
  startsAt: number;
  durationMin: number;
  cancelled: boolean;
  room: { slug: string; name: string };
  host: { id: string; displayName: string; avatarUrl: string | null };
  title: {
    key: string;
    name: string;
    posterPath: string | null;
    backdropPath: string | null;
    year: number | null;
  } | null;
  rsvps: { userId: string; displayName: string; avatarUrl: string | null; status: RsvpStatus }[];
  counts: Record<RsvpStatus, number>;
  myRsvp: RsvpStatus | null;
  canEdit: boolean;
}

export interface NewPartyInput {
  roomSlug: string;
  name: string;
  startsAt: Date;
  durationMin?: number | undefined;
  note?: string | undefined;
  titleKey?: string | undefined;
}

export function partyView(p: PartyRecord, userId: string, myRole: string | null = null): PartyView {
  const counts: Record<RsvpStatus, number> = { going: 0, maybe: 0, no: 0 };
  for (const r of p.rsvps) counts[r.status as RsvpStatus] += 1;
  return {
    id: p.id,
    name: p.name,
    note: p.note,
    startsAt: p.startsAt.getTime(),
    durationMin: p.durationMin,
    cancelled: p.cancelledAt !== null,
    room: { slug: p.room.slug, name: p.room.name },
    host: p.host,
    title:
      p.title === null
        ? null
        : {
            key: keyOfExternal(p.title.externalId),
            name: p.title.name,
            posterPath: p.title.posterPath,
            backdropPath: p.title.backdropPath,
            year: p.title.year,
          },
    rsvps: p.rsvps.map((r) => ({
      userId: r.userId,
      displayName: r.user.displayName,
      avatarUrl: r.user.avatarUrl,
      status: r.status as RsvpStatus,
    })),
    counts,
    myRsvp: (p.rsvps.find((r) => r.userId === userId)?.status as RsvpStatus | undefined) ?? null,
    canEdit: p.hostId === userId || myRole === 'host' || myRole === 'cohost',
  };
}

/**
 * Watch parties (docs/07 Schedule): scheduling, RSVPs, calendar files, and
 * email reminders a day and 15 minutes before. The reminder sweep runs every
 * minute on whichever instance takes the KV lock first; a per-party
 * compare-and-set makes each reminder go out once.
 */
@Injectable()
export class PartiesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PartiesService.name);
  private readonly parties: PartiesRepository;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV) private readonly kv: KeyValueStore,
    @Inject(ENV) private readonly env: Env,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(PushService) private readonly push: PushService,
  ) {
    this.parties = new PartiesRepository(db);
  }

  onModuleInit(): void {
    if (this.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.sweep(), SWEEP_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async create(userId: string, input: NewPartyInput, now = new Date()): Promise<PartyView> {
    const { room, role } = await this.membership(input.roomSlug, userId);
    if (!can(role, 'party.schedule')) fail('FORBIDDEN', 'Guests can’t schedule parties.');
    this.checkTime(input.startsAt, now);
    const upcoming = await this.parties.forRoom(room.id, now, 50);
    if (upcoming.length >= 20) fail('CONFLICT', 'This room already has 20 upcoming parties.');
    const titleId = input.titleKey === undefined ? null : await this.catalog.ensure(input.titleKey);
    const party = await this.parties.create({
      roomId: room.id,
      hostId: userId,
      name: input.name,
      startsAt: input.startsAt,
      ...(input.durationMin === undefined ? {} : { durationMin: input.durationMin }),
      ...(input.note === undefined ? {} : { note: input.note }),
      titleId,
    });
    return partyView(party, userId, role);
  }

  async mine(userId: string, from: Date, to: Date): Promise<PartyView[]> {
    const rows = await this.parties.upcomingFor(userId, from, to);
    return rows.map((p) => partyView(p, userId));
  }

  async forRoom(slug: string, userId: string, now = new Date()): Promise<PartyView[]> {
    const { room, role } = await this.membership(slug, userId);
    const rows = await this.parties.forRoom(room.id, new Date(now.getTime() - 3 * 60 * 60 * 1000));
    return rows
      .filter((p) => p.startsAt.getTime() + p.durationMin * 60_000 >= now.getTime())
      .map((p) => partyView(p, userId, role));
  }

  async get(userId: string, id: string): Promise<PartyView> {
    const { party, role } = await this.access(userId, id);
    return partyView(party, userId, role);
  }

  async update(
    userId: string,
    id: string,
    patch: {
      name?: string | undefined;
      note?: string | undefined;
      startsAt?: Date | undefined;
      durationMin?: number | undefined;
    },
    now = new Date(),
  ): Promise<PartyView> {
    const { party, role } = await this.editable(userId, id);
    if (patch.startsAt !== undefined) this.checkTime(patch.startsAt, now);
    const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    const updated = await this.parties.update(party.id, clean);
    return partyView(updated, userId, role);
  }

  async cancel(userId: string, id: string): Promise<void> {
    const { party } = await this.editable(userId, id);
    await this.parties.cancel(party.id);
  }

  async rsvp(userId: string, id: string, status: RsvpStatus): Promise<PartyView> {
    const { party, role } = await this.access(userId, id);
    if (party.cancelledAt !== null) fail('CONFLICT', 'This party was cancelled.');
    await this.parties.rsvp(party.id, userId, status);
    const fresh = await this.parties.find(party.id);
    if (fresh === null) fail('NOT_FOUND', 'Party not found.');
    return partyView(fresh, userId, role);
  }

  async ics(userId: string, id: string): Promise<{ filename: string; body: string }> {
    const { party } = await this.access(userId, id);
    const url = `${this.env.APP_URL}/r/${party.room.slug}`;
    const body = toIcs({
      uid: `${party.id}@watchalong`,
      start: party.startsAt,
      durationMin: party.durationMin,
      summary: party.title === null ? party.name : `${party.name} · ${party.title.name}`,
      description: [party.note, `Join: ${url}`].filter((s) => s !== '').join('\n\n'),
      url,
      cancelled: party.cancelledAt !== null,
    });
    const slug =
      party.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'party';
    return { filename: `${slug}.ics`, body };
  }

  /** One reminder pass; returns how many emails and pushes went out. */
  async sweep(now = new Date()): Promise<number> {
    const lock = await this.kv.increment(
      `parties:sweep:${String(Math.floor(now.getTime() / SWEEP_MS))}`,
      120,
    );
    if (lock !== 1) return 0;
    let sent = 0;
    for (const kind of ['soon', 'day'] as ReminderKind[]) {
      const due = await this.parties.dueReminders(kind, now);
      for (const party of due) {
        if (!(await this.parties.markReminded(party.id, kind, now))) continue;
        const what = party.title === null ? party.name : `${party.name} · ${party.title.name}`;
        sent += await this.push.notify(
          party.recipients.map((r) => r.userId),
          {
            title: kind === 'soon' ? `Starting in 15 minutes: ${what}` : `Tomorrow: ${what}`,
            body: `${party.room.name} · ${party.startsAt.toUTCString().slice(17, 22)} UTC`,
            url: `/r/${party.room.slug}`,
            tag: `party-${party.id}`,
          },
        );
        for (const to of party.recipients) {
          if (to.email === null) continue;
          try {
            await this.mailer.send(this.reminderMail(party, kind, to));
            sent += 1;
          } catch (error) {
            this.logger.warn({ err: error, partyId: party.id }, 'Party reminder failed');
          }
        }
      }
    }
    return sent;
  }

  // ---- internals ------------------------------------------------------------

  private reminderMail(
    party: PartyRecord,
    kind: ReminderKind,
    to: { email: string | null; displayName: string },
  ) {
    const url = `${this.env.APP_URL}/r/${party.room.slug}`;
    const what = party.title === null ? party.name : `${party.name} (${party.title.name})`;
    const when = kind === 'soon' ? 'in 15 minutes' : 'tomorrow';
    const time = party.startsAt.toUTCString().replace(' GMT', ' UTC');
    const subject = `${kind === 'soon' ? 'Starting soon' : 'Tomorrow'}: ${what}`;
    const text = `Hi ${to.displayName},\n\n${what} starts ${when} (${time}) in ${party.room.name}.\n\nJoin here: ${url}\n\n— WatchAlong`;
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const html = `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px;background:#120709;color:#f5ecec;border-radius:16px">
<p style="color:#ff6b6b;font-size:12px;letter-spacing:.12em;text-transform:uppercase;margin:0">Watch party · ${esc(when)}</p>
<h1 style="font-size:22px;margin:8px 0 4px">${esc(what)}</h1>
<p style="color:#c9b8ba;margin:0 0 20px">${esc(time)} · ${esc(party.room.name)}</p>
<a href="${esc(url)}" style="display:inline-block;background:#e0283f;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600">Join the room</a>
</div>`;
    return { to: to.email ?? '', subject, text, html };
  }

  private checkTime(startsAt: Date, now: Date): void {
    if (startsAt.getTime() < now.getTime() - 5 * 60_000)
      fail('VALIDATION_FAILED', 'Pick a time in the future.');
    if (startsAt.getTime() > now.getTime() + MAX_AHEAD_MS)
      fail('VALIDATION_FAILED', 'Parties can be planned up to a year ahead.');
  }

  private async membership(slug: string, userId: string) {
    const room = await this.db.room.findUnique({ where: { slug } });
    if (room?.archivedAt !== null) fail('NOT_FOUND', 'Room not found.');
    const member = await this.db.roomMember.findUnique({
      where: { roomId_userId: { roomId: room.id, userId } },
    });
    if (member === null || member.banned) fail('FORBIDDEN', 'You are not in this room.');
    return { room, role: member.role };
  }

  private async access(userId: string, id: string) {
    const party = await this.parties.find(id);
    if (party === null) fail('NOT_FOUND', 'Party not found.');
    const member = await this.db.roomMember.findUnique({
      where: { roomId_userId: { roomId: party.roomId, userId } },
    });
    if (member === null || member.banned) fail('NOT_FOUND', 'Party not found.');
    return { party, role: member.role };
  }

  private async editable(userId: string, id: string) {
    const found = await this.access(userId, id);
    if (found.party.hostId !== userId && !can(found.role, 'room.update'))
      fail('FORBIDDEN', 'Only the organizer or room hosts can change this party.');
    return found;
  }
}
