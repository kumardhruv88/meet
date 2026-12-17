import { describe, expect, it } from 'vitest';
import {
  defaultStart,
  googleCalendarUrl,
  partyIcs,
  relativeStart,
  toLocalInput,
  type Party,
} from './parties';

const party: Party = {
  id: 'p1',
  name: 'Dune night',
  note: 'Snacks, please; thanks',
  startsAt: Date.UTC(2026, 11, 24, 18, 0),
  durationMin: 90,
  cancelled: false,
  room: { slug: 'abc-defg-hij', name: 'Friday' },
  host: { id: 'h', displayName: 'Host', avatarUrl: null },
  title: { key: 'movie-1', name: 'Dune', posterPath: null, backdropPath: null, year: 2021 },
  rsvps: [],
  counts: { going: 1, maybe: 0, no: 0 },
  myRsvp: 'going',
  canEdit: true,
};

describe('party helpers', () => {
  it('builds calendar links and files', () => {
    const url = new URL(googleCalendarUrl(party, 'https://app.test/r/abc-defg-hij'));
    expect(url.searchParams.get('dates')).toBe('20261224T180000Z/20261224T193000Z');
    expect(url.searchParams.get('text')).toBe('Dune night · Dune');
    const ics = partyIcs({ ...party, title: null }, 'https://app.test/r/x', Date.UTC(2026, 0, 1));
    expect(ics).toContain('SUMMARY:Dune night');
    expect(ics).toContain('DTEND:20261224T193000Z');
    expect(ics).toContain(
      'Snacks' + String.fromCharCode(92) + ', please' + String.fromCharCode(92) + '; thanks',
    );
  });

  it('describes when a party starts', () => {
    const now = party.startsAt;
    expect(relativeStart(party, now - 10 * 60_000)).toEqual({ kind: 'minutes', count: 10 });
    expect(relativeStart(party, now - 5 * 3_600_000)).toEqual({ kind: 'hours', count: 5 });
    expect(relativeStart(party, now - 3 * 86_400_000)).toEqual({ kind: 'days', count: 3 });
    expect(relativeStart(party, now + 60_000)).toEqual({ kind: 'live' });
    expect(relativeStart(party, now + 2 * 3_600_000)).toEqual({ kind: 'ended' });
  });

  it('picks and formats start times', () => {
    const start = defaultStart(Date.UTC(2026, 0, 1, 10, 10));
    expect(new Date(start).getUTCMinutes() % 30).toBe(0);
    expect(start - Date.UTC(2026, 0, 1, 10, 10)).toBeGreaterThanOrEqual(3_600_000);
    expect(toLocalInput(start)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });
});
