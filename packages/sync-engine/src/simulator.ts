/**
 * Deterministic sync simulator (docs/18 step 4.1). Runs the real clock-sync and
 * drift-correction code against simulated clients: skewed local clocks, jittery
 * networks, players that run a little fast or slow, slow seeks. The same seed
 * always gives the same run, so property tests can shrink failures.
 *
 * Server time is the simulation's reference clock (ms).
 */

import { ClockSync } from './clock.js';
import { DEFAULT_DRIFT_POLICY, decideCorrection, type DriftPolicy } from './drift.js';
import { expectedPosition, type PlaybackState } from './playback.js';

/** Small, fast, seedable PRNG (mulberry32). Returns floats in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SimClient {
  /** Local clock minus server clock at t = 0 (ms). */
  readonly clockOffsetMs: number;
  /** Local clock speed error, parts per million. */
  readonly clockSkewPpm: number;
  /** Player speed error (relative), e.g. 0.001 = 0.1 % fast. */
  readonly playerSkew: number;
  /** Fixed one-way network delay (ms) in each direction. */
  readonly baseDelayMs: number;
  /** Extra random one-way delay, uniform in [0, jitterMs]. */
  readonly jitterMs: number;
  /** Whether the player can change its rate. */
  readonly supportsRate: boolean;
  /** Time a seek takes (ms); the client knows this estimate. */
  readonly seekLatencyMs: number;
  /** Where the player starts, relative to the room (s). */
  readonly initialErrorSec: number;
}

export interface SimScenario {
  readonly seed: number;
  readonly clients: readonly SimClient[];
  readonly durationMs: number;
  /** Room state changes: `state.at` is server time, delivered with network delay. */
  readonly events?: readonly PlaybackState[];
  readonly policy?: DriftPolicy;
  readonly stepMs?: number;
  /** How often each client checks drift (ms). */
  readonly checkEveryMs?: number;
}

export interface SimSample {
  readonly t: number;
  /** True drift (s): player position minus where the room is, positive = ahead. */
  readonly drift: number;
  readonly correction: 'none' | 'rate' | 'seek';
}

export interface SimResult {
  /** Per client, one sample per drift check. */
  readonly traces: readonly SimSample[][];
}

interface ClientRuntime {
  readonly spec: SimClient;
  readonly clock: ClockSync;
  state: PlaybackState;
  /** States still in flight to this client. */
  inbox: { arrives: number; state: PlaybackState }[];
  position: number;
  rate: number;
  playing: boolean;
  seekUntil: number | null;
  seekTarget: number;
  correcting: boolean;
  nextPing: number;
  nextCheck: number;
  trace: SimSample[];
}

