import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '../testing.js';
import { TitlesRepository, type TitleInput } from './titles.js';

let t: TestDb;
let titles: TitlesRepository;

beforeAll(async () => {
  t = await createTestDb();
  titles = new TitlesRepository(t.db);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
});

const movie = (externalId: string, imdbId: string | null, popularity = 10): TitleInput => ({
  externalId,
  type: 'movie',
  name: `Film ${externalId}`,
  originalName: null,
  year: 1999,
  overview: 'A hacker learns the truth.',
  posterPath: '/p.jpg',
  backdropPath: null,
  runtime: 136,
  genres: ['Action'],
  languages: ['en'],
  imdbId,
  popularity,
  metadata: {
    tagline: null,
    trailerKey: 'abc',
    cast: [],
    directors: [],
    seasons: null,
    certification: null,
  },
  availability: {},
  tmdbRating: 8.2,
  tmdbVotes: 25_000,
});

describe('TitlesRepository', () => {
  it('upserts titles, applies the IMDb dataset and tracks OMDb freshness', async () => {
    const a = await titles.upsert(movie('movie:603', 'tt0133093', 50));
    await titles.upsert(movie('movie:604', 'tt0234215', 20));
    // A TMDB duplicate claiming the same IMDb id keeps its row without the id.
    const dup = await titles.upsert(movie('movie:999', 'tt0133093'));
    expect(dup.imdbId).toBeNull();
    expect(a.ratings?.tmdbRating?.toNumber()).toBe(8.2);

    expect(await titles.imdbIds()).toEqual(new Set(['tt0133093', 'tt0234215']));
    const updated = await titles.applyImdbRatings([
      { imdbId: 'tt0133093', rating: 8.7, votes: 2_100_000 },
      { imdbId: 'tt9999999', rating: 5, votes: 10 },
    ]);
    expect(updated).toBe(1);
    expect(await titles.applyImdbRatings([])).toBe(0);
    const found = await titles.find('movie:603');
    expect(found?.ratings?.imdbRating?.toNumber()).toBe(8.7);
    expect(found?.ratings?.imdbVotes).toBe(2_100_000);

    const week = new Date(Date.now() - 7 * 86_400_000);
    expect((await titles.needingOmdb(week, 5)).map((r) => r.imdbId)).toEqual([
      'tt0133093',
      'tt0234215',
    ]);
    await titles.setOmdbRatings(a.id, { rtScore: 83, metacritic: 73 });
    expect((await titles.needingOmdb(week, 5)).map((r) => r.imdbId)).toEqual(['tt0234215']);
    const after = await titles.findById(a.id);
    expect(after?.ratings).toMatchObject({ rtScore: 83, metacritic: 73 });
    // Refreshing from TMDB keeps the other sources' scores.
    await titles.upsert({ ...movie('movie:603', 'tt0133093'), tmdbRating: 8.3 });
    expect((await titles.find('movie:603'))?.ratings).toMatchObject({ rtScore: 83 });
  });
});
