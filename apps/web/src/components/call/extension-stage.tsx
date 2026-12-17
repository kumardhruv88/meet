'use client';

import type { TrackReferenceOrPlaceholder } from '@livekit/components-react';
import { syncSiteOf } from '@watchalong/protocol';
import { expectedPosition, type PlaybackState } from '@watchalong/sync-engine';
import { ExternalLink, Pause, Play, Puzzle, Timer, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { EXTENSION_URL, useExtension } from '../../lib/extension';
import { formatTime } from '../../lib/youtube';
import { RealtimeError } from '../../realtime/client';
import { useRealtime, useRoomState, useSyncState } from '../../realtime/provider';
import { CamBubbles } from './cinema-stage';

/**
 * The room is watching on a streaming site through the extension (docs/03
 * Mode A). Everyone plays it in their own tab and account; this card is the
 * remote: where we are, who is in sync, and a button to open it.
 */
export function ExtensionStage({
  playback,
  cameras,
}: {
  playback: PlaybackState;
  cameras: TrackReferenceOrPlaceholder[];
}) {
  const t = useTranslations('call');
  const { send } = useRealtime();
  const installed = useExtension() !== null;
  const clock = useSyncState((s) => s.clock);
  const badges = useSyncState((s) => s.badges);
  const people = useRoomState((s) => s.participants);
  const site = syncSiteOf(playback.mediaId);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
    }, 500);
    return () => {
      clearInterval(id);
    };
  }, []);

  const serverNow = now + (clock?.offset ?? 0);
  const position = expectedPosition(playback, serverNow);
  const countdown =
    playback.status === 'playing' && playback.at > serverNow
      ? Math.ceil((playback.at - serverNow) / 1000)
      : null;
  const total = Object.keys(people).length;
  const behind = Object.values(badges).filter((b) => b !== 'synced').length;
  const siteName = site?.name ?? t('ext_site');

  const command = (cmd: Parameters<typeof send<'sync.cmd'>>[1]) => {
    setError(null);
    send('sync.cmd', cmd).catch((e: unknown) => {
      setError(e instanceof RealtimeError ? e.message : t('watch_failed'));
    });
  };

  const status =
    playback.status === 'buffering_barrier'
      ? t('watch_waiting')
      : countdown !== null
        ? t('ext_startingIn', { seconds: countdown })
        : playback.status === 'playing'
          ? t('ext_playing')
          : t('ext_paused');

  return (
    <div className="relative grid size-full min-h-0 place-items-center overflow-hidden rounded-2xl bg-[radial-gradient(120%_90%_at_20%_10%,#4a1520_0%,#1a0c0e_55%,#0b0506_100%)] p-6">
      <div className="pointer-events-none absolute -right-24 -top-24 size-80 rounded-full bg-[#ff4545]/10 blur-3xl" />
      <CamBubbles cameras={cameras} />

      <div className="wa-chat-in relative w-full max-w-md text-center">
        <p className="text-[12px] font-medium uppercase tracking-[0.2em] text-[#ff8080]">
          {t('ext_together')}
        </p>
        <h2 className="mt-2 text-[clamp(28px,5vw,44px)] font-semibold leading-tight text-white">
          {siteName}
        </h2>

        <div className="mx-auto mt-5 flex w-fit items-center gap-3 rounded-full bg-black/40 px-4 py-2 text-sm text-white backdrop-blur">
          <span
            className={`size-2 rounded-full ${playback.status === 'playing' && countdown === null ? 'wa-live-dot bg-[#3ddc97]' : 'bg-amber-400'}`}
          />
          <span>{status}</span>
          <span className="tabular-nums text-white/70">{formatTime(position)}</span>
        </div>
        {total > 1 ? (
          <p className="mt-2 text-[12px] text-fg-2">
            {behind === 0 ? t('ext_allSynced') : t('ext_someBehind', { count: behind })}
          </p>
        ) : null}

        {installed ? (
          playback.src === undefined ? null : (
            <a
              href={playback.src}
              target="_blank"
              rel="noopener noreferrer"
              className="mx-auto mt-6 flex h-12 w-fit items-center gap-2 rounded-[12px] bg-accent-solid px-6 text-sm font-medium text-white shadow-[0_12px_32px_rgb(224_40_63/0.35)] transition-colors hover:bg-accent-solid-hover"
            >
              <ExternalLink aria-hidden className="size-4" />
              {t('ext_open', { site: siteName })}
            </a>
          )
        ) : (
          <div className="mt-6 rounded-[14px] border border-white/10 bg-white/[0.04] p-4 text-left text-[13px] text-fg-2">
            <p className="flex items-center gap-2 font-medium text-fg-1">
              <Puzzle aria-hidden className="size-4 text-accent" />
              {t('ext_needed')}
            </p>
            <p className="mt-1">{t('ext_neededBody', { site: siteName })}</p>
            <a
              href={EXTENSION_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex items-center gap-2 rounded-[10px] bg-accent-solid px-4 py-2 font-medium text-white hover:bg-accent-solid-hover"
            >
              {t('ext_get')}
            </a>
          </div>
        )}
        <p className="mt-3 text-[12px] text-fg-3">{t('ext_ownAccount')}</p>

        <div className="mt-5 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              command(playback.status === 'playing' ? { op: 'pause' } : { op: 'play' });
            }}
            className="flex h-10 items-center gap-2 rounded-full bg-white/10 px-4 text-sm text-white hover:bg-white/15"
          >
            {playback.status === 'playing' ? (
              <Pause aria-hidden className="size-4" />
            ) : (
              <Play aria-hidden className="size-4" />
            )}
            {playback.status === 'playing' ? t('watch_pause') : t('watch_play')}
          </button>
          {playback.status === 'playing' ? null : (
            <button
              type="button"
              title={t('watch_countdown')}
              aria-label={t('watch_countdown')}
              onClick={() => {
                command({ op: 'play', delayMs: 3_000 });
              }}
              className="grid size-10 place-items-center rounded-full bg-white/10 text-white hover:bg-white/15"
            >
              <Timer aria-hidden className="size-4" />
            </button>
          )}
          <button
            type="button"
            title={t('watch_stop')}
            aria-label={t('watch_stop')}
            onClick={() => {
              command({ op: 'stop' });
            }}
            className="grid size-10 place-items-center rounded-full bg-white/10 text-white hover:bg-white/15"
          >
            <X aria-hidden className="size-4" />
          </button>
        </div>
        {error === null ? null : (
          <p role="alert" className="mt-3 text-[12px] text-accent">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
