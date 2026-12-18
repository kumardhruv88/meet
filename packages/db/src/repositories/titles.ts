import type { Db } from '../client.js';
import { isUniqueViolation } from '../errors.js';
import type { Prisma, Title, TitleRating } from '../generated/client.js';

export type TitleType = 'movie' | 'series';

/** One streaming service offering a title in a country. */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- stored as JSON
export type ProviderOffer = {
  id: number;
  name: string;
  logoPath: string | null;
};

// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- stored as JSON
export type CountryAvailability = {
  /** The title's where-to-watch page (JustWatch, via TMDB). */
  link: string | null;
  flatrate: ProviderOffer[];
  free: ProviderOffer[];
  ads: ProviderOffer[];
  rent: ProviderOffer[];
  buy: ProviderOffer[];
};

/** Where to watch, by ISO country code. */
export type Availability = Record<string, CountryAvailability>;

// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- stored as JSON
export type CastMember = {
  name: string;
  character: string | null;
  profilePath: string | null;
};

// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- stored as JSON
export type TitleMetadata = {
  tagline: string | null;
  /** YouTube key of the best trailer. */
  trailerKey: string | null;
  cast: CastMember[];
  directors: string[];
  /** Series only. */
  seasons: number | null;
  /** Content rating in the title's main market, e.g. `PG-13`, `U/A 13+`. */
  certification: string | null;
};

export interface TitleInput {
  externalId: string;
  type: TitleType;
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
  popularity: number;
  metadata: TitleMetadata;
  availability: Availability;
  tmdbRating: number | null;
  tmdbVotes: number | null;
}

export type TitleWithRatings = Title & { ratings: TitleRating | null };

export interface ImdbRatingRow {
  imdbId: string;
  rating: number;
  votes: number;
}

/** Catalog cache (docs/08, docs/19 §6). */
export class TitlesRepository {
  constructor(private readonly db: Db) {}

  find(externalId: string): Promise<TitleWithRatings | null> {
    return this.db.title.findUnique({
      where: { source_externalId: { source: 'tmdb', externalId } },
      include: { ratings: true },
    });
  }

  findById(id: string): Promise<TitleWithRatings | null> {
    return this.db.title.findUnique({ where: { id }, include: { ratings: true } });
  }

  /** Inserts or refreshes a title from TMDB, with its TMDB score. */
  async upsert(input: TitleInput, now = new Date()): Promise<TitleWithRatings> {
    const { tmdbRating, tmdbVotes, externalId, ...fields } = input;
    const data = {
      ...fields,
      // An IMDb id another TMDB entry already claimed (TMDB duplicates) is dropped.
      imdbId: input.imdbId,
      metadata: input.metadata as Prisma.InputJsonValue,
      availability: input.availability as Prisma.InputJsonValue,
      refreshedAt: now,
    };
    const ratings = { tmdbRating, tmdbVotes };
    try {
      return await this.write(externalId, data, ratings);
    } catch (error) {
      // The only other unique key is the upsert's own, so this is the IMDb id.
      if (input.imdbId === null || !isUniqueViolation(error)) throw error;
      return this.write(externalId, { ...data, imdbId: null }, ratings);
    }
  }

  private write(
    externalId: string,
    data: Omit<Prisma.TitleCreateInput, 'externalId' | 'source'>,
    ratings: { tmdbRating: number | null; tmdbVotes: number | null },
  ): Promise<TitleWithRatings> {
    return this.db.title.upsert({
      where: { source_externalId: { source: 'tmdb', externalId } },
      create: { ...data, source: 'tmdb', externalId, ratings: { create: ratings } },
      update: {
        ...data,
        ratings: { upsert: { create: ratings, update: ratings } },
      },
      include: { ratings: true },
    });
  }

  /** Rotten Tomatoes, Metacritic and (when newer than the dump) IMDb from OMDb. */
  async setOmdbRatings(
    titleId: string,
    r: { rtScore: number | null; metacritic: number | null },
    now = new Date(),
  ): Promise<void> {
    const data = { rtScore: r.rtScore, metacritic: r.metacritic, omdbFetchedAt: now };
    await this.db.titleRating.upsert({
      where: { titleId },
      create: { titleId, ...data },
      update: data,
    });
  }

  /**
   * Applies a batch of rows from the IMDb ratings dataset to the titles we
   * have, in one statement. Rows for titles we don't hold are ignored.
   * Returns how many titles were updated.
   */
  async applyImdbRatings(rows: readonly ImdbRatingRow[], now = new Date()): Promise<number> {
    if (rows.length === 0) return 0;
    // One JSON parameter: array parameters bind differently across drivers (pg vs PGlite).
    const batch = JSON.stringify(
      rows.map((r) => ({ imdb_id: r.imdbId, rating: r.rating, votes: r.votes })),
    );
    return this.db.$executeRaw`
      INSERT INTO title_ratings (title_id, imdb_rating, imdb_votes, imdb_updated_at, updated_at)
      SELECT t.id, v.rating, v.votes, ${now}, ${now}
      FROM jsonb_to_recordset(${batch}::jsonb) AS v(imdb_id text, rating numeric, votes int)
      JOIN titles t ON t.imdb_id = v.imdb_id
      ON CONFLICT (title_id) DO UPDATE
        SET imdb_rating = EXCLUDED.imdb_rating,
            imdb_votes = EXCLUDED.imdb_votes,
            imdb_updated_at = EXCLUDED.imdb_updated_at,
            updated_at = EXCLUDED.updated_at`;
  }

  /** Every IMDb id in the catalog (the loader skips dataset rows we don't need). */
  async imdbIds(): Promise<Set<string>> {
    const rows = await this.db.title.findMany({
      where: { imdbId: { not: null } },
      select: { imdbId: true },
    });
    return new Set(rows.flatMap((r) => (r.imdbId === null ? [] : [r.imdbId])));
  }

  /** Most popular titles whose OMDb scores are missing or older than `olderThan`. */
  async needingOmdb(olderThan: Date, limit: number): Promise<{ id: string; imdbId: string }[]> {
    const rows = await this.db.title.findMany({
      where: {
        imdbId: { not: null },
        OR: [
          { ratings: null },
          { ratings: { omdbFetchedAt: null } },
          { ratings: { omdbFetchedAt: { lt: olderThan } } },
        ],
      },
      orderBy: { popularity: 'desc' },
      take: limit,
      select: { id: true, imdbId: true },
    });
    return rows.flatMap((r) => (r.imdbId === null ? [] : [{ id: r.id, imdbId: r.imdbId }]));
  }
}
