'use client';

import { CalendarClock, CalendarPlus, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import type { Party } from '../../lib/parties';
import { useResource } from '../../lib/use-resource';
import { PartyCard } from './party-card';
import { PushToggle } from './push-toggle';
import { ScheduleDialog } from './schedule-dialog';

/** `/parties`: everything coming up in the user's rooms, grouped by when. */
export function PartiesView() {
  const t = useTranslations('parties');
  const parties = useResource<{ parties: Party[] }>('/v1/parties');
  const [scheduling, setScheduling] = useState(false);
  const now = useNow();
  const list = parties.data?.parties ?? [];
  const endOfToday = new Date(now).setHours(23, 59, 59, 999);
  const groups: [string, Party[]][] = [
    [t('today'), list.filter((p) => p.startsAt <= endOfToday)],
    [
      t('thisWeek'),
      list.filter((p) => p.startsAt > endOfToday && p.startsAt <= endOfToday + 6 * 86_400_000),
    ],
    [t('later'), list.filter((p) => p.startsAt > endOfToday + 6 * 86_400_000)],
  ];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-accent">
            {t('eyebrow')}
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">{t('title')}</h1>
          <p className="mt-2 max-w-lg text-fg-2">{t('lead')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PushToggle />
          <button
            type="button"
            onClick={() => {
              setScheduling(true);
            }}
            className="flex h-11 items-center gap-2 rounded-[12px] bg-accent-solid px-5 text-sm font-semibold text-white shadow-[0_12px_32px_rgb(224_40_63/0.35)] hover:bg-accent-solid-hover"
          >
            <CalendarPlus aria-hidden className="size-4" />
            {t('schedule')}
          </button>
        </div>
      </div>

      {parties.status === 'loading' ? (
        <div className="grid place-items-center py-24">
          <Loader2 aria-label={t('loading')} className="size-6 animate-spin text-fg-3" />
        </div>
      ) : parties.status === 'error' ? (
        <p role="alert" className="py-16 text-center text-fg-2">
          {t('failed')}
        </p>
      ) : list.length === 0 ? (
        <div className="mx-auto max-w-sm py-24 text-center">
          <div className="mx-auto grid size-14 place-items-center rounded-full bg-white/[0.06] ring-1 ring-white/10">
            <CalendarClock aria-hidden className="size-6 text-fg-3" />
          </div>
          <p className="mt-4 font-medium">{t('empty')}</p>
          <p className="mt-1 text-sm text-fg-3">{t('emptyHint')}</p>
        </div>
      ) : (
        groups.map(([label, items]) =>
          items.length === 0 ? null : (
            <section key={label} className="mt-10" aria-label={label}>
              <h2 className="mb-4 text-[13px] font-semibold uppercase tracking-[0.1em] text-fg-3">
                {label}
              </h2>
              <div className="grid gap-5 sm:grid-cols-2">
                {items.map((p) => (
                  <PartyCard key={p.id} party={p} now={now} onChanged={parties.reload} />
                ))}
              </div>
            </section>
          ),
        )
      )}

      {scheduling ? (
        <ScheduleDialog
          onClose={() => {
            setScheduling(false);
          }}
          onScheduled={parties.reload}
        />
      ) : null}
    </div>
  );
}

/** Current time, ticking every half minute (for "in 5 min" / "live now"). */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    return () => {
      clearInterval(id);
    };
  }, []);
  return now;
}
