import {
  AudioPresets,
  type ScreenShareCaptureOptions,
  type TrackPublishOptions,
} from 'livekit-client';

/**
 * Cinema Screen Share presets (docs/05 §4). A movie needs smooth motion and
 * real stereo sound: no voice processing (echo cancellation and noise
 * suppression eat music and effects), no DTX (it gates quiet scenes), high
 * Opus bitrate. Slides and code need sharp text instead.
 */
export type ShareMode = 'movie' | 'screen' | 'game';

/** Content audio exactly as the tab plays it. */
const rawAudio = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  channelCount: 2,
} as const;

export const SHARE_PRESETS: Record<
  ShareMode,
  { capture: ScreenShareCaptureOptions; publish: TrackPublishOptions }
> = {
  movie: {
    capture: {
      audio: rawAudio,
      systemAudio: 'include',
      contentHint: 'motion',
      resolution: { width: 1920, height: 1080, frameRate: 30 },
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'include',
    },
    publish: {
      audioPreset: AudioPresets.musicHighQualityStereo,
      forceStereo: true,
      dtx: false,
      red: false,
      screenShareEncoding: { maxBitrate: 4_000_000, maxFramerate: 30 },
      degradationPreference: 'maintain-framerate',
    },
  },
  /** Go Live (docs/17 �3, "Room � Smooth"): 1080p60, frame rate over sharpness. */
  game: {
    capture: {
      audio: rawAudio,
      systemAudio: 'include',
      contentHint: 'motion',
      resolution: { width: 1920, height: 1080, frameRate: 60 },
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'include',
    },
    publish: {
      audioPreset: AudioPresets.musicHighQualityStereo,
      forceStereo: true,
      dtx: false,
      red: false,
      screenShareEncoding: { maxBitrate: 6_000_000, maxFramerate: 60 },
      degradationPreference: 'maintain-framerate',
    },
  },
  screen: {
    capture: {
      audio: rawAudio,
      systemAudio: 'include',
      contentHint: 'detail',
      resolution: { width: 1920, height: 1080, frameRate: 15 },
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'include',
    },
    publish: {
      audioPreset: AudioPresets.musicHighQualityStereo,
      dtx: false,
      red: false,
      screenShareEncoding: { maxBitrate: 2_500_000, maxFramerate: 15 },
      degradationPreference: 'maintain-resolution',
    },
  },
};

/** While people talk, the movie plays at this share of its volume. */
export const DUCKED_VOLUME = 0.35;

/** True where the browser can capture tab or system audio at all (Chromium). */
export function canShareAudio(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /Chrome|Chromium|Edg\//.test(ua) && !ua.includes('Mobile');
}
