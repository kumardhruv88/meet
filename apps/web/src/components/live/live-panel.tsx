'use client';

import { useLocalParticipant } from '@livekit/components-react';
import { streamingServiceIn } from '@watchalong/protocol';
import { Track, type LocalVideoTrack } from 'livekit-client';
import { Clapperboard, Gamepad2, Loader2, Plus, Radio, ShieldAlert, Trash2, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { ApiError } from '../../lib/api';
import { SHARE_PRESETS } from '../../lib/cinema';
import {
  healthOf,
  liveFor,
  platformOf,
  PLATFORMS,
  type Destination,
  type LiveStatus,
  type Platform,
  type StreamQuality,
} from '../../lib/live';
import { useSession } from '../../lib/session';
import { useResource } from '../../lib/use-resource';
import { useRoomState } from '../../realtime/provider';
import { StreamChat } from './stream-chat';
import { useSenderHealth } from './use-sender-health';
import { StudioSection } from '../studio/studio-section';
import { useStudio } from '../studio/use-studio';

const STATE_STYLE: Record<string, string> = {
  starting: 'bg-amber-400/15 text-amber-300',
  live: 'bg-emerald-400/15 text-emerald-300',
  failed: 'bg-red-500/15 text-red-300',
  stopped: 'bg-white/10 text-fg-3',
};
const HEALTH_STYLE = {
  good: 'text-emerald-300',
  fair: 'text-amber-300',
  poor: 'text-red-300',
} as const;
const input =
  'h-9 w-full rounded-[8px] border border-white/10 bg-black/30 px-3 text-[13px] outline-none placeholder:text-fg-3 focus:border-accent';

function AddDestination({ onAdded }: { onAdded: () => void }) {
  const t = useTranslations('live');
  const { request } = useSession();
  const [platform, setPlatform] = useState<Platform>('twitch');
  const [key, setKey] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const meta = platformOf(platform);

  return (
    <form
      className="space-y-2 rounded-[12px] bg-white/5 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        request('/v1/stream/destinations', {
          method: 'POST',
          body: { platform, key: key.trim(), ...(url.trim() === '' ? {} : { url: url.trim() }) },
        }).then(
          () => {
            setBusy(false);
            setKey('');
            setUrl('');
            onAdded();
          },
          (err: unknown) => {
            setBusy(false);
            setError(err instanceof ApiError ? err.message : t('failed'));
          },
        );
      }}
    >
      <div className="flex gap-1.5">
        {PLATFORMS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={platform === p.id}
            onClick={() => {
              setPlatform(p.id);
            }}
            className={`flex-1 rounded-[8px] px-1 py-1.5 text-[12px] font-medium ${platform === p.id ? 'bg-white/15 ring-1 ring-white/30' : 'bg-black/20 text-fg-2 hover:bg-white/10'}`}
          >
            <span
              className="mr-1 inline-block size-2 rounded-full"
              style={{ background: p.colour }}
            />
            {p.label}
          </button>
        ))}
      </div>
      {meta.needsUrl ? (
        <input
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
          }}
          placeholder="rtmps://…"
          aria-label={t('serverUrl')}
          required
          maxLength={512}
          className={input}
        />
      ) : null}
      <input
        type="password"
        autoComplete="off"
        value={key}
        onChange={(e) => {
          setKey(e.target.value);
        }}
        placeholder={t('streamKey')}
        aria-label={t('streamKey')}
        required
        maxLength={256}
        className={input}
      />
      <p className="text-[11px] text-fg-3">{t('keyPrivacy')}</p>
      {error === null ? null : (
        <p role="alert" className="text-[12px] text-accent">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || key.trim().length < 4}
        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/10 px-3 text-[12px] hover:bg-white/15 disabled:opacity-50"
      >
        <Plus aria-hidden className="size-3.5" />
        {t('addDestination')}
      </button>
    </form>
  );
}

/**
 * The Go Live studio (docs/17): share a game at 1080p60, watch its health,
 * and multistream to Twitch, YouTube, Kick or any RTMP server. The upload
 * happens once; the server fans out.
 */
