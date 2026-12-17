import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Env } from '@watchalong/config';
import {
  TitlesRepository,
  type CountryAvailability,
  type Db,
  type TitleMetadata,
  type TitleWithRatings,
} from '@watchalong/db';
import type { FetchFn } from '../auth/oauth.js';
import { fail } from '../common/http.js';
import type { KeyValueStore } from '../kv.js';
import { DB, ENV, FETCH, KV } from '../tokens.js';
import { loadImdbRatings } from './imdb-dataset.js';
import { OmdbClient } from './omdb.js';
import {
  externalIdOf,
  keyOfExternal,
  parseTitleKey,
  TmdbClient,
  type ListKind,
  type TitleSummary,
} from './tmdb.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Title details are refetched from TMDB after a day (docs/19 §2). */
const DETAILS_TTL_MS = DAY_MS;
/** Rotten Tomatoes and Metacritic change slowly: refreshed weekly. */
const OMDB_TTL_MS = 7 * DAY_MS;
/** A first view waits this long for OMDb, then shows what it has. */
const OMDB_WAIT_MS = 2_500;
const NIGHTLY_CHECK_MS = 60 * 60 * 1000;
const NIGHTLY_OMDB_BATCH = 200;

export interface Score {
  value: number;
  votes: number | null;
}

export interface WhereToWatch extends CountryAvailability {
  region: string;
}

/** What the title page shows (docs/19 §5). */
export interface TitleView {
  key: string;
  type: 'movie' | 'series';
  name: string;
  originalName: string | null;
  year: number | null;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  runtime: number | null;
  genres: string[];
  languages: string[];
  imdbId: string | null;
  tagline: string | null;
  trailerKey: string | null;
  cast: TitleMetadata['cast'];
  directors: string[];
  seasons: number | null;
  certification: string | null;
  ratings: {
    imdb: Score | null;
    rottenTomatoes: number | null;
    metacritic: number | null;
    tmdb: Score | null;
  };
  watch: WhereToWatch | null;
}

const decimal = (d: { toNumber(): number } | null | undefined) =>
  d === null || d === undefined ? null : d.toNumber();

export function toView(t: TitleWithRatings, region: string): TitleView {
  const meta = t.metadata as unknown as Partial<TitleMetadata>;
  const availability = t.availability as unknown as Record<string, CountryAvailability | undefined>;
  const here = availability[region];
  const imdb = decimal(t.ratings?.imdbRating);
  const tmdb = decimal(t.ratings?.tmdbRating);
  return {
    key: keyOfExternal(t.externalId),
    type: t.type === 'series' ? 'series' : 'movie',
    name: t.name,
    originalName: t.originalName !== t.name ? t.originalName : null,
    year: t.year,
    overview: t.overview,
    posterPath: t.posterPath,
    backdropPath: t.backdropPath,
    runtime: t.runtime,
    genres: t.genres,
    languages: t.languages,
    imdbId: t.imdbId,
    tagline: meta.tagline ?? null,
    trailerKey: meta.trailerKey ?? null,
    cast: meta.cast ?? [],
    directors: meta.directors ?? [],
    seasons: meta.seasons ?? null,
    certification: meta.certification ?? null,
    ratings: {
      imdb: imdb === null ? null : { value: imdb, votes: t.ratings?.imdbVotes ?? null },
      rottenTomatoes: t.ratings?.rtScore ?? null,
      metacritic: t.ratings?.metacritic ?? null,
      tmdb: tmdb === null ? null : { value: tmdb, votes: t.ratings?.tmdbVotes ?? null },
    },
    watch: here === undefined ? null : { region, ...here },
  };
}

/**
 * The catalog (docs/19): TMDB-backed search and lists, title pages cached in
 * Postgres, and ratings from IMDb (nightly dataset) and OMDb (lazy, weekly).
 */
