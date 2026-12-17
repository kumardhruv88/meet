'use client';

import { useDataChannel, useLocalParticipant } from '@livekit/components-react';
import {
  ParticipantEvent,
  Track,
  type LocalTrackPublication,
  type TrackPublication,
} from 'livekit-client';
import { Captions, FileVideo, Minus, Pause, Play, Plus, RotateCcw, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SHARE_PRESETS } from '../../lib/cinema';
import { cueAt, parseSubtitles, type Cue } from '../../lib/subtitles';
import { formatTime } from '../../lib/youtube';

/** LiveKit data topic carrying the current subtitle line. */
const SUBTITLE_TOPIC = 'subtitles';
export const VIDEO_FILE_ACCEPT = 'video/*,.mkv,.mov,.m4v';
export const SUBTITLE_ACCEPT = '.srt,.vtt';

type CapturableVideo = HTMLVideoElement & {
  captureStream?: () => MediaStream;
  mozCaptureStream?: () => MediaStream;
};

/** True where a playing `<video>` can be turned into a stream (not iOS Safari). */
export function canPlayLocalFile(): boolean {
  if (typeof HTMLMediaElement === 'undefined') return false;
  const proto = HTMLMediaElement.prototype as Partial<CapturableVideo>;
  return 'captureStream' in proto || 'mozCaptureStream' in proto;
}

// The host's own caption line, so their screen shows it too (data messages
// never come back to the sender).
let localCaption = '';
const captionListeners = new Set<() => void>();
function setLocalCaption(text: string) {
  if (text === localCaption) return;
  localCaption = text;
  for (const listener of captionListeners) listener();
}
function subscribeCaption(listener: () => void) {
  captionListeners.add(listener);
  return () => {
    captionListeners.delete(listener);
  };
}

/**
 * Local file mode (docs/03): a movie on the host's disk plays in a hidden
 * `<video>`, and its picture and sound go to the room as a cinema share, so
 * nothing is uploaded. Subtitles travel as text, one line at a time.
 */