export function LivePanel({ slug, onClose }: { slug: string; onClose: () => void }) {
  const t = useTranslations('live');
  const { request, state } = useSession();
  const me = state.status === 'signedIn' ? state.user.id : null;
  const { localParticipant, isScreenShareEnabled } = useLocalParticipant();
  const liveAt = useRoomState((s) => s.liveAt);
  const status = useResource<{ live: LiveStatus | null }>(`/v1/rooms/${slug}/live`, liveAt);
  const dests = useResource<{ destinations: Destination[] }>('/v1/stream/destinations');
  const [selected, setSelected] = useState<string[]>([]);
  const [quality, setQuality] = useState<StreamQuality>('1080p60');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const track = isScreenShareEnabled
    ? (localParticipant.getTrackPublication(Track.Source.ScreenShare)?.track as
        LocalVideoTrack | undefined)
    : undefined;
  const ts = useTranslations('studio');
  const studio = useStudio({
    starting: ts('card_starting'),
    brb: ts('card_brb'),
    name: state.status === 'signedIn' ? state.user.displayName : '',
  });
  // The studio publishes a canvas, so the content rule looks at what it captured.
  const label = studio.sourceLabel ?? track?.mediaStreamTrack.label ?? null;
  const blocked = streamingServiceIn(label);
  const health = useSenderHealth(track);
  const live = status.data?.live ?? null;
  const mine = me !== null && live?.userId === me;
  const someoneElse = live !== null && !mine;

  useEffect(() => {
    if (!mine) return;
    const id = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(id);
    };
  }, [mine]);

  // The browser's "Stop sharing" ends the stream too.
  useEffect(() => {
    if (mine && !isScreenShareEnabled) {
      void request(`/v1/rooms/${slug}/live`, { method: 'DELETE' }).catch(() => undefined);
    }
  }, [mine, isScreenShareEnabled, request, slug]);

  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    work().then(
      () => {
        setBusy(false);
        status.reload();
      },
      (err: unknown) => {
        setBusy(false);
        if (err instanceof DOMException && err.name === 'NotAllowedError') return;
        setError(err instanceof ApiError ? err.message : t('failed'));
      },
    );
  };

  const shareGame = () => {
    run(async () => {
      if (localParticipant.isScreenShareEnabled)
        await localParticipant.setScreenShareEnabled(false);
      await localParticipant.setScreenShareEnabled(
        true,
        SHARE_PRESETS.game.capture,
        SHARE_PRESETS.game.publish,
      );
    });
  };
  const goLive = () => {
    run(() =>
      request(`/v1/rooms/${slug}/live`, {
        method: 'POST',
        body: {
          destinations: blocked === null ? selected : [],
          quality,
          ...(label === null ? {} : { source: label.slice(0, 300) }),
        },
      }),
    );
  };
  const stop = () => {
    run(() => request(`/v1/rooms/${slug}/live`, { method: 'DELETE' }));
  };
  const level = health === null ? null : healthOf(health.fps, 60, health.limitation);

  return (
    <aside
      aria-label={t('title')}
      className="wa-tile flex h-full min-h-0 w-full flex-col bg-[#100a14]/95"
    >
      <div className="flex items-center justify-between px-4 pt-4">
        <h2 className="flex items-center gap-2 text-[17px] font-medium">
          <Radio aria-hidden className="size-4 text-accent" />
          {t('title')}
          {mine ? (
            <span className="rounded-[5px] bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
              {t('liveFor', { time: liveFor(live.startedAt, now) })}
            </span>
          ) : null}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="grid size-8 place-items-center rounded-[8px] text-fg-2 hover:bg-white/10 hover:text-fg-1"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>
      {error === null ? null : (
        <p role="alert" className="mx-4 mt-2 text-[12px] text-accent">
          {error}
        </p>
      )}

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4 pt-3">
        {someoneElse ? (
          <p className="rounded-[10px] bg-white/5 p-3 text-[13px] text-fg-2">{t('someoneLive')}</p>
        ) : null}

        <section className="space-y-2">
          <h3 className="text-[12px] font-medium uppercase tracking-wider text-fg-3">
            {t('source')}
          </h3>
          {track === undefined ? (
            <button
              type="button"
              disabled={busy || someoneElse}
              onClick={shareGame}
              className="flex w-full items-center gap-3 rounded-[12px] border border-white/10 bg-white/5 p-3 text-left hover:bg-white/10 disabled:opacity-50"
            >
              <span className="grid size-10 place-items-center rounded-[10px] bg-violet-500/20 text-violet-300">
                <Gamepad2 aria-hidden className="size-5" />
              </span>
              <span>
                <span className="block text-[14px] font-medium">{t('shareGame')}</span>
                <span className="block text-[12px] text-fg-3">{t('shareGameHint')}</span>
              </span>
            </button>
          ) : null}
          {track === undefined ? (
            <button
              type="button"
              disabled={busy || someoneElse}
              onClick={() => {
                run(() => studio.start());
              }}
              className="flex w-full items-center gap-3 rounded-[12px] border border-white/10 bg-white/5 p-3 text-left hover:bg-white/10 disabled:opacity-50"
            >
              <span className="grid size-10 place-items-center rounded-[10px] bg-red-500/20 text-red-300">
                <Clapperboard aria-hidden className="size-5" />
              </span>
              <span>
                <span className="block text-[14px] font-medium">{ts('open')}</span>
                <span className="block text-[12px] text-fg-3">{ts('openHint')}</span>
              </span>
            </button>
          ) : (
            <div className="rounded-[12px] bg-white/5 p-3 text-[12px]">
              <p className="truncate text-fg-2" title={label ?? ''}>
                {label === null || label === '' ? t('sharing') : label}
              </p>
              {health === null ? (
                <p className="mt-1 text-fg-3">{t('measuring')}</p>
              ) : (
                <dl className="mt-2 grid grid-cols-4 gap-2 text-center">
                  <div>
                    <dt className="text-[10px] text-fg-3">FPS</dt>
                    <dd
                      className={`text-[15px] font-semibold tabular-nums ${level === null ? '' : HEALTH_STYLE[level]}`}
                    >
                      {health.fps}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-fg-3">{t('bitrate')}</dt>
                    <dd className="text-[15px] font-semibold tabular-nums">
                      {(health.kbps / 1000).toFixed(1)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-fg-3">{t('resolution')}</dt>
                    <dd className="text-[15px] font-semibold tabular-nums">{health.height}p</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-fg-3">{t('limit')}</dt>
                    <dd className="text-[12px] font-medium">
                      {t(`limit_${health.limitation ?? 'none'}`)}
                    </dd>
                  </div>
                </dl>
              )}
            </div>
          )}
          {blocked === null ? null : (
            <p className="flex gap-2 rounded-[10px] bg-amber-500/10 p-2.5 text-[12px] text-amber-200">
              <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              {t('blocked', { service: blocked })}
            </p>
          )}
        </section>

        {studio.active ? <StudioSection studio={studio} /> : null}

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-[12px] font-medium uppercase tracking-wider text-fg-3">
              {t('destinations')}
            </h3>
            <button
              type="button"
              onClick={() => {
                setAdding((v) => !v);
              }}
              className="text-[12px] text-fg-2 hover:text-fg-1"
            >
              {adding ? t('cancel') : t('add')}
            </button>
          </div>
          {adding ? (
            <AddDestination
              onAdded={() => {
                setAdding(false);
                dests.reload();
              }}
            />
          ) : null}
          {dests.status === 'loading' ? (
            <Loader2 aria-label={t('loading')} className="mx-auto size-4 animate-spin text-fg-3" />
          ) : (dests.data?.destinations.length ?? 0) === 0 ? (
            <p className="text-[12px] text-fg-3">{t('noDestinations')}</p>
          ) : (
            <ul className="space-y-1.5">
              {dests.data?.destinations.map((d) => {
                const on = selected.includes(d.id);
                const out = live?.destinations.find((x) => x.id === d.id);
                return (
                  <li
                    key={d.id}
                    className="flex items-center gap-2 rounded-[10px] bg-white/5 px-3 py-2 text-[13px]"
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={blocked !== null || mine}
                      onChange={(e) => {
                        setSelected((s) =>
                          e.target.checked ? [...s, d.id].slice(0, 5) : s.filter((x) => x !== d.id),
                        );
                      }}
                      aria-label={d.name}
                    />
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ background: platformOf(d.platform).colour }}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {d.name}
                      <span className="ml-1.5 text-[11px] text-fg-3">{d.keyHint}</span>
                    </span>
                    {out === undefined ? null : (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] ${STATE_STYLE[out.state] ?? ''}`}
                        title={out.error}
                      >
                        {t(`state_${out.state}`)}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={busy || mine}
                      aria-label={t('remove', { name: d.name })}
                      onClick={() => {
                        run(async () => {
                          await request(`/v1/stream/destinations/${d.id}`, { method: 'DELETE' });
                          setSelected((s) => s.filter((x) => x !== d.id));
                          dests.reload();
                        });
                      }}
                      className="grid size-6 place-items-center rounded-[6px] text-fg-3 hover:bg-white/10 disabled:opacity-40"
                    >
                      <Trash2 aria-hidden className="size-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex items-center gap-2 text-[12px] text-fg-2">
            {t('quality')}
            {(['1080p60', '720p60'] as const).map((q) => (
              <button
                key={q}
                type="button"
                aria-pressed={quality === q}
                disabled={mine}
                onClick={() => {
                  setQuality(q);
                }}
                className={`rounded-full px-2.5 py-1 ${quality === q ? 'bg-white/15 text-fg-1' : 'bg-white/5 hover:bg-white/10'}`}
              >
                {q}
              </button>
            ))}
          </div>
        </section>

        {mine ? (
          <button
            type="button"
            disabled={busy}
            onClick={stop}
            className="h-11 w-full rounded-full bg-white/10 text-[14px] font-medium hover:bg-white/15 disabled:opacity-50"
          >
            {t('endStream')}
          </button>
        ) : (
          <button
            type="button"
            disabled={busy || track === undefined || someoneElse}
            onClick={goLive}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-red-600 text-[14px] font-semibold text-white shadow-[0_10px_30px_-10px_rgb(220_38_38/0.9)] hover:bg-red-500 disabled:opacity-50"
          >
            <Radio aria-hidden className="size-4" />
            {selected.length > 0 && blocked === null
              ? t('goLiveMulti', { count: selected.length })
              : t('goLive')}
          </button>
        )}
        <p className="text-[11px] text-fg-3">{t('rules')}</p>
        <StreamChat />
      </div>
    </aside>
  );
}
