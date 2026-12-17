'use client';

import { Check, Link2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Link } from '../../i18n/navigation';
import type { Resource } from '../../lib/use-resource';
import { RetryRow } from './panel';
import type { RoomSummary } from './types';

export function RoomsList({
  rooms,
  highlight,
}: {
  rooms: Resource<RoomSummary[]>;
  highlight: string | null;
}) {
  const t = useTranslations('home');
  const [copied, setCopied] = useState<string | null>(null);

  if (rooms.status === 'loading') {
    return (
      <ul aria-hidden className="grid gap-2">
        {[0, 1].map((i) => (
          <li
            key={i}
            className="h-14 animate-pulse rounded-[12px] bg-white/[0.04] motion-reduce:animate-none"
          />
        ))}
      </ul>
    );
  }
  if (rooms.status === 'error')
    return <RetryRow message={t('roomsError')} retry={t('retry')} onRetry={rooms.reload} />;
  if (rooms.data.length === 0)
    return <p className="text-sm leading-relaxed text-fg-2">{t('roomsEmpty')}</p>;

  function copy(slug: string) {
    void navigator.clipboard.writeText(`${window.location.origin}/r/${slug}`).then(() => {
      setCopied(slug);
      setTimeout(() => {
        setCopied((current) => (current === slug ? null : current));
      }, 2000);
    });
  }

  return (
    <>
      <ul className="grid gap-2">
        {rooms.data.map((room) => {
          const active = room.slug === highlight;
          return (
            <li
              key={room.id}
              className={`flex items-center gap-3 rounded-[12px] py-2 pl-4 pr-2 transition-colors ${
                active ? 'bg-accent-solid text-white' : 'bg-white/[0.035] hover:bg-white/[0.06]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{room.name}</p>
                <p
                  className={`text-[13px] tabular-nums ${active ? 'text-white/80' : 'text-fg-3'}`}
                  translate="no"
                >
                  {room.slug}
                </p>
              </div>
              {room.locked ? (
                <span className="rounded-full border border-current/30 px-2 py-0.5 text-[12px]">
                  {t('locked')}
                </span>
              ) : null}
              {room.myRole === null ? null : (
                <span
                  className={`hidden rounded-full px-2.5 py-0.5 text-[12px] font-medium sm:inline ${
                    active
                      ? 'bg-white/20'
                      : room.myRole === 'host'
                        ? 'bg-accent/15 text-accent'
                        : 'bg-white/[0.06] text-fg-2'
                  }`}
                >
                  {t(`role_${room.myRole}`)}
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  copy(room.slug);
                }}
                aria-label={t('copyLink', { name: room.name })}
                className={`grid size-9 place-items-center rounded-[8px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                  active ? 'hover:bg-white/15' : 'text-fg-2 hover:bg-white/10 hover:text-fg-1'
                }`}
              >
                {copied === room.slug ? (
                  <Check aria-hidden className="size-4" />
                ) : (
                  <Link2 aria-hidden className="size-4" />
                )}
              </button>
              <Link
                href={`/r/${room.slug}`}
                className={`inline-flex h-9 items-center rounded-[8px] px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                  active
                    ? 'bg-white text-accent-solid hover:bg-white/90'
                    : 'bg-white/[0.07] hover:bg-white/[0.12]'
                }`}
              >
                {t('open')}
              </Link>
            </li>
          );
        })}
      </ul>
      <p aria-live="polite" className="sr-only">
        {copied === null ? '' : t('copied')}
      </p>
    </>
  );
}