/** Runs a scenario and returns the drift traces. */
export function simulate(scenario: SimScenario): SimResult {
  const random = seededRandom(scenario.seed);
  const policy = scenario.policy ?? DEFAULT_DRIFT_POLICY;
  const step = scenario.stepMs ?? 20;
  const checkEvery = scenario.checkEveryMs ?? 250;
  const initial: PlaybackState = {
    mediaId: 'sim:media',
    status: 'playing',
    position: 0,
    at: 0,
    rate: 1,
    seq: 0,
  };
  let room = initial;
  const pending = [...(scenario.events ?? [])].sort((a, b) => a.at - b.at);

  const clients: ClientRuntime[] = scenario.clients.map((spec) => ({
    spec,
    clock: new ClockSync(8),
    state: initial,
    inbox: [],
    position: Math.max(0, spec.initialErrorSec),
    rate: 1,
    playing: true,
    seekUntil: null,
    seekTarget: 0,
    correcting: false,
    nextPing: 0,
    nextCheck: 0,
    trace: [],
  }));

  const localNow = (c: ClientRuntime, t: number) =>
    t + c.spec.clockOffsetMs + (t * c.spec.clockSkewPpm) / 1e6;
  const oneWay = (c: ClientRuntime) => c.spec.baseDelayMs + random() * c.spec.jitterMs;

  for (let t = 0; t <= scenario.durationMs; t += step) {
    // The server publishes due room changes; each client hears them after a delay.
    while (pending.length > 0 && (pending[0]?.at ?? Infinity) <= t) {
      const next = pending.shift();
      if (next === undefined) break;
      room = next;
      for (const c of clients) c.inbox.push({ arrives: t + oneWay(c), state: next });
    }

    for (const c of clients) {
      // Advance the player.
      if (c.seekUntil !== null) {
        if (t >= c.seekUntil) {
          c.position = c.seekTarget;
          c.seekUntil = null;
        }
      } else if (c.playing) {
        c.position += (step / 1000) * c.rate * (1 + c.spec.playerSkew);
      }

      // Deliver room state.
      c.inbox = c.inbox.filter((m) => {
        if (m.arrives > t) return true;
        if (m.state.seq > c.state.seq) c.state = m.state;
        return false;
      });

      // Clock sync: a ping whose answer comes back after two random one-way delays.
      if (t >= c.nextPing) {
        const up = oneWay(c);
        const down = oneWay(c);
        c.clock.addSample({
          t0: localNow(c, t),
          serverTime: t + up,
          t1: localNow(c, t + up + down),
        });
        c.nextPing = t + (c.clock.sampleCount < 5 ? 500 : 5_000);
      }

      if (t < c.nextCheck) continue;
      c.nextCheck = t + checkEvery;

      const truth = expectedPosition(room, t);
      let correction: SimSample['correction'] = 'none';
      if (c.seekUntil === null) {
        const serverNow = c.clock.toServerTime(localNow(c, t));
        const expected = expectedPosition(c.state, serverNow);
        if (c.state.status !== 'playing') {
          c.playing = false;
          c.rate = c.state.rate;
          c.correcting = false;
          if (Math.abs(c.position - expected) > policy.toleranceSec) {
            correction = 'seek';
            c.seekTarget = expected;
            c.seekUntil = t + c.spec.seekLatencyMs;
          }
        } else {
          c.playing = true;
          const decision = decideCorrection(
            {
              localPosition: c.position,
              expectedPosition: expected,
              baseRate: c.state.rate,
              supportsRate: c.spec.supportsRate,
              correcting: c.correcting,
              seekLatencySec: c.spec.seekLatencyMs / 1000,
            },
            policy,
          );
          correction = decision.kind;
          if (decision.kind === 'seek') {
            c.seekTarget = decision.position;
            c.seekUntil = t + c.spec.seekLatencyMs;
            c.rate = c.state.rate;
            c.correcting = false;
          } else if (decision.kind === 'rate') {
            c.rate = decision.rate;
            c.correcting = true;
          } else {
            c.rate = c.state.rate;
            c.correcting = false;
          }
        }
      }
      c.trace.push({ t, drift: c.position - truth, correction });
    }
  }

  return { traces: clients.map((c) => c.trace) };
}

/** The p-quantile (0..1) of absolute drift (s) in samples taken at or after `fromMs`. */
export function driftQuantile(trace: readonly SimSample[], fromMs: number, p: number): number {
  const values = trace
    .filter((s) => s.t >= fromMs)
    .map((s) => Math.abs(s.drift))
    .sort((a, b) => a - b);
  if (values.length === 0) return 0;
  return values[Math.min(values.length - 1, Math.floor(p * values.length))] ?? 0;
}

/** How many separate correction episodes (rate or seek runs) start at or after `fromMs`. */
export function correctionEpisodes(trace: readonly SimSample[], fromMs: number): number {
  let episodes = 0;
  let previous: SimSample['correction'] = 'none';
  for (const s of trace) {
    if (s.t >= fromMs && s.correction !== 'none' && s.correction !== previous) episodes += 1;
    previous = s.correction;
  }
  return episodes;
}
