import { loadYouTube, YT_STATE } from './youtube';

/**
 * One interface over every player the room can sync (docs/05 §6.3): the
 * YouTube embed and a plain `<video>` (mp4, webm, HLS). The sync loop only
 * talks to this, so both get the same countdown, drift fixes and controls.
 */
export interface MediaPlayer {
  /** Fine rate changes are possible (smooth drift fixes instead of seeks). */
  readonly supportsRate: boolean;
  time(): number;
  /** Seconds, `Infinity` for a live stream, 0 while unknown. */
  duration(): number;
  /** Trying to play (playing or stalled while playing). */
  isPlaying(): boolean;
  isBuffering(): boolean;
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  setRate(rate: number): void;
  setMuted(muted: boolean): void;
}

export type PlayerSource =
  { kind: 'youtube'; videoId: string } | { kind: 'video'; src: string; hls: boolean };

export interface PlayerEvents {
  onReady(player: MediaPlayer): void;
  onError(): void;
}

/** Mounts a player inside `host`; returns the teardown. */
export function mountPlayer(
  host: HTMLElement,
  source: PlayerSource,
  events: PlayerEvents,
): () => void {
  return source.kind === 'youtube'
    ? mountYouTube(host, source.videoId, events)
    : mountVideo(host, source.src, source.hls, events);
}

function mountYouTube(host: HTMLElement, videoId: string, events: PlayerEvents): () => void {
  let cancelled = false;
  let destroy: (() => void) | null = null;
  const mount = document.createElement('div');
  host.replaceChildren(mount);
  loadYouTube().then(
    (YT) => {
      if (cancelled) return;
      const yt = new YT.Player(mount, {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: {
          controls: 0,
          disablekb: 1,
          rel: 0,
          playsinline: 1,
          modestbranding: 1,
          iv_load_policy: 3,
          fs: 0,
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            if (cancelled) return;
            events.onReady({
              supportsRate: false,
              time: () => yt.getCurrentTime(),
              duration: () => yt.getDuration(),
              isPlaying: () => {
                const s = yt.getPlayerState();
                return s === YT_STATE.PLAYING || s === YT_STATE.BUFFERING;
              },
              isBuffering: () => yt.getPlayerState() === YT_STATE.BUFFERING,
              play: () => {
                yt.playVideo();
              },
              pause: () => {
                yt.pauseVideo();
              },
              seek: (s) => {
                yt.seekTo(s, true);
              },
              setRate: () => undefined,
              setMuted: (m) => {
                if (m) yt.mute();
                else yt.unMute();
              },
            });
          },
          onError: () => {
            if (!cancelled) events.onError();
          },
        },
      });
      destroy = () => {
        yt.destroy();
      };
    },
    () => {
      if (!cancelled) events.onError();
    },
  );
  return () => {
    cancelled = true;
    destroy?.();
    host.replaceChildren();
  };
}

function mountVideo(
  host: HTMLElement,
  src: string,
  hls: boolean,
  events: PlayerEvents,
): () => void {
  let cancelled = false;
  let hlsInstance: { destroy(): void } | null = null;
  const video = document.createElement('video');
  video.playsInline = true;
  video.preload = 'auto';
  video.className = 'size-full object-contain';
  host.replaceChildren(video);

  const player: MediaPlayer = {
    supportsRate: true,
    time: () => video.currentTime,
    duration: () => (Number.isNaN(video.duration) ? 0 : video.duration),
    isPlaying: () => !video.paused,
    // HAVE_FUTURE_DATA: enough to keep going.
    isBuffering: () => !video.paused && video.readyState < 3,
    play: () => {
      // A rejection means autoplay was blocked; the sync loop offers a tap.
      video.play().catch(() => undefined);
    },
    pause: () => {
      video.pause();
    },
    seek: (s) => {
      video.currentTime = s;
    },
    setRate: (r) => {
      if (Math.abs(video.playbackRate - r) > 0.001) video.playbackRate = r;
    },
    setMuted: (m) => {
      video.muted = m;
    },
  };

  const onReady = () => {
    if (!cancelled) events.onReady(player);
  };
  const onError = () => {
    if (!cancelled) events.onError();
  };
  video.addEventListener('loadedmetadata', onReady, { once: true });
  video.addEventListener('error', onError);

  const native = video.canPlayType('application/vnd.apple.mpegurl') !== '';
  if (hls && !native) {
    void import('hls.js').then(({ default: Hls }) => {
      if (cancelled) return;
      if (!Hls.isSupported()) {
        onError();
        return;
      }
      const instance = new Hls({ lowLatencyMode: false, backBufferLength: 60 });
      instance.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) onError();
      });
      instance.loadSource(src);
      instance.attachMedia(video);
      hlsInstance = instance;
    }, onError);
  } else {
    video.src = src;
  }

  return () => {
    cancelled = true;
    video.removeEventListener('error', onError);
    hlsInstance?.destroy();
    video.pause();
    video.removeAttribute('src');
    video.load();
    host.replaceChildren();
  };
}
