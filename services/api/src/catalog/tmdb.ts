import type {
  Availability,
  CountryAvailability,
  ProviderOffer,
  TitleInput,
  TitleType,
} from '@watchalong/db';
import type { FetchFn } from '../auth/oauth.js';
import { TokenBucket } from '../common/token-bucket.js';
import type { KeyValueStore } from '../kv.js';

/**
 * TMDB client (docs/19 §2): the catalog's source for titles, art, cast,
 * trailers and where-to-watch (JustWatch data). Rate-limited below TMDB's
 * ceiling and cached in KV so the same lists are not fetched twice an hour.
 */

const BASE = 'https://api.themoviedb.org/3';
export const LIST_CACHE_SECONDS = 60 * 60;

/** A title as lists and search show it. */
export interface TitleSummary {
  /** Route key: `movie-603`, `tv-1399`. */
  key: string;
  type: TitleType;
  name: string;
  year: number | null;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  tmdbRating: number | null;
  popularity: number;
}

export type ListKind = 'trending' | 'popular' | 'top_rated' | 'now_playing' | 'upcoming' | 'on_air';

export class TmdbError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'TmdbError';
  }
}

// ---- TMDB response shapes (only what we read) ----------------------------------

interface TmdbListItem {
  id?: number;
  media_type?: string;
  title?: string;
  name?: string;
  overview?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
  adult?: boolean;
}

interface TmdbProvider {
  provider_id?: number;
  provider_name?: string;
  logo_path?: string | null;
}

interface TmdbDetails extends TmdbListItem {
  original_title?: string;
  original_name?: string;
  tagline?: string | null;
  runtime?: number | null;
  episode_run_time?: number[];
  number_of_seasons?: number;
  genres?: { name?: string }[];
  spoken_languages?: { iso_639_1?: string }[];
  original_language?: string;
  external_ids?: { imdb_id?: string | null };
  imdb_id?: string | null;
  videos?: { results?: { key?: string; site?: string; type?: string; official?: boolean }[] };
  credits?: {
    cast?: { name?: string; character?: string; profile_path?: string | null; order?: number }[];
    crew?: { name?: string; job?: string }[];
  };
  created_by?: { name?: string }[];
  'watch/providers'?: {
    results?: Record<
      string,
      {
        link?: string;
        flatrate?: TmdbProvider[];
        free?: TmdbProvider[];
        ads?: TmdbProvider[];
        rent?: TmdbProvider[];
        buy?: TmdbProvider[];
      }
    >;
  };
  release_dates?: {
    results?: { iso_3166_1?: string; release_dates?: { certification?: string }[] }[];
  };
  content_ratings?: { results?: { iso_3166_1?: string; rating?: string }[] };
}

// ---- mapping -------------------------------------------------------------------

const yearOf = (date: string | undefined): number | null => {
  const y = Number(date?.slice(0, 4));
  return Number.isInteger(y) && y > 1870 && y < 2200 ? y : null;
};
const imagePath = (p: string | null | undefined): string | null =>
  typeof p === 'string' && /^\/[\w.-]+$/.test(p) ? p : null;
const score = (v: number | undefined, votes: number | undefined): number | null =>
  v === undefined || votes === undefined || votes === 0 ? null : Math.round(v * 10) / 10;

/** `movie-603` ↔ TMDB type and id. */
export function parseTitleKey(key: string): { tmdbType: 'movie' | 'tv'; id: number } | null {
  const m = /^(movie|tv)-(\d{1,10})$/.exec(key);
  if (m === null) return null;
  return { tmdbType: m[1] as 'movie' | 'tv', id: Number(m[2]) };
}

export const externalIdOf = (tmdbType: 'movie' | 'tv', id: number) => `${tmdbType}:${String(id)}`;
export const keyOfExternal = (externalId: string) => externalId.replace(':', '-');

export function toSummary(item: TmdbListItem, fallbackType?: 'movie' | 'tv'): TitleSummary | null {
  const tmdbType = item.media_type ?? fallbackType;
  if ((tmdbType !== 'movie' && tmdbType !== 'tv') || item.id === undefined || item.adult === true)
    return null;
  const name = (tmdbType === 'movie' ? item.title : item.name)?.trim();
  if (name === undefined || name === '') return null;
  return {
    key: `${tmdbType}-${String(item.id)}`,
    type: tmdbType === 'movie' ? 'movie' : 'series',
    name,
    year: yearOf(tmdbType === 'movie' ? item.release_date : item.first_air_date),
    overview: item.overview ?? '',
    posterPath: imagePath(item.poster_path),
    backdropPath: imagePath(item.backdrop_path),
    tmdbRating: score(item.vote_average, item.vote_count),
    popularity: item.popularity ?? 0,
  };
}

