/**
 * Client quality-of-experience digests (docs/05 §8). Every 30 s the call room
 * reads WebRTC stats for incoming tracks, diffs them with the last reading and
 * posts one small summary per kind to `/v1/telemetry/qoe`.
 */

export const QOE_INTERVAL_MS = 30_000;

export type QoeKind = 'content' | 'call';

/** The cumulative counters we read from `inbound-rtp` and `candidate-pair`. */
export interface QoeCounters {
  /** Seconds the video was frozen (Chrome's `totalFreezesDuration`). */
  freezeSeconds: number;
  /** Seconds of video played, measured by our own clock. */
  videoSeconds: number;
  concealedSamples: number;
  totalSamples: number;
  /** Latest round-trip time in seconds, when the transport reports one. */
  rtt: number | null;
}

export interface QoeDigest {
  kind: QoeKind;
  freezeRatio?: number;
  concealmentRatio?: number;
  rttMs?: number;
  driftMs?: number;
}

export const EMPTY_COUNTERS: QoeCounters = {
  freezeSeconds: 0,
  videoSeconds: 0,
  concealedSamples: 0,
  totalSamples: 0,
  rtt: null,
};

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));
const round = (n: number, places = 4): number => Number(n.toFixed(places));

/** Adds one stats report's counters for a track to a running total. */
export function readCounters(
  stats: Iterable<Record<string, unknown>>,
  windowSeconds: number,
  into: QoeCounters = { ...EMPTY_COUNTERS },
): QoeCounters {
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  for (const s of stats) {
    if (s.type === 'inbound-rtp' && s.kind === 'video') {
      into.freezeSeconds += num(s.totalFreezesDuration);
      into.videoSeconds += windowSeconds;
    } else if (s.type === 'inbound-rtp' && s.kind === 'audio') {
      into.concealedSamples += num(s.concealedSamples);
      into.totalSamples += num(s.totalSamplesReceived);
    } else if (s.type === 'candidate-pair' && s.nominated === true) {
      const rtt = s.currentRoundTripTime;
      if (typeof rtt === 'number' && Number.isFinite(rtt)) into.rtt = rtt;
    }
  }
  return into;
}

/**
 * Turns two readings into a digest. Counters that went backwards (a track was
 * replaced) or did not move are left out, so the server only sees real windows.
 * Returns null when there is nothing worth sending.
 */
export function digest(kind: QoeKind, prev: QoeCounters, next: QoeCounters): QoeDigest | null {
  const out: QoeDigest = { kind };
  const frozen = next.freezeSeconds - prev.freezeSeconds;
  if (next.videoSeconds > 0 && frozen >= 0) {
    out.freezeRatio = round(clamp01(frozen / next.videoSeconds));
  }
  const samples = next.totalSamples - prev.totalSamples;
  const concealed = next.concealedSamples - prev.concealedSamples;
  if (samples > 0 && concealed >= 0) out.concealmentRatio = round(clamp01(concealed / samples));
  if (next.rtt !== null) out.rttMs = Math.round(Math.min(10_000, next.rtt * 1000));
  return Object.keys(out).length > 1 ? out : null;
}

// Sync Mode drift samples (ms, absolute), taken while the film is playing.
let driftSamples: number[] = [];

export function noteDrift(seconds: number): void {
  if (!Number.isFinite(seconds)) return;
  driftSamples.push(Math.abs(seconds) * 1000);
  // ~1 sample a second; keep one window's worth at most.
  if (driftSamples.length > 120) driftSamples.shift();
}

/** The window's p95 drift in ms, then starts a new window. */
export function takeDrift(): number | null {
  if (driftSamples.length === 0) return null;
  const sorted = driftSamples.sort((a, b) => a - b);
  driftSamples = [];
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
  return Math.round(Math.min(60_000, p95));
}
