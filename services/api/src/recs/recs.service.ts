import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Env } from '@watchalong/config';
import { TasteRepository, type Db, type FeedbackSignal, type TasteSignal } from '@watchalong/db';
import { CatalogService } from '../catalog/catalog.service.js';
import { GENRE_KEYS, type Genre } from '../catalog/discover.js';
import type { TitleSummary } from '../catalog/tmdb.js';
import { fail } from '../common/http.js';
import type { KeyValueStore } from '../kv.js';
import type { RoomBus } from '../realtime/room-bus.js';
import { BUS, DB, ENV, KV } from '../tokens.js';
import { hashEmbedder, miniLmEmbedder, normalize, type Embedder } from './embedder.js';
import {
  embeddingText,
  leastMisery,
  meanVector,
  mmr,
  score,
  tasteVector,
  weightOf,
  type Candidate,
  type Reason,
} from './rank.js';

export type Recommendation = TitleSummary & { reason: Reason };

/** What a user told us at onboarding (docs/19 §3.6). */
export interface TasteProfile {
  genres: Genre[];
  languages: string[];
  platforms: string[];
}

/** Seed titles per chosen genre or language. */
const SEED_PER_PICK = 8;
/** How much the onboarding seed counts next to real activity. */
const SEED_WEIGHT = 0.5;

export function tasteOf(settings: unknown, platforms: string[]): TasteProfile {
  const taste = (settings as { taste?: { genres?: unknown; languages?: unknown } } | null)?.taste;
  const list = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  return {
    genres: list(taste?.genres).filter((g): g is Genre => (GENRE_KEYS as string[]).includes(g)),
    languages: list(taste?.languages),
    platforms,
  };
}

/** A row is cached briefly; any feedback clears it. */
const CACHE_SECONDS = 10 * 60;
const ROW_SIZE = 20;
const MAX_CANDIDATES = 120;
/** New embeddings computed per request at most (the rest next time). */
const EMBED_BUDGET = 80;
const SEEDS = 3;

const toExternal = (key: string) => key.replace('-', ':');
const NEGATIVE = new Set<TasteSignal['kind']>(['down', 'not_interested', 'voted_down']);
/** Already seen or saved: not worth recommending again. */
const SEEN = new Set<TasteSignal['kind']>(['watched', 'watchlist', 'rated', 'up']);

type Pool = Map<string, { summary: TitleSummary; because: string | null }>;

/**
 * Recommender v1 (docs/19 §3): content-based taste vectors from local
 * embeddings, the doc's ranking formula, MMR diversity, and least-misery
 * group picks for a room.
 */
