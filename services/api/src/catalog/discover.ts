import type { TitleSummary } from './tmdb.js';

/** Moods for "Pick for tonight" and the TMDB genres they map to (movie ids / tv ids). */
export const MOODS = {
  laugh: { movie: '35', tv: '35' },
  thrill: { movie: '53|80', tv: '80|9648' },
  feel: { movie: '18|10749', tv: '18' },
  wonder: { movie: '878|14', tv: '10765' },
  action: { movie: '28|12', tv: '10759' },
  scare: { movie: '27', tv: '9648' },
  family: { movie: '10751|16', tv: '10751|16' },
  learn: { movie: '99|36', tv: '99' },
} as const;
export type Mood = keyof typeof MOODS;
export const MOOD_KEYS = Object.keys(MOODS) as [Mood, ...Mood[]];

/** Browseable genres (TMDB movie ids; series use the tv equivalents). */
export const GENRES = {
  action: { movie: '28', tv: '10759' },
  comedy: { movie: '35', tv: '35' },
  drama: { movie: '18', tv: '18' },
  thriller: { movie: '53', tv: '80' },
  horror: { movie: '27', tv: '9648' },
  romance: { movie: '10749', tv: '10766' },
  scifi: { movie: '878', tv: '10765' },
  animation: { movie: '16', tv: '16' },
  family: { movie: '10751', tv: '10751' },
  documentary: { movie: '99', tv: '99' },
  crime: { movie: '80', tv: '80' },
  mystery: { movie: '9648', tv: '9648' },
} as const;
export type Genre = keyof typeof GENRES;
export const GENRE_KEYS = Object.keys(GENRES) as [Genre, ...Genre[]];

export interface DiscoverRow {
  id: string;
  results: TitleSummary[];
}

/** First few distinct titles that have a backdrop: the home hero carousel. */
export function heroFrom(titles: readonly TitleSummary[], count = 5): TitleSummary[] {
  const seen = new Set<string>();
  const out: TitleSummary[] = [];
  for (const t of titles) {
    if (t.backdropPath === null || t.overview === '' || seen.has(t.key)) continue;
    seen.add(t.key);
    out.push(t);
    if (out.length === count) break;
  }
  return out;
}

/** `count` items chosen at random (Fisher–Yates on a copy); `random` is injectable for tests. */
export function sample<T>(items: readonly T[], count: number, random = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy.slice(0, count);
}

/** TMDB discover params for a mood pick: well-rated, well-known, within the runtime. */
export function pickParams(
  mood: Mood,
  type: 'movie' | 'tv',
  maxRuntime: number | null,
  page: number,
): Record<string, string> {
  return {
    with_genres: MOODS[mood][type],
    sort_by: 'popularity.desc',
    'vote_average.gte': '6.5',
    'vote_count.gte': type === 'movie' ? '500' : '200',
    page: String(page),
    ...(maxRuntime === null ? {} : { 'with_runtime.lte': String(maxRuntime) }),
  };
}
