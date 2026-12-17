/**
 * Watch party types (mirroring `/v1/parties`) and calendar helpers.
 */

export type RsvpStatus = 'going' | 'maybe' | 'no';

export interface Party {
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

const utc = (ms: number) =>
  new Date(ms)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

/** "Add to Google Calendar" link. */
export function googleCalendarUrl(party: Party, joinUrl: string): string {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: party.title === null ? party.name : `${party.name} · ${party.title.name}`,
    dates: `${utc(party.startsAt)}/${utc(party.startsAt + party.durationMin * 60_000)}`,
    details: [party.note, `Join: ${joinUrl}`].filter((s) => s !== '').join('\n\n'),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

const BS = String.fromCharCode(92);
const escapeText = (text: string) =>
  text
    .split(BS)
    .join(BS + BS)
    .replace(/;/g, `${BS};`)
    .replace(/,/g, `${BS},`)
    .replace(/\r?\n/g, `${BS}n`);

/** An .ics file for Apple Calendar and Outlook (same shape as the API's). */
export function partyIcs(party: Party, joinUrl: string, now = Date.now()): string {
  const summary = party.title === null ? party.name : `${party.name} · ${party.title.name}`;
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//WatchAlong//Watch parties//EN',
    'BEGIN:VEVENT',
    `UID:${party.id}@watchalong`,
    `DTSTAMP:${utc(now)}`,
    `DTSTART:${utc(party.startsAt)}`,
    `DTEND:${utc(party.startsAt + party.durationMin * 60_000)}`,
    `SUMMARY:${escapeText(summary)}`,
    `DESCRIPTION:${escapeText([party.note, `Join: ${joinUrl}`].filter((s) => s !== '').join('\n\n'))}`,
    `URL:${joinUrl}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER:-PT15M',
    `DESCRIPTION:${escapeText(summary)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

/** "in 3 h", "in 2 days", "live now", "ended". */
export function relativeStart(party: Pick<Party, 'startsAt' | 'durationMin'>, now: number) {
  const diff = party.startsAt - now;
  if (diff <= 0)
    return now < party.startsAt + party.durationMin * 60_000
      ? ({ kind: 'live' } as const)
      : ({ kind: 'ended' } as const);
  const minutes = Math.round(diff / 60_000);
  if (minutes < 60) return { kind: 'minutes', count: Math.max(1, minutes) } as const;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return { kind: 'hours', count: hours } as const;
  return { kind: 'days', count: Math.round(hours / 24) } as const;
}

/** `datetime-local` value for a timestamp in the viewer's zone. */
export function toLocalInput(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Next round half hour at least an hour away: a sensible default start. */
export function defaultStart(now: number): number {
  const step = 30 * 60_000;
  return Math.ceil((now + 60 * 60_000) / step) * step;
}