@Injectable()
export class RecsService {
  private readonly logger = new Logger(RecsService.name);
  private readonly taste: TasteRepository;
  readonly embedder: Embedder;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV) private readonly kv: KeyValueStore,
    @Inject(BUS) private readonly bus: RoomBus,
    @Inject(ENV) env: Env,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {
    this.taste = new TasteRepository(db);
    this.embedder =
      env.NODE_ENV === 'test' || env.RECS_EMBEDDER === 'hash'
        ? hashEmbedder()
        : miniLmEmbedder((error) => {
            this.logger.warn({ err: error }, 'MiniLM unavailable; using hashing embeddings');
          }, env.RECS_MODEL_DIR);
  }

  /** "For you" on Discover. */
  async forUser(userId: string, region: string, now = new Date()): Promise<Recommendation[]> {
    const gen = (await this.kv.get(`recs:gen:${userId}`)) ?? '0';
    const cacheKey = `recs:user:${userId}:${gen}:${region}`;
    const cached = await this.kv.get(cacheKey);
    if (cached !== null) return JSON.parse(cached) as Recommendation[];

    const signals = await this.taste.signalsOf(userId);
    const profile = await this.profile(userId);
    const pool = await this.candidates([signals], region);
    const seedIds = await this.seed(profile, pool);
    const vectors = await this.vectors(signals, pool);
    const taste = blend(
      tasteVector(signals, vectors, now),
      meanVector(
        seedIds.map((id) => vectors.get(id)).filter((v): v is number[] => v !== undefined),
      ),
    );
    const friends = await this.taste.friendsTitles(userId);
    const result = this.rank(pool, vectors, taste, friends, now);
    await this.kv.set(cacheKey, JSON.stringify(result), CACHE_SECONDS);
    return result;
  }

  /** Group picks for the people in a room right now (members only). */
  async forRoom(slug: string, userId: string, now = new Date()): Promise<Recommendation[]> {
    const room = await this.db.room.findUnique({ where: { slug } });
    if (room?.archivedAt !== null) fail('NOT_FOUND', 'Room not found.');
    const me = await this.db.roomMember.findUnique({
      where: { roomId_userId: { roomId: room.id, userId } },
    });
    if (me === null || me.banned) fail('FORBIDDEN', 'You are not in this room.');

    const present = (await this.bus.participants(room.id)).map((p) => p.participantId);
    const memberIds = [...new Set([userId, ...present])].slice(0, 12);
    const all = await Promise.all(memberIds.map((id) => this.taste.signalsOf(id, 150)));
    const pool = await this.candidates(all, 'IN');
    const vectors = await this.vectors(all.flat(), pool);
    const tastes = all
      .map((s) => tasteVector(s, vectors, now))
      .filter((v): v is number[] => v !== null);
    const group = meanVector(tastes);
    return this.rank(pool, vectors, group, new Map(), now, tastes).slice(0, 10);
  }

  async profile(userId: string): Promise<TasteProfile> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { settings: true, platforms: true },
    });
    if (user === null) fail('NOT_FOUND', 'User not found.');
    return tasteOf(user.settings, user.platforms);
  }

  /** Saves onboarding picks, keeping the user's other settings. */
  async setProfile(userId: string, profile: TasteProfile): Promise<TasteProfile> {
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { settings: true },
    });
    const settings = (user.settings ?? {}) as Record<string, unknown>;
    await this.db.user.update({
      where: { id: userId },
      data: {
        platforms: profile.platforms,
        settings: { ...settings, taste: { genres: profile.genres, languages: profile.languages } },
      },
    });
    await this.forget(userId);
    return profile;
  }

  async feedback(
    userId: string,
    titleKey: string,
    signal: FeedbackSignal,
    on: boolean,
  ): Promise<FeedbackSignal[]> {
    const titleId = await this.catalog.ensure(titleKey);
    if (on) await this.taste.setFeedback(userId, titleId, signal);
    else await this.taste.clearFeedback(userId, titleId, signal);
    await this.forget(userId);
    return this.taste.feedbackOn(userId, titleId);
  }

  async feedbackOn(userId: string, titleKey: string): Promise<FeedbackSignal[]> {
    const row = await this.db.title.findUnique({
      where: { source_externalId: { source: 'tmdb', externalId: toExternal(titleKey) } },
      select: { id: true },
    });
    return row === null ? [] : this.taste.feedbackOn(userId, row.id);
  }

  async reset(userId: string): Promise<number> {
    const count = await this.taste.resetFeedback(userId);
    await this.forget(userId);
    return count;
  }

  // ---- internals ------------------------------------------------------------

  /** Moves the user to a new cache generation, so stale rows are never read again. */
  private async forget(userId: string): Promise<void> {
    await this.kv.increment(`recs:gen:${userId}`, 30 * 24 * 60 * 60);
  }

  /**
   * Cold start: popular titles in the chosen genres and languages join the
   * pool, and their centroid seeds the taste vector. Returns their ids.
   */
  private async seed(profile: TasteProfile, pool: Pool): Promise<string[]> {
    if (!this.catalog.enabled || (profile.genres.length === 0 && profile.languages.length === 0))
      return [];
    const lists = await Promise.allSettled([
      ...profile.genres.slice(0, 4).map((g) => this.catalog.browse('movie', g, 'popular', 1)),
      ...profile.languages.slice(0, 3).map((l) => this.catalog.byLanguage(l)),
    ]);
    const ids: string[] = [];
    for (const r of lists) {
      if (r.status !== 'fulfilled') continue;
      for (const s of r.value.slice(0, SEED_PER_PICK)) {
        const id = toExternal(s.key);
        ids.push(id);
        if (!pool.has(id) && pool.size < MAX_CANDIDATES + 40)
          pool.set(id, { summary: s, because: null });
      }
    }
    return ids;
  }

  /** "More like" the strongest recent likes, plus trending and acclaimed titles. */
  private async candidates(people: TasteSignal[][], region: string): Promise<Pool> {
    const pool: Pool = new Map();
    const add = (list: TitleSummary[], because: string | null) => {
      for (const s of list) {
        const id = toExternal(s.key);
        if (pool.size >= MAX_CANDIDATES) return;
        if (!pool.has(id)) pool.set(id, { summary: s, because });
      }
    };
    if (!this.catalog.enabled) return pool;
    const seeds = new Map<string, string>();
    for (const signals of people) {
      const strongest = [...signals]
        .filter((s) => weightOf(s) >= 0.6)
        .slice(0, 20)
        .sort((a, b) => weightOf(b) - weightOf(a));
      for (const s of strongest.slice(0, SEEDS)) seeds.set(s.externalId, s.name);
    }
    const similar = await Promise.all(
      [...seeds].slice(0, 6).map(async ([id, name]) => ({
        name,
        list: await this.catalog.similar(id.replace(':', '-')),
      })),
    );
    for (const { name, list } of similar) add(list.slice(0, 15), name);
    const base = await Promise.allSettled([
      this.catalog.list('trending', 'movie', region, 1),
      this.catalog.list('trending', 'tv', region, 1),
      this.catalog.list('top_rated', 'movie', region, 1),
      this.catalog.list('popular', 'movie', region, 1),
    ]);
    for (const r of base) if (r.status === 'fulfilled') add(r.value, null);

    // Nothing anyone has seen, disliked or already saved.
    for (const signals of people)
      for (const s of signals)
        if (SEEN.has(s.kind) || NEGATIVE.has(s.kind)) pool.delete(s.externalId);
    return pool;
  }

  /** Embeddings for signal titles and candidates: cached in Postgres, computed on demand. */
  private async vectors(signals: TasteSignal[], pool: Pool): Promise<Map<string, number[]>> {
    const model = this.embedder.model;
    const signalIds = [...new Set(signals.map((s) => s.externalId))];
    const wanted = [...new Set([...signalIds, ...pool.keys()])];
    const have = await this.taste.embeddings(wanted, model);
    const missing = wanted.filter((id) => !have.has(id)).slice(0, EMBED_BUDGET);
    if (missing.length === 0) return have;

    const stored = await this.db.title.findMany({
      where: { externalId: { in: missing } },
      select: { externalId: true, name: true, overview: true, genres: true, metadata: true },
    });
    const texts = new Map<string, string>();
    for (const t of stored) {
      const meta = t.metadata as { cast?: { name: string }[]; directors?: string[] };
      texts.set(
        t.externalId,
        embeddingText({
          name: t.name,
          overview: t.overview,
          genres: t.genres,
          people: [...(meta.directors ?? []), ...(meta.cast ?? []).slice(0, 5).map((c) => c.name)],
        }),
      );
    }
    for (const id of missing) {
      const c = pool.get(id);
      if (!texts.has(id) && c !== undefined)
        texts.set(id, embeddingText({ name: c.summary.name, overview: c.summary.overview }));
    }
    const ids = [...texts.keys()];
    try {
      const out: { externalId: string; vector: number[] }[] = [];
      for (let i = 0; i < ids.length; i += 32) {
        const batch = ids.slice(i, i + 32);
        const vecs = await this.embedder.embed(batch.map((id) => texts.get(id) ?? ''));
        batch.forEach((id, j) => {
          const v = vecs[j];
          if (v !== undefined) out.push({ externalId: id, vector: v });
        });
      }
      // The embedder may have switched models (fallback): store under the one used.
      if (out.length > 0) await this.taste.saveEmbeddings(out, this.embedder.model);
      for (const r of out) have.set(r.externalId, r.vector);
    } catch (error) {
      this.logger.warn({ err: error }, 'Embedding titles failed');
    }
    return have;
  }

  private rank(
    pool: Pool,
    vectors: Map<string, number[]>,
    taste: number[] | null,
    friends: Map<string, number>,
    now: Date,
    members: number[][] = [],
  ): Recommendation[] {
    let candidates: (Candidate & { summary: TitleSummary })[] = [];
    for (const [id, c] of pool) {
      const vector = vectors.get(id);
      if (vector === undefined) continue;
      candidates.push({
        externalId: id,
        vector,
        rating: c.summary.tmdbRating,
        votes: null,
        year: c.summary.year,
        friends: friends.get(id) ?? 0,
        because: c.because,
        summary: c.summary,
      });
    }
    candidates = leastMisery(candidates, members);
    const scored = candidates.map((c) => score(c, taste, now)).sort((a, b) => b.score - a.score);
    return mmr(scored, ROW_SIZE).map((s) => ({ ...s.item.summary, reason: s.reason }));
  }
}

/** Activity taste plus a lighter onboarding seed; either may be missing. */
export function blend(activity: number[] | null, seed: number[] | null): number[] | null {
  if (seed === null) return activity;
  if (activity === null) return seed;
  return normalize(activity.map((x, i) => x + SEED_WEIGHT * (seed[i] ?? 0)));
}
