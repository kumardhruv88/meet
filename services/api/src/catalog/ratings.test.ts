import { gzipSync } from 'node:zlib';
import type { ImdbRatingRow } from '@watchalong/db';
import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../kv.js';
import { loadImdbRatings, parseRatingLine } from './imdb-dataset.js';
import { OmdbClient, parseOmdb } from './omdb.js';

describe('IMDb dataset loader', () => {
  it('streams the gzip file and writes only titles we hold, in batches', async () => {
    const tsv = [
      'tconst\taverageRating\tnumVotes',
      'tt0133093\t8.7\t2100000',
      'tt0000001\t5.7\t2000',
      'tt0234215\t7.2\t650000',
      'garbage line',
      'tt0242653\t6.7\t540000',
    ].join('\n');
    const fetchFn = vi.fn(() => Promise.resolve(new Response(gzipSync(tsv))));
    const written: ImdbRatingRow[][] = [];
    const titles = {
      imdbIds: () => Promise.resolve(new Set(['tt0133093', 'tt0234215', 'tt0242653'])),
      applyImdbRatings: (rows: readonly ImdbRatingRow[]) => {
        written.push([...rows]);
        return Promise.resolve(rows.length);
      },
    };
    const result = await loadImdbRatings({ fetchFn, titles, batchSize: 2 });
    expect(result).toEqual({ scanned: 6, matched: 3, updated: 3 });
    expect(written.map((b) => b.map((r) => r.imdbId))).toEqual([
      ['tt0133093', 'tt0234215'],
      ['tt0242653'],
    ]);

    // An empty catalog never downloads the 1.5 M-row file.
    const idle = vi.fn();
    const none = { ...titles, imdbIds: () => Promise.resolve(new Set<string>()) };
    expect(await loadImdbRatings({ fetchFn: idle, titles: none })).toMatchObject({ scanned: 0 });
    expect(idle).not.toHaveBeenCalled();

    const down = () => Promise.resolve(new Response('', { status: 503 }));
    await expect(loadImdbRatings({ fetchFn: down, titles })).rejects.toThrow(/503/);
    expect(parseRatingLine('tt0133093\t11\t5')).toBeNull();
  });
});

describe('OMDb', () => {
  it('reads Rotten Tomatoes and Metacritic, and respects the daily quota', async () => {
    expect(
      parseOmdb({
        Response: 'True',
        Ratings: [
          { Source: 'Internet Movie Database', Value: '8.7/10' },
          { Source: 'Rotten Tomatoes', Value: '83%' },
          { Source: 'Metacritic', Value: '73/100' },
        ],
      }),
    ).toEqual({ rtScore: 83, metacritic: 73 });
    expect(parseOmdb({ Response: 'True', Metascore: 'N/A' })).toEqual({
      rtScore: null,
      metacritic: null,
    });
    expect(parseOmdb({ Response: 'False' })).toBeNull();

    const fetchFn = vi.fn(() =>
      Promise.resolve(Response.json({ Response: 'True', Metascore: '81', Ratings: [] })),
    );
    const omdb = new OmdbClient('key', memoryStore(), fetchFn, 2);
    expect(await omdb.ratings('tt0133093')).toEqual({ rtScore: null, metacritic: 81 });
    expect(await omdb.ratings('tt0133093')).not.toBeNull();
    expect(await omdb.ratings('tt0133093')).toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(await omdb.ratings('not-an-id')).toBeNull();

    const failing = new OmdbClient('key', memoryStore(), () => Promise.reject(new Error('down')));
    expect(await failing.ratings('tt0133093')).toBeNull();
    expect(new OmdbClient(undefined, memoryStore()).enabled).toBe(false);
  });
});
