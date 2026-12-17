import { describe, expect, it, vi } from 'vitest';
import { TokenBucket } from '../common/token-bucket.js';
import { memoryStore } from '../kv.js';
import { MATRIX } from '../test/tmdb-fixtures.js';
import { parseTitleKey, TmdbClient, TmdbError, toSummary, toTitleInput } from './tmdb.js';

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

describe('TMDB mapping edge cases', () => {
  it('maps a sparse series and drops what is unsafe or missing', () => {
    const show = toTitleInput(
      {
        id: 1399,
        name: 'Game of Thrones',
        original_name: 'Game of Thrones',
        first_air_date: 'unknown',
        poster_path: 'https://evil.example/x.jpg',
        backdrop_path: null,
        episode_run_time: [],
        number_of_seasons: 8,
        tagline: '',
        original_language: 'en',
        imdb_id: 'not-an-imdb-id',
        created_by: [{ name: 'David Benioff' }, {}],
        videos: {
          results: [
            { key: 'tz', site: 'YouTube', type: 'Teaser' },
            { site: 'Vimeo', type: 'Trailer' },
          ],
        },
        credits: { cast: [{ character: 'nobody' }, { name: 'Emilia Clarke' }] },
        'watch/providers': {
          results: { GB: { link: 'http://insecure.example', buy: [{ provider_name: 'no id' }] } },
        },
        content_ratings: { results: [{ iso_3166_1: 'GB', rating: '18' }] },
      },
      'tv',
    );
    expect(show).toMatchObject({
      externalId: 'tv:1399',
      type: 'series',
      year: null,
      posterPath: null,
      runtime: null,
      languages: ['en'],
      imdbId: null,
      tmdbRating: null,
      tmdbVotes: null,
      metadata: {
        tagline: null,
        trailerKey: 'tz',
        directors: ['David Benioff'],
        seasons: 8,
        certification: '18',
        cast: [{ name: 'Emilia Clarke', character: null, profilePath: null }],
      },
      availability: { GB: { link: null, buy: [] } },
    });

    expect(toSummary({ id: 1, title: 'Adult', adult: true }, 'movie')).toBeNull();
    expect(toSummary({ id: 2, title: '   ' }, 'movie')).toBeNull();
    expect(toSummary({ title: 'No id' }, 'movie')).toBeNull();
    expect(toSummary({ id: 3, name: 'Person', media_type: 'person' })).toBeNull();
    expect(toTitleInput({ title: 'No id' }, 'movie')).toBeNull();
    expect(toTitleInput({ id: 4, title: 'Bare' }, 'movie')).toMatchObject({
      overview: '',
      genres: [],
      languages: [],
      popularity: 0,
      metadata: { trailerKey: null, certification: null, cast: [], directors: [] },
      availability: {},
    });
  });

  it('lists on-air series and rethrows upstream failures on details', async () => {
    const fetch = vi.fn((url: string | URL | Request, _init?: RequestInit) => {
      const href = url instanceof Request ? url.url : (url as string);
      if (href.includes('/tv/on_the_air'))
        return Promise.resolve(Response.json({ results: [{ id: 9, name: 'Live Show' }] }));
      if (href.includes('/movie/popular')) return Promise.resolve(Response.json({}));
      return Promise.resolve(new Response('', { status: 500 }));
    });
    const tmdb = new TmdbClient('key', memoryStore(), fetch, new TokenBucket(100, 100));
    expect((await tmdb.list('on_air', 'tv', 'IN'))[0]?.key).toBe('tv-9');
    expect(await tmdb.list('popular', 'movie', 'IN')).toEqual([]);
    await expect(tmdb.details('tv', 5)).rejects.toBeInstanceOf(TmdbError);
  });
});