export function useLocalFile(onError: (message: string) => void) {
  const t = useTranslations('call');
  const { localParticipant } = useLocalParticipant();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pubsRef = useRef<LocalTrackPublication[]>([]);
  const cuesRef = useRef<Cue[]>([]);
  const offsetRef = useRef(0);
  const [name, setName] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [cueCount, setCueCount] = useState(0);
  const [offset, setOffsetState] = useState(0);

  const sendCaption = useCallback(
    (text: string) => {
      if (text === localCaption) return;
      setLocalCaption(text);
      void localParticipant
        .publishData(new TextEncoder().encode(text), { reliable: true, topic: SUBTITLE_TOPIC })
        .catch(() => undefined);
    },
    [localParticipant],
  );

  const teardown = useCallback(async () => {
    const pubs = pubsRef.current;
    pubsRef.current = [];
    const video = videoRef.current;
    videoRef.current = null;
    if (video !== null) {
      video.pause();
      URL.revokeObjectURL(video.src);
      video.remove();
    }
    for (const pub of pubs)
      if (pub.track !== undefined)
        await localParticipant.unpublishTrack(pub.track, true).catch(() => undefined);
    sendCaption('');
    cuesRef.current = [];
    setCueCount(0);
    setName(null);
    setPlaying(false);
    setTime(0);
    setDuration(0);
  }, [localParticipant, sendCaption]);

  // Stopped from elsewhere (the share button, or the track ending): clean up.
  useEffect(() => {
    const onUnpublished = (pub: TrackPublication) => {
      if (pubsRef.current.some((p) => p.trackSid === pub.trackSid)) void teardown();
    };
    localParticipant.on(ParticipantEvent.LocalTrackUnpublished, onUnpublished);
    return () => {
      localParticipant.off(ParticipantEvent.LocalTrackUnpublished, onUnpublished);
    };
  }, [localParticipant, teardown]);

  // Leaving the call ends the file share.
  useEffect(
    () => () => {
      void teardown();
    },
    [teardown],
  );

  const start = useCallback(
    async (file: File) => {
      if (!canPlayLocalFile()) {
        onError(t('file_unsupported'));
        return;
      }
      setPending(true);
      try {
        await teardown();
        if (localParticipant.isScreenShareEnabled)
          await localParticipant.setScreenShareEnabled(false);

        const video = document.createElement('video') as CapturableVideo;
        video.playsInline = true;
        video.preload = 'auto';
        // Kept in the page (invisible) so the browser keeps decoding frames.
        video.className = 'pointer-events-none fixed left-0 top-0 size-px opacity-0';
        video.src = URL.createObjectURL(file);
        document.body.append(video);
        videoRef.current = video;

        await new Promise<void>((resolve, reject) => {
          video.addEventListener(
            'loadedmetadata',
            () => {
              resolve();
            },
            { once: true },
          );
          video.addEventListener(
            'error',
            () => {
              reject(new Error('unplayable'));
            },
            { once: true },
          );
        });
        video.addEventListener('timeupdate', () => {
          setTime(video.currentTime);
          sendCaption(cueAt(cuesRef.current, video.currentTime - offsetRef.current));
        });
        const syncPlaying = () => {
          setPlaying(!video.paused && !video.ended);
        };
        for (const type of ['play', 'pause', 'ended']) video.addEventListener(type, syncPlaying);
        setDuration(video.duration);
        setName(file.name.replace(/\.[^.]+$/, ''));
        await video.play();

        const capture = video.captureStream ?? video.mozCaptureStream;
        if (capture === undefined) throw new Error('no capture');
        const stream = capture.call(video);
        const [picture] = stream.getVideoTracks();
        const [sound] = stream.getAudioTracks();
        if (picture === undefined) throw new Error('no video');
        const movie = SHARE_PRESETS.movie.publish;
        pubsRef.current.push(
          await localParticipant.publishTrack(picture, {
            source: Track.Source.ScreenShare,
            name: 'local-file',
            simulcast: false,
            videoEncoding: { maxBitrate: 4_000_000, maxFramerate: 30 },
            degradationPreference: 'maintain-framerate',
          }),
        );
        if (sound !== undefined)
          pubsRef.current.push(
            await localParticipant.publishTrack(sound, {
              source: Track.Source.ScreenShareAudio,
              name: 'local-file-audio',
              ...(movie.audioPreset === undefined ? {} : { audioPreset: movie.audioPreset }),
              forceStereo: true,
              dtx: false,
              red: false,
            }),
          );
      } catch {
        await teardown();
        onError(t('file_failed'));
      } finally {
        setPending(false);
      }
    },
    [localParticipant, onError, sendCaption, t, teardown],
  );

  const loadSubtitles = useCallback(
    async (file: File) => {
      const cues = parseSubtitles(await file.text());
      if (cues.length === 0) {
        onError(t('file_badSubtitles'));
        return;
      }
      cuesRef.current = cues;
      setCueCount(cues.length);
      const video = videoRef.current;
      if (video !== null) sendCaption(cueAt(cues, video.currentTime - offsetRef.current));
    },
    [onError, sendCaption, t],
  );

  return {
    active: name !== null,
    pending,
    name,
    playing,
    time,
    duration,
    cueCount,
    offset,
    start,
    stop: teardown,
    loadSubtitles,
    toggle: () => {
      const video = videoRef.current;
      if (video === null) return;
      if (video.paused) void video.play().catch(() => undefined);
      else video.pause();
    },
    seek: (seconds: number) => {
      const video = videoRef.current;
      if (video !== null) video.currentTime = Math.max(0, Math.min(seconds, video.duration));
    },
    /** Subtitle delay in seconds (positive shows lines later). */
    setOffset: (value: number) => {
      const next = Math.round(Math.max(-30, Math.min(30, value)) * 10) / 10;
      offsetRef.current = next;
      setOffsetState(next);
    },
  };
}

export type LocalFile = ReturnType<typeof useLocalFile>;

