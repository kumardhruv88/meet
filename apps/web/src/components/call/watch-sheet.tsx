'use client';

import { parseSource } from '@watchalong/protocol';
import { Clapperboard, Link2, Loader2, MonitorUp, Play, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { ApiError } from '../../lib/api';
import { useSession } from '../../lib/session';
import { RealtimeError } from '../../realtime/client';
import { useRealtime } from '../../realtime/provider';

interface Resolved {
  mediaId: string;
  videoId: string;
  start: number;
  title: string | null;
  channel: string | null;
  thumbnail: string;
}

/**
 * "Watch together": paste a link, see what it is, start it for everyone with a
 * short countdown. Links to services that can't be embedded point to Cinema share.
 */
export function WatchSheet({
  onClose,
  onShareInstead,
}: {
  onClose: () => void;
  onShareInstead: () => void;
}) {
  const t = useTranslations('call');
  const { request } = useSession();
  const { send } = useRealtime();
  const [link, setLink] = useState('');
  const [resolved, setResolved] = useState<Resolved | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const parsed = parseSource(link);

  // Look the video up as soon as the link is recognizable.
  const lookup = parsed.kind === 'youtube' ? link.trim() : null;
  useEffect(() => {
    if (lookup === null) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      request<Resolved>(`/v1/sources/resolve?url=${encodeURIComponent(lookup)}`, {
        signal: controller.signal,
      }).then(
        (r) => {
          setResolved(r);
          setError(null);
        },
        (e: unknown) => {
          if (!controller.signal.aborted)
            setError(e instanceof ApiError ? e.message : t('watch_failed'));
        },
      );
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [lookup, request, t]);

  const current = resolved !== null && lookup !== null ? resolved : null;

  const start = async () => {
    if (current === null) return;
    setBusy(true);
    setError(null);
    try {
      await send('sync.cmd', { op: 'load', mediaId: current.mediaId });
      // Everyone starts together after a 3-second countdown.
      await send('sync.cmd', { op: 'play', position: current.start, delayMs: 3_000 });
      onClose();
    } catch (e) {
      setError(e instanceof RealtimeError ? e.message : t('watch_failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label={t('watch_title')}
      className="absolute bottom-16 left-1/2 z-30 w-[min(92vw,420px)] -translate-x-1/2 rounded-[16px] border border-white/10 bg-[#1a0c0e]/95 p-4 shadow-2xl backdrop-blur"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-medium">
          <Clapperboard aria-hidden className="size-4 text-accent" />
          {t('watch_title')}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="grid size-8 place-items-center rounded-[8px] text-fg-2 hover:bg-white/10"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void start();
        }}
      >
        <label className="flex items-center gap-2 rounded-[10px] border border-white/10 bg-white/[0.04] px-3 focus-within:border-accent">
          <Link2 aria-hidden className="size-4 shrink-0 text-fg-3" />
          <input
            autoFocus
            value={link}
            onChange={(e) => {
              setLink(e.target.value);
            }}
            placeholder={t('watch_placeholder')}
            aria-label={t('watch_placeholder')}
            className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-fg-3"
          />
        </label>

        {parsed.kind === 'youtube' && current === null && error === null ? (
          <p className="mt-3 flex items-center gap-2 text-[13px] text-fg-2">
            <Loader2 aria-hidden className="size-4 animate-spin" />
            {t('watch_looking')}
          </p>
        ) : null}

        {current !== null ? (
          <div className="mt-3 flex gap-3 rounded-[12px] bg-white/[0.04] p-2">
            <img
              src={current.thumbnail}
              alt=""
              className="aspect-video w-32 shrink-0 rounded-[8px] object-cover"
            />
            <div className="min-w-0 py-0.5">
              <p className="line-clamp-2 text-[13px] font-medium">
                {current.title ?? t('watch_untitled')}
              </p>
              {current.channel === null ? null : (
                <p className="mt-0.5 truncate text-[12px] text-fg-3">{current.channel}</p>
              )}
            </div>
          </div>
        ) : null}

        {parsed.kind === 'share' ? (
          <div className="mt-3 rounded-[12px] bg-white/[0.04] p-3 text-[13px] text-fg-2">
            <p>{t('watch_useShare', { site: parsed.site })}</p>
            <button
              type="button"
              onClick={onShareInstead}
              className="mt-2 flex items-center gap-2 rounded-[8px] bg-white/10 px-3 py-1.5 text-fg-1 hover:bg-white/15"
            >
              <MonitorUp aria-hidden className="size-4" />
              {t('share_movie')}
            </button>
          </div>
        ) : null}

        {error === null ? null : (
          <p role="alert" className="mt-3 text-[12px] text-accent">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={current === null || busy}
          className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-accent-solid text-sm font-medium text-white hover:bg-accent-solid-hover disabled:opacity-40"
        >
          {busy ? (
            <Loader2 aria-hidden className="size-4 animate-spin" />
          ) : (
            <Play aria-hidden className="size-4" />
          )}
          {t('watch_start')}
        </button>
        <p className="mt-2 text-center text-[11px] text-fg-3">{t('watch_hint')}</p>
      </form>
    </div>
  );
}
