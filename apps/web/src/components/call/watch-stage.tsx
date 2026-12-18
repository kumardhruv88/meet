'use client';

import type { TrackReferenceOrPlaceholder } from '@livekit/components-react';
import { youtubeIdOf } from '@watchalong/protocol';
import { decideCorrection, expectedPosition, type PlaybackState } from '@watchalong/sync-engine';
import { Maximize, Minimize, Pause, Play, Timer, Users, Volume2, VolumeX, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RealtimeError } from '../../realtime/client';
import { useRealtime, useRoomState, useSyncState } from '../../realtime/provider';
import { mountPlayer, type MediaPlayer, type PlayerSource } from '../../lib/players';
import { formatTime } from '../../lib/youtube';
import { CamBubbles } from './cinema-stage';
import { noteDrift } from '../../lib/qoe';

const REACTIONS = ['😂', '😮', '😍', '🔥', '👏', '😭'];
/** How often the player checks its drift and reports to the room. */
const TICK_MS = 500;
const REPORT_EVERY_MS = 1_000;
/** Time a seek takes to land, so the target is ahead of where we are now. */
const SEEK_LATENCY_SEC = 0.3;

/** What to play for a room state: a YouTube embed or a plain video URL. */
export function playerSourceOf(playback: PlaybackState): PlayerSource | null {
  const videoId = youtubeIdOf(playback.mediaId);
  if (videoId !== null) return { kind: 'youtube', videoId };
  // Direct links (`url:` ids); streaming-site titles also carry a src, for the extension.
  if (playback.src !== undefined && playback.mediaId.startsWith('url:')) {
    const hls = /\.m3u8$/i.test(playback.src.split(/[?#]/)[0] ?? '');
    return { kind: 'video', src: playback.src, hls };
  }
  return null;
}

/**
 * The room watching a video together: YouTube or a direct link (docs/03
 * "Embed Sync" and "Direct media"). The room
 * state decides; this player only follows it: it starts on the scheduled
 * instant, pauses with everyone, and seeks back when it drifts. Controls send
 * commands to the room instead of touching the player directly.
 */
export function WatchStage({
  playback,
  cameras,
}: {
  playback: PlaybackState;
  cameras: TrackReferenceOrPlaceholder[];
}) {
  const t = useTranslations('call');
  const { send, notify } = useRealtime();
  const clock = useSyncState((s) => s.clock);
  const reactions = useRoomState((s) => s.reactions);
  // A stable source object: the player is only rebuilt when the video changes.
  const sourceKey = JSON.stringify(playerSourceOf(playback));
  const source = useMemo(() => JSON.parse(sourceKey) as PlayerSource | null, [sourceKey]);

  const frameRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<MediaPlayer | null>(null);
  const stateRef = useRef(playback);
  const offsetRef = useRef(0);
  const lastReportRef = useRef(0);

  const [ready, setReady] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [failed, setFailed] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [showCams, setShowCams] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);

  // Latest values for the timer loop, without restarting it.
  useEffect(() => {
    stateRef.current = playback;
  }, [playback]);
  useEffect(() => {
    offsetRef.current = clock?.offset ?? 0;
  }, [clock]);

  // Create the player once per video.
  useEffect(() => {
    const host = hostRef.current;
    if (source === null || host === null) return;
    const teardown = mountPlayer(host, source, {
      onReady: (player) => {
        playerRef.current = player;
        setDuration(player.duration());
        setFailed(false);
        setReady(true);
      },
      onError: () => {
        setFailed(true);
      },
    });
    return () => {
      teardown();
      playerRef.current = null;
      setReady(false);
    };
  }, [source]);

  // Follow the room: play, pause, seek and countdown, plus drift reports.
  useEffect(() => {
    if (!ready) return;
    let blockedSince: number | null = null;
    const tick = () => {
      const player = playerRef.current;
      if (player === null) return;
      const state = stateRef.current;
      const localNow = Date.now();
      const serverNow = localNow + offsetRef.current;
      const expected = expectedPosition(state, serverNow);
      const current = player.time();
      const active = player.isPlaying();
      const buffering = player.isBuffering();
      setPosition(current);
      if (duration === 0) setDuration(player.duration());

      const waiting = state.status === 'playing' && state.at > serverNow;
      setCountdown(waiting ? Math.ceil((state.at - serverNow) / 1000) : null);

      if (state.status === 'playing' && !waiting) {
        if (active && !buffering) noteDrift(current - expected);
        const decision = decideCorrection({
          localPosition: current,
          expectedPosition: expected,
          baseRate: state.rate,
          supportsRate: player.supportsRate,
          seekLatencySec: SEEK_LATENCY_SEC,
        });
        if (decision.kind === 'seek') player.seek(decision.position);
        // Small drift is caught up smoothly by playing a touch faster or slower.
        player.setRate(decision.kind === 'rate' ? decision.rate : state.rate);
        if (!active) {
          player.play();
          // The browser may block sound-on autoplay: offer a click to join in.
          blockedSince ??= localNow;
          if (localNow - blockedSince > 1_500) setBlocked(true);
        } else {
          blockedSince = null;
          setBlocked(false);
        }
      } else {
        blockedSince = null;
        if (active) player.pause();
        if (Math.abs(current - expected) > 0.5) player.seek(expected);
      }

      if (localNow - lastReportRef.current >= REPORT_EVERY_MS) {
        lastReportRef.current = localNow;
        notify('sync.report', {
          mediaId: state.mediaId,
          position: Math.max(0, current),
          rate: state.rate,
          buffering,
          adPlaying: false,
        });
      }
    };
    tick();
    const id = setInterval(tick, TICK_MS);
    return () => {
      clearInterval(id);
    };
  }, [ready, duration, notify]);

  useEffect(() => {
    const onChange = () => {
      setFullscreen(document.fullscreenElement === frameRef.current);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
    };
  }, []);

  const command = useCallback(
    (cmd: Parameters<typeof send<'sync.cmd'>>[1]) => {
      setNotice(null);
      send('sync.cmd', cmd).catch((error: unknown) => {
        setNotice(error instanceof RealtimeError ? error.message : t('watch_failed'));
      });
    },
    [send, t],
  );

  const playing = playback.status === 'playing';
  const live = duration === Infinity;
  const shown = scrub ?? position;
  const control =
    'grid size-10 place-items-center rounded-full text-white transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white';

  return (
    <div
      ref={frameRef}
      className="group/watch relative size-full min-h-0 overflow-hidden rounded-2xl bg-black"
    >
      <div
        ref={hostRef}
        className="pointer-events-none absolute inset-0 [&>iframe]:size-full [&>video]:size-full"
      />

      {failed ? (
        <div className="absolute inset-0 grid place-items-center p-6 text-center text-fg-2">
          {t('watch_unavailable')}
        </div>
      ) : null}

      {playback.status === 'buffering_barrier' ? (
        <Overlay>{t('watch_waiting')}</Overlay>
      ) : countdown !== null && countdown > 0 ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/40">
          <span
            key={countdown}
            className="wa-chat-in text-[clamp(64px,14vw,160px)] font-semibold tabular-nums text-white drop-shadow-[0_8px_32px_rgb(0_0_0/0.6)]"
          >
            {countdown}
          </span>
        </div>
      ) : blocked ? (
        <button
          type="button"
          onClick={() => {
            playerRef.current?.play();
            setBlocked(false);
          }}
          className="absolute inset-0 grid place-items-center bg-black/50"
        >
          <span className="flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-medium text-[#1a0c0e] shadow-xl">
            <Play aria-hidden className="size-4" />
            {t('watch_tapToJoin')}
          </span>
        </button>
      ) : null}

      {/* Emoji bursts float up from the bottom right. */}
      <div aria-hidden className="pointer-events-none absolute bottom-20 right-10 h-40 w-24">
        {reactions.map((r) => (
          <span
            key={r.id}
            className="wa-float absolute bottom-0 text-3xl"
            style={{ left: `${String((r.id * 37) % 60)}%` }}
          >
            {r.emoji}
          </span>
        ))}
      </div>

      {showCams ? <CamBubbles cameras={cameras} /> : null}

      {notice === null ? null : (
        <p
          role="alert"
          className="absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-black/80 px-4 py-1.5 text-[12px] text-white"
        >
          {notice}
        </p>
      )}

      {/* Controls: they command the room, so everyone stays together. */}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-3 pb-2 pt-10 opacity-100 transition-opacity sm:opacity-0 sm:group-hover/watch:opacity-100 sm:focus-within:opacity-100">
        {live ? null : (
          <input
            type="range"
            min={0}
            max={Math.max(duration, 1)}
            step={0.1}
            value={Math.min(shown, Math.max(duration, 1))}
            aria-label={t('watch_seek')}
            onChange={(e) => {
              setScrub(Number(e.target.value));
            }}
            onPointerUp={() => {
              if (scrub !== null) command({ op: 'seek', position: scrub });
              setScrub(null);
            }}
            onKeyUp={() => {
              if (scrub !== null) command({ op: 'seek', position: scrub });
              setScrub(null);
            }}
            className="h-1 w-full cursor-pointer accent-[#ff4545]"
          />
        )}
        <div className="mt-1 flex items-center gap-1">
          <button
            type="button"
            aria-label={playing ? t('watch_pause') : t('watch_play')}
            onClick={() => {
              command(playing ? { op: 'pause' } : { op: 'play' });
            }}
            className={control}
          >
            {playing ? (
              <Pause aria-hidden className="size-5" />
            ) : (
              <Play aria-hidden className="size-5" />
            )}
          </button>
          {playing ? null : (
            <button
              type="button"
              title={t('watch_countdown')}
              aria-label={t('watch_countdown')}
              onClick={() => {
                command({ op: 'play', delayMs: 3_000 });
              }}
              className={control}
            >
              <Timer aria-hidden className="size-5" />
            </button>
          )}
          <button
            type="button"
            aria-label={muted ? t('cinema_unmute') : t('cinema_mute')}
            onClick={() => {
              playerRef.current?.setMuted(!muted);
              setMuted(!muted);
            }}
            className={control}
          >
            {muted ? (
              <VolumeX aria-hidden className="size-5" />
            ) : (
              <Volume2 aria-hidden className="size-5" />
            )}
          </button>
          {live ? (
            <span className="ml-1 flex items-center gap-1.5 rounded-full bg-[#ff4545] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white">
              <span className="size-1.5 rounded-full bg-white" />
              {t('watch_live')}
            </span>
          ) : (
            <span className="ml-1 text-[12px] tabular-nums text-white/90">
              {formatTime(shown)} / {formatTime(duration)}
            </span>
          )}

          <div className="ml-auto flex items-center gap-0.5">
            {REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-label={t('watch_react', { emoji })}
                onClick={() => {
                  notify('reaction', { emoji });
                }}
                className="grid size-9 place-items-center rounded-full text-lg transition-transform hover:scale-125 hover:bg-white/10"
              >
                {emoji}
              </button>
            ))}
            <button
              type="button"
              title={t('watch_stop')}
              aria-label={t('watch_stop')}
              onClick={() => {
                command({ op: 'stop' });
              }}
              className={control}
            >
              <X aria-hidden className="size-5" />
            </button>
            <button
              type="button"
              aria-pressed={!showCams}
              aria-label={showCams ? t('cinema_hideCams') : t('cinema_showCams')}
              onClick={() => {
                setShowCams((v) => !v);
              }}
              className={control}
            >
              <Users aria-hidden className="size-5" />
            </button>
            <button
              type="button"
              aria-label={fullscreen ? t('cinema_exitFullscreen') : t('cinema_fullscreen')}
              onClick={() => {
                if (document.fullscreenElement !== null) void document.exitFullscreen();
                else void frameRef.current?.requestFullscreen();
              }}
              className={control}
            >
              {fullscreen ? (
                <Minimize aria-hidden className="size-5" />
              ) : (
                <Maximize aria-hidden className="size-5" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/50">
      <p className="flex items-center gap-2 rounded-full bg-black/70 px-4 py-2 text-sm text-white">
        <span className="wa-live-dot size-2 rounded-full bg-accent" />
        {children}
      </p>
    </div>
  );
}
