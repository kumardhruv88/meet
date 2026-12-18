import type { TasteSignal } from '@watchalong/db';
import { normalize } from './embedder.js';

/** How much each kind of signal says about taste (docs/19 §3.1). */
export const SIGNAL_WEIGHT: Record<TasteSignal['kind'], number> = {
  watched: 1,
  up: 1,
  watchlist: 0.6,
  voted_up: 0.5,
  trailer_view: 0.2,
  click: 0.1,
  rated: 0, // depends on the rating, see weightOf
  voted_down: -0.5,
  down: -1,
  not_interested: -1,
};

/** Signals lose half their weight every 60 days. */
export const HALF_LIFE_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

export function weightOf(signal: TasteSignal): number {
  if (signal.kind === 'rated') return ((signal.rating ?? 3) - 3) / 2; // 1★ → −1, 5★ → +1
  return SIGNAL_WEIGHT[signal.kind];
}

export function dot(a: readonly number[], b: readonly number[]): number {
  let s = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) s += (a[i] ?? 0) * (b[i] ?? 0);
  return s;
}

/**
 * Taste vector: time-decayed weighted sum of liked titles' embeddings minus
 * disliked ones, normalized. Null when nothing positive is known (cold start).
 */
export function tasteVector(
  signals: readonly TasteSignal[],
  vectors: ReadonlyMap<string, readonly number[]>,
  now: Date,
): number[] | null {
  let acc: number[] | null = null;
  let positive = 0;
  for (const s of signals) {
    const v = vectors.get(s.externalId);
    const w = weightOf(s);
    if (v === undefined || w === 0) continue;
    const age = Math.max(0, now.getTime() - s.at.getTime()) / DAY_MS;
    const decayed = w * 0.5 ** (age / HALF_LIFE_DAYS);
    acc ??= new Array<number>(v.length).fill(0);
    for (let i = 0; i < v.length; i++) acc[i] = (acc[i] ?? 0) + decayed * (v[i] ?? 0);
    if (decayed > 0) positive += decayed;
  }
  return acc === null || positive === 0 ? null : normalize(acc);
}

/** Mean of several taste vectors (a room), normalized. */
export function meanVector(vectors: readonly (readonly number[])[]): number[] | null {
  const first = vectors[0];
  if (first === undefined) return null;
  const acc = new Array<number>(first.length).fill(0);
  for (const v of vectors)
    for (let i = 0; i < acc.length; i++) acc[i] = (acc[i] ?? 0) + (v[i] ?? 0);
  return normalize(acc);
}

/** IMDb-style weighted rating: few votes pull toward the catalog mean (docs/19 §3.4). */
export function bayesian(rating: number, votes: number, mean = 6.8, m = 5_000): number {
  return (votes / (votes + m)) * rating + (m / (votes + m)) * mean;
}

/** 0..1 quality from a 0–10 rating (and votes when known). */
export function quality(rating: number | null, votes: number | null): number {
  if (rating === null) return 0.4;
  const r = votes === null ? rating : bayesian(rating, votes);
  return Math.min(1, Math.max(0, (r - 5) / 4));
}

/** 1 for this year, fading to 0 over ~15 years. */
export function freshness(year: number | null, now: Date): number {
  if (year === null) return 0.3;
  const age = Math.max(0, now.getUTCFullYear() - year);
  return Math.max(0, 1 - age / 15);
}

export interface Candidate {
  externalId: string;
  vector: readonly number[];
  rating: number | null;
  votes: number | null;
  year: number | null;
  /** How many friends have it on a list. */
  friends: number;
  /** Came from "more like X" for a title the user liked. */
  because: string | null;
  /** Collaborative-filtering preference in [0, 1] (stage 2); absent before it trains. */
  cf?: number;
}

export type Reason =
  | { kind: 'because'; name: string }
  | { kind: 'friends'; count: number }
  | { kind: 'acclaimed'; rating: number }
  | { kind: 'new' }
  | { kind: 'match' }
  | { kind: 'popular' };

export interface Scored<T extends Candidate = Candidate> {
  item: T;
  score: number;
  sim: number;
  reason: Reason;
}

/** The ranking formula (docs/19 §3.4); `cf` is 0 until collaborative filtering has trained. */
export function score<T extends Candidate>(
  c: T,
  taste: readonly number[] | null,
  now: Date,
): Scored<T> {
  const sim = taste === null ? 0 : Math.max(0, dot(taste, c.vector));
  const q = quality(c.rating, c.votes);
  const fresh = freshness(c.year, now);
  const social = Math.min(1, c.friends / 3);
  const total =
    (taste === null ? 0.25 : 0.45) * sim +
    0.15 * q +
    0.1 * fresh +
    0.1 * social +
    0.2 * (c.cf ?? 0) +
    (taste === null ? 0.2 * q : 0);
  return { item: c, score: total, sim, reason: reasonFor(c, sim, q, fresh, social) };
}

function reasonFor(c: Candidate, sim: number, q: number, fresh: number, social: number): Reason {
  if (c.because !== null && sim >= 0.1) return { kind: 'because', name: c.because };
  if (social > 0) return { kind: 'friends', count: c.friends };
  if (q >= 0.75 && c.rating !== null) return { kind: 'acclaimed', rating: c.rating };
  if (sim >= 0.35) return { kind: 'match' };
  if (fresh >= 0.95) return { kind: 'new' };
  return { kind: 'popular' };
}

/**
 * Maximal marginal relevance (λ = 0.7): each next pick trades relevance against
 * similarity to what is already picked, so a row isn't ten near-identical thrillers.
 */
export function mmr<T extends Candidate>(
  ranked: readonly Scored<T>[],
  k: number,
  lambda = 0.7,
): Scored<T>[] {
  const pool = [...ranked];
  const picked: Scored<T>[] = [];
  while (picked.length < k && pool.length > 0) {
    let best = 0;
    let bestValue = -Infinity;
    pool.forEach((c, i) => {
      const redundancy = picked.reduce((m, p) => Math.max(m, dot(c.item.vector, p.item.vector)), 0);
      const value = lambda * c.score - (1 - lambda) * redundancy;
      if (value > bestValue) {
        bestValue = value;
        best = i;
      }
    });
    const [next] = pool.splice(best, 1);
    if (next !== undefined) picked.push(next);
  }
  return picked;
}

/**
 * Group "least misery" guard (docs/19 §3.5): drop candidates that land in the
 * bottom `share` of similarity for any one member.
 */
export function leastMisery<T extends Candidate>(
  candidates: readonly T[],
  members: readonly (readonly number[])[],
  share = 0.2,
): T[] {
  if (members.length < 2 || candidates.length < 5) return [...candidates];
  const vetoed = new Set<T>();
  for (const taste of members) {
    const sims = candidates.map((c) => ({ c, s: dot(taste, c.vector) })).sort((a, b) => a.s - b.s);
    for (const { c } of sims.slice(0, Math.floor(candidates.length * share))) vetoed.add(c);
  }
  return candidates.filter((c) => !vetoed.has(c));
}

/** Text a title is embedded from: name, genres, overview, people. */
export function embeddingText(t: {
  name: string;
  overview: string;
  genres?: readonly string[];
  people?: readonly string[];
}): string {
  return [t.name, (t.genres ?? []).join(', '), t.overview, (t.people ?? []).join(', ')]
    .filter((s) => s !== '')
    .join('. ')
    .slice(0, 1_000);
}