@Injectable()
export class CatalogService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Catalog');
  readonly titles: TitlesRepository;
  readonly tmdb: TmdbClient;
  readonly omdb: OmdbClient;
  private readonly inFlight = new Map<string, Promise<TitleWithRatings | null>>();
  private nightly: NodeJS.Timeout | undefined;

  constructor(
    @Inject(DB) db: Db,
    @Inject(KV) private readonly kv: KeyValueStore,
    @Inject(ENV) private readonly env: Env,
    @Inject(FETCH) private readonly fetchFn: FetchFn,
  ) {
    this.titles = new TitlesRepository(db);
    this.tmdb = new TmdbClient(env.TMDB_API_KEY, kv, fetchFn);
    this.omdb = new OmdbClient(env.OMDB_API_KEY, kv, fetchFn);
  }

  onModuleInit(): void {
    if (this.env.NODE_ENV === 'test') return;
    this.nightly = setInterval(() => void this.runNightly(), NIGHTLY_CHECK_MS);
    this.nightly.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.nightly);
  }

  private requireTmdb(): void {
    if (!this.tmdb.enabled) fail('UNAVAILABLE', 'The catalog is not set up yet (TMDB_API_KEY).');
  }

  search(q: string, page: number): Promise<TitleSummary[]> {
    this.requireTmdb();
    return this.upstream(() => this.tmdb.search(q, page));
  }

  list(
    kind: ListKind,
    type: 'movie' | 'tv',
    region: string,
    page: number,
  ): Promise<TitleSummary[]> {
    this.requireTmdb();
    return this.upstream(() => this.tmdb.list(kind, type, region, page));
  }

  /** A title page: cached row, refreshed from TMDB after a day, with ratings. */
  async title(key: string, region: string, now = new Date()): Promise<TitleView> {
    const parsed = parseTitleKey(key);
    if (parsed === null) fail('NOT_FOUND', 'No such title.');
    const externalId = externalIdOf(parsed.tmdbType, parsed.id);
    let row = await this.titles.find(externalId);
    if (row === null || now.getTime() - row.refreshedAt.getTime() > DETAILS_TTL_MS) {
      if (!this.tmdb.enabled && row === null) this.requireTmdb();
      if (this.tmdb.enabled) row = (await this.refresh(parsed.tmdbType, parsed.id, row)) ?? null;
    }
    if (row === null) fail('NOT_FOUND', 'No such title.');
    row = await this.withOmdb(row, now);
    return toView(row, region);
  }

  /** The stored title id for a key, fetching it from TMDB the first time (for watchlists). */
  async ensure(key: string): Promise<string> {
    const parsed = parseTitleKey(key);
    if (parsed === null) fail('NOT_FOUND', 'No such title.');
    const found = await this.titles.find(externalIdOf(parsed.tmdbType, parsed.id));
    if (found !== null) return found.id;
    this.requireTmdb();
    const row = await this.refresh(parsed.tmdbType, parsed.id, null);
    if (row === null) fail('NOT_FOUND', 'No such title.');
    return row.id;
  }

  /** One TMDB fetch per title at a time; a stale row is better than an error. */
  private refresh(
    tmdbType: 'movie' | 'tv',
    id: number,
    stale: TitleWithRatings | null,
  ): Promise<TitleWithRatings | null> {
    const key = externalIdOf(tmdbType, id);
    let pending = this.inFlight.get(key);
    if (pending === undefined) {
      pending = (async () => {
        try {
          const input = await this.tmdb.details(tmdbType, id);
          return input === null ? null : await this.titles.upsert(input);
        } catch (error) {
          if (stale !== null) return stale;
          this.logger.warn({ err: error }, 'TMDB details failed');
          fail('UNAVAILABLE', 'The catalog could not be reached. Try again in a moment.');
        } finally {
          this.inFlight.delete(key);
        }
      })();
      this.inFlight.set(key, pending);
    }
    return pending;
  }

  /** Lazily adds Rotten Tomatoes and Metacritic, waiting briefly on a first view. */
  private async withOmdb(row: TitleWithRatings, now: Date): Promise<TitleWithRatings> {
    const fetchedAt = row.ratings?.omdbFetchedAt?.getTime() ?? 0;
    if (row.imdbId === null || !this.omdb.enabled || now.getTime() - fetchedAt < OMDB_TTL_MS)
      return row;
    const imdbId = row.imdbId;
    const work = (async () => {
      const scores = await this.omdb.ratings(imdbId);
      if (scores === null) return null;
      await this.titles.setOmdbRatings(row.id, scores, now);
      return this.titles.findById(row.id);
    })().catch(() => null);
    const timeout = new Promise<null>((resolve) => {
      setTimeout(() => {
        resolve(null);
      }, OMDB_WAIT_MS).unref();
    });
    return (await Promise.race([work, timeout])) ?? row;
  }

  private async upstream<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      this.logger.warn({ err: error }, 'TMDB request failed');
      fail('UNAVAILABLE', 'The catalog could not be reached. Try again in a moment.');
    }
  }

  /**
   * Once a day across all instances: IMDb ratings from the dataset, then
   * OMDb scores for the most popular titles that are due.
   */
  async runNightly(now = new Date()): Promise<{ imdb: number; omdb: number } | null> {
    const lock = await this.kv.increment('catalog:nightly', 23 * 60 * 60);
    if (lock !== 1) return null;
    let imdb = 0;
    let omdb = 0;
    try {
      imdb = (await loadImdbRatings({ fetchFn: this.fetchFn, titles: this.titles })).updated;
    } catch (error) {
      this.logger.warn({ err: error }, 'IMDb ratings load failed');
    }
    if (this.omdb.enabled) {
      const due = await this.titles.needingOmdb(
        new Date(now.getTime() - OMDB_TTL_MS),
        NIGHTLY_OMDB_BATCH,
      );
      for (const t of due) {
        const scores = await this.omdb.ratings(t.imdbId);
        if (scores === null) continue;
        await this.titles.setOmdbRatings(t.id, scores, now);
        omdb++;
      }
    }
    this.logger.log(`Nightly ratings: ${String(imdb)} from IMDb, ${String(omdb)} from OMDb`);
    return { imdb, omdb };
  }
}
