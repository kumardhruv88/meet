/**
 * Go Live (docs/17): destinations and live status as the API returns them,
 * plus the small maths behind the stream health panel.
 */

export type Platform = 'twitch' | 'youtube' | 'kick' | 'custom';
export type DestState = 'starting' | 'live' | 'failed' | 'stopped';
export type StreamQuality = '720p60' | '1080p60';

export interface Destination {
  id: string;
  platform: Platform;
  name: string;
  url: string;
  keyHint: string;
  enabled: boolean;
  createdAt: number;
}

export interface LiveDestination {
  id: string;
  platform: Platform;
  name: string;
  state: DestState;
  error?: string;
}

export interface LiveStatus {
  userId: string;
  quality: StreamQuality;
  startedAt: number;
  destinations: LiveDestination[];
}

export const PLATFORMS: readonly {
  id: Platform;
  label: string;
  colour: string;
  needsUrl: boolean;
}[] = [
  { id: 'twitch', label: 'Twitch', colour: '#9146ff', needsUrl: false },
  { id: 'youtube', label: 'YouTube', colour: '#ff0033', needsUrl: false },
  { id: 'kick', label: 'Kick', colour: '#53fc18', needsUrl: true },
  { id: 'custom', label: 'Custom RTMP', colour: '#a1a1aa', needsUrl: true },
];

const CUSTOM = { id: 'custom' as const, label: 'Custom RTMP', colour: '#a1a1aa', needsUrl: true };
export const platformOf = (id: Platform) => PLATFORMS.find((p) => p.id === id) ?? CUSTOM;

/** Viewers of a game stream buffer this little (docs/05 §2): it is interactive. */
export const GAME_JITTER_MS = 80;

export interface SenderSample {
  bytes: number;
  at: number;
}

/** Kilobits per second between two samples of `bytesSent`. */
export function kbps(prev: SenderSample | null, next: SenderSample): number {
  if (prev === null || next.at <= prev.at || next.bytes < prev.bytes) return 0;
  return Math.round(((next.bytes - prev.bytes) * 8) / (next.at - prev.at));
}

export type HealthLevel = 'good' | 'fair' | 'poor';

/** How the stream looks from the sender: frame rate first, then why it is limited. */
export function healthOf(fps: number, target: number, limitation: string | undefined): HealthLevel {
  if (fps >= target * 0.85 && (limitation === undefined || limitation === 'none')) return 'good';
  if (fps >= target * 0.5) return 'fair';
  return 'poor';
}

/** `1:02:03` / `4:05` since the stream started. */
export function liveFor(startedAt: number, now: number): string {
  const s = Math.max(0, Math.floor((now - startedAt) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${String(h)}:${String(m).padStart(2, '0')}:${sec}` : `${String(m)}:${sec}`;
}
