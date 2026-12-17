/** Pre-join device preferences and the small pure helpers behind the device checks. */

export interface DevicePrefs {
  audioInput?: string | undefined;
  videoInput?: string | undefined;
  audioOutput?: string | undefined;
  micOn: boolean;
  camOn: boolean;
}

const KEY = 'wa:devices:v1';
export const DEFAULT_PREFS: DevicePrefs = { micOn: true, camOn: true };

type ReadStore = Pick<Storage, 'getItem'>;
type WriteStore = Pick<Storage, 'setItem'>;

const optionalId = (value: unknown) =>
  typeof value === 'string' && value.length > 0 && value.length <= 256 ? value : undefined;

/** Reads saved preferences, ignoring anything malformed (old versions, hand edits). */
export function loadPrefs(storage: ReadStore | undefined): DevicePrefs {
  try {
    const raw = storage?.getItem(KEY);
    if (raw === null || raw === undefined) return DEFAULT_PREFS;
    const data = JSON.parse(raw) as Record<string, unknown>;
    return {
      audioInput: optionalId(data.audioInput),
      videoInput: optionalId(data.videoInput),
      audioOutput: optionalId(data.audioOutput),
      micOn: typeof data.micOn === 'boolean' ? data.micOn : true,
      camOn: typeof data.camOn === 'boolean' ? data.camOn : true,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(storage: WriteStore | undefined, prefs: DevicePrefs): void {
  try {
    storage?.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Private mode or full storage: preferences just won't persist.
  }
}

/** The preferred device if it is still plugged in, else the first one. */
export function pickDevice(
  devices: readonly { deviceId: string }[],
  preferred: string | undefined,
) {
  if (preferred !== undefined && devices.some((d) => d.deviceId === preferred)) return preferred;
  return devices[0]?.deviceId;
}

/** Loudness of one analyser frame (time-domain bytes, 128 = silence) as 0..1, scaled for speech. */
export function micLevel(samples: readonly number[] | Uint8Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const sample of samples) {
    const v = (sample - 128) / 128;
    sum += v * v;
  }
  return Math.min(1, Math.sqrt(sum / samples.length) * 4);
}

export type NetworkQuality = 'good' | 'fair' | 'poor' | 'offline';

/** Rates round-trip times to the API by their median: what a call will feel like. */
export function classifyNetwork(rtts: readonly number[]): {
  quality: NetworkQuality;
  ms: number | null;
} {
  if (rtts.length === 0) return { quality: 'offline', ms: null };
  const sorted = rtts.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0
      ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
      : (sorted[mid] ?? 0);
  const ms = Math.round(median);
  return { quality: ms < 150 ? 'good' : ms < 400 ? 'fair' : 'poor', ms };
}

export type MediaFailure = 'denied' | 'notFound' | 'inUse' | 'insecure' | 'unknown';

/** Maps getUserMedia errors to something we can explain to a person. */
export function mediaFailure(error: unknown): MediaFailure {
  const name = error instanceof DOMException || error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'notFound';
  if (name === 'NotReadableError' || name === 'AbortError') return 'inUse';
  if (name === 'TypeError') return 'insecure';
  return 'unknown';
}
