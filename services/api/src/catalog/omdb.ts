import type { FetchFn } from '../auth/oauth.js';
import type { KeyValueStore } from '../kv.js';

/**
 * OMDb (docs/19 §2): Rotten Tomatoes and Metacritic scores, which no free
 * dataset has. The free key allows 1,000 requests a day, so every call counts
 * against a shared daily counter and stops short of the limit.
 */

export interface OmdbRatings {
  rtScore: number | null;
  metacritic: number | null;
}

interface OmdbBody {
  Response?: string;
  Metascore?: string;
  Ratings?: { Source?: string; Value?: string }[];
}

const percent = (raw: string | undefined): number | null => {
  const m = /^(\d{1,3})%$/.exec(raw?.trim() ?? '');
  const n = m === null ? NaN : Number(m[1]);
  return n >= 0 && n <= 100 ? n : null;
};
const outOf100 = (raw: string | undefined): number | null => {
  const m = /^(\d{1,3})(?:\/100)?$/.exec(raw?.trim() ?? '');
  const n = m === null ? NaN : Number(m[1]);
  return n >= 0 && n <= 100 ? n : null;
};

export function parseOmdb(body: OmdbBody): OmdbRatings | null {
  if (body.Response !== 'True') return null;
  const ratings = body.Ratings ?? [];
  const rt = ratings.find((r) => r.Source === 'Rotten Tomatoes')?.Value;
  const mc = ratings.find((r) => r.Source === 'Metacritic')?.Value ?? body.Metascore;
  return { rtScore: percent(rt), metacritic: outOf100(mc) };
}

export class OmdbClient {
  constructor(
    private readonly apiKey: string | undefined,
    private readonly kv: KeyValueStore,
    private readonly fetchFn: FetchFn = globalThis.fetch,
    /** Leaves headroom under the free tier's 1,000 a day. */
    private readonly dailyLimit = 950,
    private readonly now: () => Date = () => new Date(),
  ) {}

  get enabled(): boolean {
    return this.apiKey !== undefined;
  }

  /**
   * Scores for an IMDb id. Null when OMDb has no such title, is unreachable,
   * or today's quota is spent (the caller tries again another day).
   */
  async ratings(imdbId: string): Promise<OmdbRatings | null> {
    if (this.apiKey === undefined || !/^tt\d{5,10}$/.test(imdbId)) return null;
    const day = this.now().toISOString().slice(0, 10);
    const used = await this.kv.increment(`omdb:quota:${day}`, 2 * 24 * 60 * 60);
    if (used > this.dailyLimit) return null;
    try {
      const query = new URLSearchParams({ i: imdbId, apikey: this.apiKey });
      const res = await this.fetchFn(`https://www.omdbapi.com/?${query.toString()}`, {
        signal: AbortSignal.timeout(4_000),
      });
      if (!res.ok) return null;
      return parseOmdb((await res.json()) as OmdbBody);
    } catch {
      return null;
    }
  }
}
