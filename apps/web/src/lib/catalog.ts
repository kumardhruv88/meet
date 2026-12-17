/**
 * Catalog types (mirroring `/v1/catalog/*`) and small helpers for TMDB art.
 * TMDB serves sized variants; asking for the right size keeps pages light.
 */

export interface TitleSummary {
  key: string;
  type: 'movie' | 'series';
  name: string;
  year: number | null;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  tmdbRating: number | null;
  popularity: number;
}

export interface ProviderOffer {
  id: number;
  name: string;
  logoPath: string | null;
}

export interface Score {
  value: number;
  votes: number | null;
}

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
  cast: { name: string; character: string | null; profilePath: string | null }[];
  directors: string[];
  seasons: number | null;
  certification: string | null;
  ratings: {
    imdb: Score | null;
    rottenTomatoes: number | null;
    metacritic: number | null;
    tmdb: Score | null;
  };
  watch: {
    region: string;
    link: string | null;
    flatrate: ProviderOffer[];
    free: ProviderOffer[];
    ads: ProviderOffer[];
    rent: ProviderOffer[];
    buy: ProviderOffer[];
  } | null;
}

export type ImageSize = 'w92' | 'w185' | 'w342' | 'w500' | 'w780' | 'w1280' | 'original';

export function tmdbImage(path: string | null, size: ImageSize): string | null {
  return path === null ? null : `https://image.tmdb.org/t/p/${size}${path}`;
}

/** The viewer's country for where-to-watch (`en-IN` → `IN`), India by default. */
export function viewerRegion(): string {
  if (typeof navigator === 'undefined') return 'IN';
  for (const tag of navigator.languages) {
    const region = /-([A-Z]{2})$/i.exec(tag)?.[1];
    if (region !== undefined) return region.toUpperCase();
  }
  return 'IN';
}

/** `2100000` → `2.1M`, `610000` → `610K`. */
export function compactCount(n: number, locale = 'en'): string {
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

/** `136` → `2h 16m`. */
export function runtimeLabel(minutes: number | null): string | null {
  if (minutes === null || minutes <= 0) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${String(m)}m` : m === 0 ? `${String(h)}h` : `${String(h)}h ${String(m)}m`;
}