/** The host's mini player while a file from their computer is playing. */
export function LocalFileBar({ file }: { file: LocalFile }) {
  const t = useTranslations('call');
  const subtitlesRef = useRef<HTMLInputElement>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  if (!file.active) return null;
  const shown = scrub ?? file.time;
  const icon =
    'grid size-8 shrink-0 place-items-center rounded-full text-white transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white';

  return (
    <div
      role="region"
      aria-label={t('file_player')}
      className="wa-chat-in absolute bottom-16 left-1/2 z-20 w-[min(94vw,560px)] -translate-x-1/2 rounded-[16px] border border-white/10 bg-[#1a0c0e]/95 px-3 py-2.5 shadow-2xl backdrop-blur"
    >
      <div className="flex items-center gap-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-accent-solid/20 text-accent">
          <FileVideo aria-hidden className="size-4" />
        </span>
        <p className="min-w-0 flex-1 truncate text-[13px] font-medium" title={file.name ?? ''}>
          {file.name}
        </p>
        <span className="flex items-center gap-1.5 rounded-full bg-[#ff4545]/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#ff8080]">
          <span className="wa-live-dot size-1.5 rounded-full bg-[#ff4545]" />
          {t('file_streaming')}
        </span>
        <button
          type="button"
          aria-label={t('file_stop')}
          title={t('file_stop')}
          onClick={() => void file.stop()}
          className={icon}
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>

      <div className="mt-2 flex items-center gap-1.5">
        <button
          type="button"
          aria-label={file.playing ? t('watch_pause') : t('watch_play')}
          onClick={file.toggle}
          className={icon}
        >
          {file.playing ? (
            <Pause aria-hidden className="size-4" />
          ) : (
            <Play aria-hidden className="size-4" />
          )}
        </button>
        <button
          type="button"
          aria-label={t('file_back10')}
          title={t('file_back10')}
          onClick={() => {
            file.seek(file.time - 10);
          }}
          className={icon}
        >
          <RotateCcw aria-hidden className="size-4" />
        </button>
        <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-fg-2">
          {formatTime(shown)}
        </span>
        <input
          type="range"
          min={0}
          max={Math.max(file.duration, 1)}
          step={0.5}
          value={Math.min(shown, Math.max(file.duration, 1))}
          aria-label={t('watch_seek')}
          onChange={(e) => {
            setScrub(Number(e.target.value));
          }}
          onPointerUp={() => {
            if (scrub !== null) file.seek(scrub);
            setScrub(null);
          }}
          onKeyUp={() => {
            if (scrub !== null) file.seek(scrub);
            setScrub(null);
          }}
          className="h-1 min-w-0 flex-1 cursor-pointer accent-[#ff4545]"
        />
        <span className="w-12 shrink-0 text-[11px] tabular-nums text-fg-3">
          {formatTime(file.duration)}
        </span>

        <input
          ref={subtitlesRef}
          type="file"
          accept={SUBTITLE_ACCEPT}
          className="hidden"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = '';
            if (picked !== undefined) void file.loadSubtitles(picked);
          }}
        />
        <button
          type="button"
          aria-label={file.cueCount > 0 ? t('file_subtitlesReplace') : t('file_subtitlesAdd')}
          title={file.cueCount > 0 ? t('file_subtitlesReplace') : t('file_subtitlesAdd')}
          aria-pressed={file.cueCount > 0}
          onClick={() => subtitlesRef.current?.click()}
          className={`${icon} ${file.cueCount > 0 ? 'bg-white/15' : ''}`}
        >
          <Captions aria-hidden className="size-4" />
        </button>
      </div>

      {file.cueCount > 0 ? (
        <div className="mt-1.5 flex items-center justify-end gap-1 text-[11px] text-fg-2">
          <span className="mr-1">{t('file_subtitleDelay')}</span>
          <button
            type="button"
            aria-label={t('file_subtitleEarlier')}
            onClick={() => {
              file.setOffset(file.offset - 0.5);
            }}
            className="grid size-6 place-items-center rounded-full hover:bg-white/10"
          >
            <Minus aria-hidden className="size-3" />
          </button>
          <span className="w-12 text-center tabular-nums text-fg-1">
            {file.offset > 0 ? '+' : ''}
            {file.offset.toFixed(1)}s
          </span>
          <button
            type="button"
            aria-label={t('file_subtitleLater')}
            onClick={() => {
              file.setOffset(file.offset + 0.5);
            }}
            className="grid size-6 place-items-center rounded-full hover:bg-white/10"
          >
            <Plus aria-hidden className="size-3" />
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Subtitles over the shared movie: the line comes from the host over the
 * data channel, or from this tab when we are the host.
 */
export function SubtitleOverlay({ sharerIsLocal }: { sharerIsLocal: boolean }) {
  const [remote, setRemote] = useState('');
  const mine = useSyncExternalStore(
    subscribeCaption,
    () => localCaption,
    () => '',
  );
  useDataChannel(SUBTITLE_TOPIC, (msg) => {
    setRemote(new TextDecoder().decode(msg.payload).slice(0, 500));
  });
  const text = sharerIsLocal ? mine : remote;
  if (text === '') return null;
  return (
    <div
      aria-live="polite"
      className="pointer-events-none absolute inset-x-0 bottom-[12%] flex justify-center px-6"
    >
      <p className="max-w-[80%] whitespace-pre-line rounded-[6px] bg-black/75 px-3 py-1 text-center text-[clamp(15px,2.2vw,26px)] font-medium leading-snug text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.8)]">
        {text}
      </p>
    </div>
  );
}
