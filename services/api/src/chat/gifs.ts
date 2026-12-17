import type { ServerPayload } from '@watchalong/protocol';
import type { FetchFn } from '../auth/oauth.js';
import type { KeyValueStore } from '../kv.js';

export type Gif = NonNullable<ServerPayload<'chat.message'>['gif']>;

interface TenorMedia {
  url?: string;
  dims?: [number, number];
}
interface TenorResult {
  id?: string;
  content_description?: string;
  media_formats?: { gif?: TenorMedia; tinygif?: TenorMedia };
}

const SEARCH_CACHE_SECONDS = 60 * 60;
const BASE = 'https://tenor.googleapis.com/v2';

/** Only Tenor's own media hosts over https: anything else is dropped. */
function tenorUrl(raw: string | undefined): string | null {
  if (raw === undefined) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && /(^|\.)tenor\.com$/.test(url.hostname)
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function toGif(r: TenorResult): (Gif & { description: string }) | null {
  const full = r.media_formats?.gif;
  const tiny = r.media_formats?.tinygif ?? full;
  const url = tenorUrl(full?.url);
  const preview = tenorUrl(tiny?.url);
  const [width, height] = full?.dims ?? [0, 0];
  if (r.id === undefined || !/^\d{1,32}$/.test(r.id) || url === null || preview === null)
    return null;
  if (width <= 0 || height <= 0 || width > 4096 || height > 4096) return null;
  return { id: r.id, url, preview, width, height, description: r.content_description ?? '' };
}

/**
 * Tenor proxy (docs/09 §2): hides the API key, applies a content rating and
 * caches results. Clients only ever send a GIF id; the server looks it up.
 */
export class GifService {
  constructor(
    private readonly key: string | undefined,
    private readonly kv: KeyValueStore,
    private readonly fetchFn: FetchFn = globalThis.fetch,
  ) {}

  get enabled(): boolean {
    return this.key !== undefined;
  }

  private async call(
    path: string,
    params: Record<string, string>,
  ): Promise<TenorResult[] & { next?: string }> {
    if (this.key === undefined) throw new Error('GIF search is not configured');
    const query = new URLSearchParams({
      ...params,
      key: this.key,
      client_key: 'watchalong',
      contentfilter: 'medium',
      media_filter: 'gif,tinygif',
    });
    const res = await this.fetchFn(`${BASE}/${path}?${query.toString()}`, {
      signal: AbortSignal.timeout(4_000),
    });
    if (!res.ok) throw new Error(`Tenor answered ${String(res.status)}`);
    const body = (await res.json()) as { results?: TenorResult[]; next?: string };
    return Object.assign(body.results ?? [], body.next === undefined ? {} : { next: body.next });
  }

  /** Trending GIFs for an empty query, search results otherwise. */
  async search(
    q: string,
    pos?: string,
  ): Promise<{ results: (Gif & { description: string })[]; next: string | null }> {
    const query = q.trim().toLowerCase().slice(0, 50);
    const cacheKey = `gifs:${query}:${pos ?? ''}`;
    const cached = await this.kv.get(cacheKey);
    if (cached !== null)
      return JSON.parse(cached) as {
        results: (Gif & { description: string })[];
        next: string | null;
      };
    const params: Record<string, string> = { limit: '24', ...(pos === undefined ? {} : { pos }) };
    const raw =
      query === ''
        ? await this.call('featured', params)
        : await this.call('search', { ...params, q: query });
    const page = {
      results: raw.map(toGif).filter((g): g is Gif & { description: string } => g !== null),
      next: raw.next ?? null,
    };
    await this.kv.set(cacheKey, JSON.stringify(page), SEARCH_CACHE_SECONDS);
    return page;
  }

  /** The GIF behind an id, or null when Tenor does not know it. */
  async byId(id: string): Promise<Gif | null> {
    const cacheKey = `gif:${id}`;
    const cached = await this.kv.get(cacheKey);
    if (cached !== null) return JSON.parse(cached) as Gif | null;
    const [first] = await this.call('posts', { ids: id });
    const found = first === undefined ? null : toGif(first);
    const gif =
      found === null
        ? null
        : {
            id: found.id,
            url: found.url,
            preview: found.preview,
            width: found.width,
            height: found.height,
          };
    await this.kv.set(cacheKey, JSON.stringify(gif), SEARCH_CACHE_SECONDS);
    return gif;
  }
}
