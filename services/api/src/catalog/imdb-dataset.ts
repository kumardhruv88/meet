import type { ImdbRatingRow, TitlesRepository } from '@watchalong/db';
import type { FetchFn } from '../auth/oauth.js';

/**
 * IMDb ratings from the official non-commercial dataset (docs/19 §2),
 * refreshed daily by IMDb. The file has ~1.5 M rows; it is streamed and
 * only rows for titles in our catalog are written, in batches.
 */
export const IMDB_RATINGS_URL = 'https://datasets.imdbws.com/title.ratings.tsv.gz';

export interface ImdbLoadResult {
  scanned: number;
  matched: number;
  updated: number;
}

/** `tt0133093\t8.7\t2100000` → a row, or null for the header and bad lines. */
export function parseRatingLine(line: string): ImdbRatingRow | null {
  const [imdbId, rating, votes] = line.split('\t');
  if (imdbId === undefined || !/^tt\d{5,10}$/.test(imdbId)) return null;
  const r = Number(rating);
  const v = Number(votes);
  if (!Number.isFinite(r) || r < 0 || r > 10 || !Number.isInteger(v) || v < 0) return null;
  return { imdbId, rating: Math.round(r * 10) / 10, votes: v };
}

/** Splits a text stream into lines without holding the whole file. */
export async function* readLines(stream: ReadableStream<string>): AsyncGenerator<string> {
  let rest = '';
  for await (const chunk of stream) {
    const parts = (rest + chunk).split('\n');
    rest = parts.pop() ?? '';
    yield* parts;
  }
  if (rest !== '') yield rest;
}

export async function loadImdbRatings({
  fetchFn,
  titles,
  url = IMDB_RATINGS_URL,
  batchSize = 2_000,
}: {
  fetchFn: FetchFn;
  titles: Pick<TitlesRepository, 'imdbIds' | 'applyImdbRatings'>;
  url?: string;
  batchSize?: number;
}): Promise<ImdbLoadResult> {
  const wanted = await titles.imdbIds();
  const result: ImdbLoadResult = { scanned: 0, matched: 0, updated: 0 };
  if (wanted.size === 0) return result;

  const res = await fetchFn(url, { signal: AbortSignal.timeout(5 * 60_000) });
  if (!res.ok || res.body === null) throw new Error(`IMDb dataset answered ${String(res.status)}`);
  const text = res.body
    .pipeThrough(new DecompressionStream('gzip'))
    .pipeThrough(new TextDecoderStream());

  let batch: ImdbRatingRow[] = [];
  for await (const line of readLines(text)) {
    result.scanned++;
    const row = parseRatingLine(line);
    if (row === null || !wanted.has(row.imdbId)) continue;
    result.matched++;
    batch.push(row);
    if (batch.length >= batchSize) {
      result.updated += await titles.applyImdbRatings(batch);
      batch = [];
    }
  }
  result.updated += await titles.applyImdbRatings(batch);
  return result;
}
