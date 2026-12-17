import { describe, expect, it, vi } from 'vitest';
import { TokenBucket } from '../common/token-bucket.js';
import { memoryStore } from '../kv.js';
import { parseTitleKey, TmdbClient, TmdbError } from './tmdb.js';

export const MATRIX = {
  id: 603,
  title: 'The Matrix',
  original_title: 'The Matrix',
  overview: 'A hacker learns the truth.',
  release_date: '1999-03-31',
  poster_path: '/matrix.jpg',
  backdrop_path: '/matrix-bg.jpg',
  vote_average: 8.217,
  vote_count: 25_000,
  popularity: 80.5,
  runtime: 136,
  tagline: 'Welcome to the Real World.',
  genres: [{ name: 'Action' }, { name: 'Science Fiction' }],
  spoken_languages: [{ iso_639_1: 'en' }],
  external_ids: { imdb_id: 'tt0133093' },
  videos: {
    results: [
      { key: 'teaser1', site: 'YouTube', type: 'Teaser' },
      { key: 'vKQi3bBA1y8', site: 'YouTube', type: 'Trailer', official: true },
    ],
  },
  credits: {
    cast: [
      { name: 'Laurence Fishburne', character: 'Morpheus', order: 1, profile_path: '/lf.jpg' },
      { name: 'Keanu Reeves', character: 'Neo', order: 0, profile_path: '/kr.jpg' },
    ],
    crew: [
      { name: 'Lana Wachowski', job: 'Director' },
      { name: 'Someone', job: 'Editor' },
    ],
  },
  'watch/providers': {
    results: {
      IN: {
        link: 'https://www.themoviedb.org/movie/603/watch?locale=IN',
        flatrate: [{ provider_id: 8, provider_name: 'Netflix', logo_path: '/nf.jpg' }],
        rent: [{ provider_id: 2, provider_name: 'Apple TV', logo_path: '/a.jpg' }],
      },
      bad: { flatrate: [] },
    },
  },
  release_dates: {
    results: [{ iso_3166_1: 'US', release_dates: [{ certification: '' }, { certification: 'R' }] }],
  },
};

function fakeFetch() {
  return vi.fn((url: string | URL | Request, _init?: RequestInit) => {
    const href = url instanceof Request ? url.url : url.toString();
    if (href.includes('/movie/603?')) return Promise.resolve(Response.json(MATRIX));
    if (href.includes('/movie/1?')) return Promise.resolve(new Response('{}', { status: 404 }));
    if (href.includes('/search/multi'))
      return Promise.resolve(
        Response.json({
          results: [
            { ...MATRIX, media_type: 'movie' },
            { id: 1399, media_type: 'tv', name: 'Game of Thrones', first_air_date: '2011-04-17' },
            { id: 5, media_type: 'person', name: 'Keanu Reeves' },
          ],
        }),
      );
    if (href.includes('/trending/tv/week'))
      return Promise.resolve(Response.json({ results: [{ id: 1399, name: 'Game of Thrones' }] }));
    return Promise.resolve(new Response('', { status: 500 }));
  });
}

const fastBucket = () => new TokenBucket(100, 100);

describe('TmdbClient', () => {
  it('maps details into a title with cast, trailer, ratings and where to watch', async () => {
    const tmdb = new TmdbClient('k'.repeat(32), memoryStore(), fakeFetch(), fastBucket());
    const title = await tmdb.details('movie', 603);
    expect(title).toMatchObject({
      externalId: 'movie:603',
      type: 'movie',
      name: 'The Matrix',
      year: 1999,
      runtime: 136,
      imdbId: 'tt0133093',
      genres: ['Action', 'Science Fiction'],
      tmdbRating: 8.2,
      metadata: {
        trailerKey: 'vKQi3bBA1y8',
        directors: ['Lana Wachowski'],
        certification: 'R',
        seasons: null,
      },
    });
    expect(title?.metadata.cast.map((c) => c.name)).toEqual(['Keanu Reeves', 'Laurence Fishburne']);
    expect(title?.availability).toEqual({
      IN: {
        link: 'https://www.themoviedb.org/movie/603/watch?locale=IN',
        flatrate: [{ id: 8, name: 'Netflix', logoPath: '/nf.jpg' }],
        free: [],
        ads: [],
        rent: [{ id: 2, name: 'Apple TV', logoPath: '/a.jpg' }],
        buy: [],
      },
    });
    expect(await tmdb.details('movie', 1)).toBeNull();
  });

  it('searches and lists, caches, and authenticates both key styles', async () => {
    const fetch = fakeFetch();
    const tmdb = new TmdbClient('v3key', memoryStore(), fetch, fastBucket());
    const found = await tmdb.search('matrix');
    expect(found.map((f) => [f.key, f.type])).toEqual([
      ['movie-603', 'movie'],
      ['tv-1399', 'series'],
    ]);
    await tmdb.search('matrix');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]?.[0] as string).toContain('api_key=v3key');

    const bearer = fakeFetch();
    const v4 = new TmdbClient('t'.repeat(60), memoryStore(), bearer, fastBucket());
    expect((await v4.list('trending', 'tv', 'IN'))[0]?.name).toBe('Game of Thrones');
    expect(bearer.mock.calls[0]?.[1]?.headers).toMatchObject({
      authorization: `Bearer ${'t'.repeat(60)}`,
    });
    await expect(v4.list('popular', 'movie', 'IN')).rejects.toBeInstanceOf(TmdbError);
    await expect(new TmdbClient(undefined, memoryStore()).search('x')).rejects.toThrow(
      /not configured/,
    );
  });

  it('reads route keys and waits for tokens instead of failing', async () => {
    expect(parseTitleKey('movie-603')).toEqual({ tmdbType: 'movie', id: 603 });
    expect(parseTitleKey('person-5')).toBeNull();

    let now = 0;
    const slept: number[] = [];
    const bucket = new TokenBucket(
      1,
      2,
      () => now,
      (ms) => {
        slept.push(ms);
        now += ms;
        return Promise.resolve();
      },
    );
    await bucket.take();
    await bucket.take();
    expect(slept).toEqual([500]);
  });
});
