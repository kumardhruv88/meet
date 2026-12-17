'use client';

import { CalendarPlus, Clock, Download, Film, Users, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Link } from '../../i18n/navigation';
import { ApiError } from '../../lib/api';
import { tmdbImage } from '../../lib/catalog';
import {
  googleCalendarUrl,
  partyIcs,
  relativeStart,
  type Party,
  type RsvpStatus,
} from '../../lib/parties';
import { useSession } from '../../lib/session';
import { Avatar } from '../home/panel';

const RSVPS: RsvpStatus[] = ['going', 'maybe', 'no'];

function joinUrl(slug: string): string {
  return typeof window === 'undefined' ? `/r/${slug}` : `${window.location.origin}/r/${slug}`;
}

/** One party: art, time, who's coming, RSVP, calendar and join. */
export function PartyCard({
  party,
  now,
  compact = false,
  onChanged,
}: {
  party: Party;
  now: number;
  compact?: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations('parties');
  const { request } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const rel = relativeStart(party, now);
  const art = tmdbImage(party.title?.backdropPath ?? null, 'w780');
  const start = new Date(party.startsAt);

  const act = (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    work().then(
      () => {
        setBusy(false);
        onChanged();
      },
      (e: unknown) => {
        setBusy(false);
        setError(e instanceof ApiError ? e.message : t('failed'));
      },
    );
  };

  const badge =
    rel.kind === 'live'
      ? t('liveNow')
      : rel.kind === 'ended'
        ? t('ended')
        : t(`in_${rel.kind}`, { count: rel.count });

  return (
    <article
      className={`group/party relative overflow-hidden rounded-[18px] border border-white/10 bg-white/[0.03] ${
        compact ? 'p-3' : ''
      }`}
    >
      {compact ? null : (
        <div className="relative h-36 overflow-hidden bg-[radial-gradient(120%_120%_at_0%_0%,#4a1520_0%,#1a0c0e_60%)]">
          {art === null ? (
            <Film aria-hidden className="absolute right-6 top-6 size-10 text-white/15" />
          ) : (
            <img
              src={art}
              alt=""
              loading="lazy"
              className="size-full object-cover opacity-80 transition duration-700 group-hover/party:scale-[1.03]"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0f0708] via-[#0f0708]/40 to-transparent" />
          <span
            className={`absolute left-4 top-4 rounded-full px-2.5 py-1 text-[11px] font-semibold backdrop-blur ${
              rel.kind === 'live' ? 'bg-accent-solid text-white' : 'bg-black/60 text-fg-1'
            }`}
          >
            {rel.kind === 'live' ? (
              <span className="wa-live-dot mr-1.5 inline-block size-1.5 rounded-full bg-white align-middle" />
            ) : null}
            {badge}
          </span>
        </div>
      )}

      <div className={compact ? '' : 'p-4 pt-0'}>
        <div className={compact ? 'flex items-start justify-between gap-3' : '-mt-6 relative'}>
          <div className="min-w-0">
            <h3
              className={`truncate font-semibold tracking-tight ${compact ? 'text-sm' : 'text-lg'}`}
            >
              {party.name}
            </h3>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-fg-2">
              <span className="flex items-center gap-1">
                <Clock aria-hidden className="size-3" />
                <time dateTime={start.toISOString()}>
                  {start.toLocaleString(undefined, {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </time>
              </span>
              <span className="text-fg-3">·</span>
              <span className="truncate">{party.room.name}</span>
              {party.title === null ? null : (
                <>
                  <span className="text-fg-3">·</span>
                  <Link href={`/titles/${party.title.key}`} className="truncate hover:underline">
                    {party.title.name}
                  </Link>
                </>
              )}
            </p>
          </div>
          {compact ? (
            <span className="shrink-0 rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] font-medium text-fg-2">
              {badge}
            </span>
          ) : null}
        </div>

        {compact || party.note === '' ? null : (
          <p className="mt-2 line-clamp-2 text-[13px] text-fg-2">{party.note}</p>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="flex -space-x-2">
              {party.rsvps
                .filter((r) => r.status === 'going')
                .slice(0, 5)
                .map((r) => (
                  <span
                    key={r.userId}
                    className="rounded-full ring-2 ring-[#120709]"
                    title={r.displayName}
                  >
                    <Avatar name={r.displayName} url={r.avatarUrl} />
                  </span>
                ))}
            </div>
            <span className="flex items-center gap-1 text-[12px] text-fg-3">
              <Users aria-hidden className="size-3" />
              {t('goingCount', { going: party.counts.going, maybe: party.counts.maybe })}
            </span>
          </div>

          <div
            role="group"
            aria-label={t('rsvp')}
            className="flex h-8 rounded-full border border-white/10 bg-black/30 p-0.5"
          >
            {RSVPS.map((s) => (
              <button
                key={s}
                type="button"
                disabled={busy || party.cancelled}
                aria-pressed={party.myRsvp === s}
                onClick={() => {
                  act(() =>
                    request(`/v1/parties/${party.id}/rsvp`, { method: 'PUT', body: { status: s } }),
                  );
                }}
                className={`rounded-full px-2.5 text-[12px] font-medium transition-colors disabled:opacity-50 ${
                  party.myRsvp === s
                    ? s === 'going'
                      ? 'bg-accent-solid text-white'
                      : 'bg-white/[0.16] text-fg-1'
                    : 'text-fg-3 hover:text-fg-1'
                }`}
              >
                {t(`rsvp_${s}`)}
              </button>
            ))}
          </div>
        </div>

        {compact ? null : (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Link
              href={`/r/${party.room.slug}`}
              className={`flex h-9 items-center rounded-[10px] px-4 text-[13px] font-semibold transition-colors ${
                rel.kind === 'live'
                  ? 'bg-accent-solid text-white hover:bg-accent-solid-hover'
                  : 'bg-white text-black hover:bg-white/90'
              }`}
            >
              {rel.kind === 'live' ? t('joinNow') : t('openRoom')}
            </Link>
            <div className="relative">
              <button
                type="button"
                aria-expanded={menu}
                onClick={() => {
                  setMenu((m) => !m);
                }}
                className="flex h-9 items-center gap-1.5 rounded-[10px] border border-white/12 px-3 text-[13px] text-fg-2 hover:bg-white/10 hover:text-fg-1"
              >
                <CalendarPlus aria-hidden className="size-3.5" />
                {t('addToCalendar')}
              </button>
              {menu ? (
                <div className="absolute bottom-11 left-0 z-20 w-52 rounded-[12px] border border-white/10 bg-surface-solid p-1 shadow-2xl">
                  <a
                    href={googleCalendarUrl(party, joinUrl(party.room.slug))}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      setMenu(false);
                    }}
                    className="block rounded-[8px] px-3 py-2 text-[13px] hover:bg-white/[0.08]"
                  >
                    Google Calendar
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob([partyIcs(party, joinUrl(party.room.slug))], {
                        type: 'text/calendar',
                      });
                      const a = document.createElement('a');
                      a.href = URL.createObjectURL(blob);
                      a.download = `${party.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'party'}.ics`;
                      a.click();
                      URL.revokeObjectURL(a.href);
                      setMenu(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-[8px] px-3 py-2 text-left text-[13px] hover:bg-white/[0.08]"
                  >
                    <Download aria-hidden className="size-3.5" />
                    {t('icsFile')}
                  </button>
                </div>
              ) : null}
            </div>
            {party.canEdit ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(t('confirmCancel', { name: party.name })))
                    act(() => request(`/v1/parties/${party.id}`, { method: 'DELETE' }));
                }}
                className="ml-auto flex h-9 items-center gap-1.5 rounded-[10px] px-3 text-[13px] text-fg-3 hover:bg-white/10 hover:text-accent"
              >
                <X aria-hidden className="size-3.5" />
                {t('cancelParty')}
              </button>
            ) : null}
          </div>
        )}
        {error === null ? null : (
          <p role="alert" className="mt-2 text-[12px] text-accent">
            {error}
          </p>
        )}
      </div>
    </article>
  );
}
