import type { ServerPayload } from '@watchalong/protocol';
import type { FetchFn } from '../auth/oauth.js';
import { safeFetch, type SafeFetchOptions } from '../common/safe-fetch.js';
import type { KeyValueStore } from '../kv.js';

export type LinkPreview = ServerPayload<'chat.preview'>['preview'];

const CACHE_SECONDS = 24 * 60 * 60;
const URL_IN_TEXT = /https?:\/\/[^\s<>"']+/i;
const TRAILING = /[.,!?;:)\]}'"]+$/;

/** The first http(s) link in a message, without trailing sentence punctuation. */
export function firstLink(text: string): string | null {
  const match = URL_IN_TEXT.exec(text)?.[0];
  return match === undefined ? null : match.replace(TRAILING, '');
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const n = Number.parseInt(code.slice(2), 16);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    if (code.startsWith('#')) {
      const n = Number.parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

const clean = (value: string | undefined, max: number): string | null => {
  if (value === undefined) return null;
  const text = decodeEntities(value).replace(/\s+/g, ' ').trim();
  return text === '' ? null : text.slice(0, max);
};

/** Reads OpenGraph / Twitter / <title> metadata from the start of an HTML page. */
export function parsePreview(html: string, pageUrl: string): LinkPreview | null {
  const head = html.slice(0, 256 * 1024);
  const meta = new Map<string, string>();
  for (const tag of head.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = new Map<string, string>();
    for (const a of tag[0].matchAll(/([a-z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      const [, name = '', dq, sq] = a;
      attrs.set(name.toLowerCase(), dq ?? sq ?? '');
    }
    const key = (attrs.get('property') ?? attrs.get('name'))?.toLowerCase();
    const content = attrs.get('content');
    if (key !== undefined && content !== undefined && !meta.has(key)) meta.set(key, content);
  }
  const title = clean(
    meta.get('og:title') ??
      meta.get('twitter:title') ??
      /<title[^>]*>([^<]*)<\/title>/i.exec(head)?.[1],
    300,
  );
  if (title === null) return null;
  let image: string | null = null;
  const rawImage = meta.get('og:image') ?? meta.get('twitter:image');
  if (rawImage !== undefined) {
    try {
      const url = new URL(decodeEntities(rawImage), pageUrl);
      // Only https images are shown, so a preview can never load mixed content.
      if (url.protocol === 'https:' && url.toString().length <= 2048) image = url.toString();
    } catch {
      image = null;
    }
  }
  return {
    url: pageUrl,
    title,
    description: clean(meta.get('og:description') ?? meta.get('description'), 500),
    image,
    siteName: clean(meta.get('og:site_name'), 100),
  };
}

export interface UnfurlDeps {
  kv: KeyValueStore;
  /** Google Safe Browsing key; the check is skipped without it. */
  safeBrowsingKey?: string | undefined;
  fetchFn?: FetchFn;
  safeFetchOptions?: SafeFetchOptions;
}

/** True when Google Safe Browsing knows the URL as harmful (fails open on errors). */
async function isHarmful(url: string, key: string, fetchFn: FetchFn): Promise<boolean> {
  try {
    const res = await fetchFn(
      `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          client: { clientId: 'watchalong', clientVersion: '1.0' },
          threatInfo: {
            threatTypes: ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE'],
            platformTypes: ['ANY_PLATFORM'],
            threatEntryTypes: ['URL'],
            threatEntries: [{ url }],
          },
        }),
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!res.ok) return false;
    const body = (await res.json()) as { matches?: unknown[] };
    return (body.matches?.length ?? 0) > 0;
  } catch {
    return false;
  }
}

/**
 * Preview for a link, cached for a day (including "no preview"). Harmful links
 * and unreachable or private hosts get no preview: they stay plain text.
 */
export async function unfurl(url: string, deps: UnfurlDeps): Promise<LinkPreview | null> {
  const cacheKey = `unfurl:${url}`;
  const cached = await deps.kv.get(cacheKey);
  if (cached !== null) return JSON.parse(cached) as LinkPreview | null;

  let preview: LinkPreview | null = null;
  const harmful =
    deps.safeBrowsingKey !== undefined &&
    (await isHarmful(url, deps.safeBrowsingKey, deps.fetchFn ?? globalThis.fetch));
  if (!harmful) {
    try {
      const res = await safeFetch(url, deps.safeFetchOptions);
      if (res.status === 200 && /text\/html|application\/xhtml/i.test(res.contentType))
        preview = parsePreview(res.body.toString('utf8'), res.url);
    } catch {
      preview = null;
    }
  }
  await deps.kv.set(cacheKey, JSON.stringify(preview), CACHE_SECONDS);
  return preview;
}