const offers = (list: TmdbProvider[] | undefined): ProviderOffer[] =>
  (list ?? []).flatMap((p) =>
    p.provider_id === undefined || p.provider_name === undefined
      ? []
      : [{ id: p.provider_id, name: p.provider_name, logoPath: imagePath(p.logo_path) }],
  );

function availabilityOf(d: TmdbDetails): Availability {
  const out: Availability = {};
  for (const [country, entry] of Object.entries(d['watch/providers']?.results ?? {})) {
    if (!/^[A-Z]{2}$/.test(country)) continue;
    const a: CountryAvailability = {
      link: entry.link?.startsWith('https://') === true ? entry.link : null,
      flatrate: offers(entry.flatrate),
      free: offers(entry.free),
      ads: offers(entry.ads),
      rent: offers(entry.rent),
      buy: offers(entry.buy),
    };
    out[country] = a;
  }
  return out;
}

/** Certification for the first of these markets that has one. */
function certificationOf(d: TmdbDetails, markets: readonly string[]): string | null {
  for (const market of markets) {
    const movie = d.release_dates?.results
      ?.find((r) => r.iso_3166_1 === market)
      ?.release_dates?.find((r) => (r.certification ?? '') !== '')?.certification;
    const tv = d.content_ratings?.results?.find((r) => r.iso_3166_1 === market)?.rating;
    const found = movie ?? tv;
    if (found !== undefined && found !== '') return found.slice(0, 20);
  }
  return null;
}

export function toTitleInput(d: TmdbDetails, tmdbType: 'movie' | 'tv'): TitleInput | null {
  const summary = toSummary(d, tmdbType);
  if (summary === null || d.id === undefined) return null;
  const videos = (d.videos?.results ?? []).filter(
    (v) => v.site === 'YouTube' && v.key !== undefined,
  );
  const trailer =
    videos.find((v) => v.type === 'Trailer' && v.official === true) ??
    videos.find((v) => v.type === 'Trailer') ??
    videos.find((v) => v.type === 'Teaser');
  const imdb = d.external_ids?.imdb_id ?? d.imdb_id ?? null;
  const cast = [...(d.credits?.cast ?? [])]
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99))
    .slice(0, 12)
    .flatMap((c) =>
      c.name === undefined
        ? []
        : [
            {
              name: c.name,
              character: c.character ?? null,
              profilePath: imagePath(c.profile_path),
            },
          ],
    );
  const directors =
    tmdbType === 'movie'
      ? (d.credits?.crew ?? []).filter((c) => c.job === 'Director').flatMap((c) => c.name ?? [])
      : (d.created_by ?? []).flatMap((c) => c.name ?? []);
  const languages = (d.spoken_languages ?? []).flatMap((l) => l.iso_639_1 ?? []);
  const runtime = tmdbType === 'movie' ? d.runtime : d.episode_run_time?.[0];

  return {
    externalId: externalIdOf(tmdbType, d.id),
    type: summary.type,
    name: summary.name,
    originalName: (tmdbType === 'movie' ? d.original_title : d.original_name) ?? null,
    year: summary.year,
    overview: summary.overview,
    posterPath: summary.posterPath,
    backdropPath: summary.backdropPath,
    runtime: runtime !== undefined && runtime !== null && runtime > 0 ? runtime : null,
    genres: (d.genres ?? []).flatMap((g) => g.name ?? []),
    languages:
      languages.length > 0
        ? languages
        : d.original_language === undefined
          ? []
          : [d.original_language],
    imdbId: imdb !== null && /^tt\d{5,10}$/.test(imdb) ? imdb : null,
    popularity: summary.popularity,
    metadata: {
      tagline: d.tagline === undefined || d.tagline === '' ? null : d.tagline,
      trailerKey: trailer?.key ?? null,
      cast,
      directors: directors.slice(0, 3),
      seasons: tmdbType === 'tv' ? (d.number_of_seasons ?? null) : null,
      certification: certificationOf(d, ['IN', 'US', 'GB']),
    },
    availability: availabilityOf(d),
    tmdbRating: summary.tmdbRating,
    tmdbVotes: d.vote_count ?? null,
  };
}

// ---- client --------------------------------------------------------------------

export class TmdbClient {
  readonly #bucket: TokenBucket;

  constructor(
    private readonly apiKey: string | undefined,
    private readonly kv: KeyValueStore,
    private readonly fetchFn: FetchFn = globalThis.fetch,
    bucket?: TokenBucket,
  ) {
    // TMDB allows about 50 requests a second; stay well under it.
    this.#bucket = bucket ?? new TokenBucket(20, 20);
  }

  get enabled(): boolean {
    return this.apiKey !== undefined;
  }

  /** GET with the key (v3 key as a param, v4 read token as a bearer), cached in KV. */
  private async get<T>(path: string, params: Record<string, string>, ttl: number): Promise<T> {
    const key = this.apiKey;
    if (key === undefined) throw new TmdbError(503, 'TMDB is not configured');
    const query = new URLSearchParams(params);
    const cacheKey = `tmdb:${path}?${query.toString()}`;
    const cached = await this.kv.get(cacheKey);
    if (cached !== null) return JSON.parse(cached) as T;

    const bearer = key.length > 40;
    if (!bearer) query.set('api_key', key);
    await this.#bucket.take();
    const res = await this.fetchFn(`${BASE}${path}?${query.toString()}`, {
      headers: bearer
        ? { authorization: `Bearer ${key}`, accept: 'application/json' }
        : { accept: 'application/json' },
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) throw new TmdbError(res.status, `TMDB answered ${String(res.status)}`);
    const body = (await res.json()) as T;
    await this.kv.set(cacheKey, JSON.stringify(body), ttl);
    return body;
  }

  async search(q: string, page = 1, language = 'en-US'): Promise<TitleSummary[]> {
    const body = await this.get<{ results?: TmdbListItem[] }>(
      '/search/multi',
      { query: q, page: String(page), include_adult: 'false', language },
      LIST_CACHE_SECONDS,
    );
    return (body.results ?? []).flatMap((r) => toSummary(r) ?? []);
  }

  async list(
    kind: ListKind,
    type: 'movie' | 'tv',
    region: string,
    page = 1,
    language = 'en-US',
  ): Promise<TitleSummary[]> {
    const path =
      kind === 'trending'
        ? `/trending/${type}/week`
        : kind === 'on_air'
          ? '/tv/on_the_air'
          : `/${type}/${kind}`;
    const body = await this.get<{ results?: TmdbListItem[] }>(
      path,
      { page: String(page), region, language },
      LIST_CACHE_SECONDS,
    );
    return (body.results ?? []).flatMap((r) => toSummary(r, type) ?? []);
  }

  /** TMDB's filtered browse (`/discover/{type}`): genres, runtime, rating floors, region. */
  async discover(
    type: 'movie' | 'tv',
    params: Record<string, string>,
    language = 'en-US',
  ): Promise<TitleSummary[]> {
    const body = await this.get<{ results?: TmdbListItem[] }>(
      `/discover/${type}`,
      { include_adult: 'false', language, ...params },
      LIST_CACHE_SECONDS,
    );
    return (body.results ?? []).flatMap((r) => toSummary(r, type) ?? []);
  }

  /** TMDB's "more like this" for one title. */
  async recommendations(
    type: 'movie' | 'tv',
    id: number,
    language = 'en-US',
  ): Promise<TitleSummary[]> {
    const body = await this.get<{ results?: TmdbListItem[] }>(
      `/${type}/${String(id)}/recommendations`,
      { language, page: '1' },
      LIST_CACHE_SECONDS,
    );
    return (body.results ?? []).flatMap((r) => toSummary(r, type) ?? []);
  }

  /** Full details with everything the title page needs, in one request. */
  async details(
    tmdbType: 'movie' | 'tv',
    id: number,
    language = 'en-US',
  ): Promise<TitleInput | null> {
    const extra =
      tmdbType === 'movie'
        ? 'external_ids,videos,credits,watch/providers,release_dates'
        : 'external_ids,videos,credits,watch/providers,content_ratings';
    try {
      const body = await this.get<TmdbDetails>(
        `/${tmdbType}/${String(id)}`,
        { append_to_response: extra, language },
        // The title row is the long-lived cache; this only absorbs bursts.
        10 * 60,
      );
      return toTitleInput(body, tmdbType);
    } catch (error) {
      if (error instanceof TmdbError && error.status === 404) return null;
      throw error;
    }
  }
}
