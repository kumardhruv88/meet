/**
 * Source router (docs/03): what a pasted link is, and how the room can watch
 * it. YouTube plays in a synced embed; sites that only work in their own tab
 * (paid streaming services) are watched through Cinema share.
 */

export type ParsedSource =
  | {
      kind: 'youtube';
      /** Canonical room media id, e.g. `yt:dQw4w9WgXcQ`. */
      mediaId: string;
      videoId: string;
      /** Start time from `t=` / `start=`, in seconds. */
      start: number;
    }
  | {
      kind: 'direct';
      /** `url:<hash>`, stable for the same link. */
      mediaId: string;
      /** The https media URL every client plays. */
      src: string;
      format: 'file' | 'hls';
      /** File name, for a title. */
      name: string;
    }
  | {
      kind: 'share';
      site: string;
      /** Set when the WatchAlong extension can keep this site in sync. */
      sync: SyncTarget | null;
    }
  | { kind: 'unknown' };

/** A title on a streaming site that every member opens in their own account. */
export interface SyncTarget {
  /** Registry key (`netflix`, `prime`, …), also the adapter the extension uses. */
  site: string;
  /** Room media id, e.g. `netflix:81234567`. */
  mediaId: string;
  /** Canonical page to open, without tracking parameters. */
  watchUrl: string;
}

export interface SyncSite {
  key: string;
  name: string;
  hosts: RegExp;
  /** The title id inside a page URL, or null on pages that are not a player. */
  idOf: (url: URL) => string | null;
}

const SAFE_ID = /^[A-Za-z0-9._~-]{1,128}$/;
const lastNumeric = (url: URL): string | null =>
  url.pathname
    .split('/')
    .filter(Boolean)
    .reverse()
    .map((part) => /(\d{5,})$/.exec(part)?.[1])
    .find((id) => id !== undefined) ?? null;
const pathMatch =
  (pattern: RegExp) =>
  (url: URL): string | null =>
    pattern.exec(url.pathname)?.[1] ?? null;

/**
 * Sites the extension syncs by driving each member's own player (docs/03
 * Mode A): nothing is captured, everyone streams from their own account.
 * Keys are stable: they name the extension adapter and the remote kill switch.
 */
export const SYNC_SITES: readonly SyncSite[] = [
  {
    key: 'youtube',
    name: 'YouTube',
    hosts: /^(www\.|m\.|music\.)?youtube\.com$/,
    idOf: (url) => {
      const v = url.searchParams.get('v');
      return v !== null && YT_ID.test(v) ? v : null;
    },
  },
  {
    key: 'netflix',
    name: 'Netflix',
    hosts: /(^|\.)netflix\.com$/,
    idOf: pathMatch(/\/watch\/(\d+)/),
  },
  {
    key: 'prime',
    name: 'Prime Video',
    hosts: /(^|\.)(primevideo\.com|amazon\.[a-z.]+)$/,
    idOf: pathMatch(/\/(?:detail|dp)\/([A-Za-z0-9.]+)/),
  },
  {
    key: 'hotstar',
    name: 'JioHotstar',
    hosts: /(^|\.)(hotstar|jiocinema)\.com$/,
    idOf: lastNumeric,
  },
  {
    key: 'disney',
    name: 'Disney+',
    hosts: /(^|\.)disneyplus\.com$/,
    idOf: pathMatch(/\/(?:video|play)\/([\w-]+)/),
  },
  {
    key: 'crunchyroll',
    name: 'Crunchyroll',
    hosts: /(^|\.)crunchyroll\.com$/,
    idOf: pathMatch(/\/watch\/([A-Z0-9]+)/),
  },
  { key: 'hulu', name: 'Hulu', hosts: /(^|\.)hulu\.com$/, idOf: pathMatch(/\/watch\/([\w-]+)/) },
  {
    key: 'max',
    name: 'Max',
    hosts: /(^|\.)max\.com$/,
    idOf: pathMatch(/\/video\/watch\/([\w-]+)/),
  },
  { key: 'sonyliv', name: 'SonyLIV', hosts: /(^|\.)sonyliv\.com$/, idOf: lastNumeric },
  {
    key: 'zee5',
    name: 'ZEE5',
    hosts: /(^|\.)zee5\.com$/,
    idOf: pathMatch(/\/([0-9]-[0-9]-[\w]+)\/?$/),
  },
  { key: 'twitch', name: 'Twitch', hosts: /(^|\.)twitch\.tv$/, idOf: pathMatch(/\/videos\/(\d+)/) },
  { key: 'vimeo', name: 'Vimeo', hosts: /(^|\.)vimeo\.com$/, idOf: pathMatch(/^\/(\d+)/) },
];

/** The synced title behind a page URL, if the extension supports that page. */
export function syncTargetOf(href: string): SyncTarget | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  const host = url.hostname.toLowerCase();
  const site = SYNC_SITES.find((s) => s.hosts.test(host));
  const id = site?.idOf(url) ?? null;
  if (site === undefined || id === null || !SAFE_ID.test(id)) return null;
  const watchUrl =
    site.key === 'youtube'
      ? `https://www.youtube.com/watch?v=${id}`
      : `${url.origin}${url.pathname}`;
  return { site: site.key, mediaId: `${site.key}:${id}`, watchUrl };
}

/** The sync site a room media id belongs to (`netflix:…` → Netflix). */
export function syncSiteOf(mediaId: string | null | undefined): SyncSite | null {
  const key = mediaId?.split(':', 1)[0];
  return SYNC_SITES.find((s) => s.key === key) ?? null;
}

const DIRECT_EXT = /\.(mp4|m4v|webm|mov|ogv|ogg|mkv|m3u8)$/i;

/** cyrb53: a fast 53-bit string hash, plenty for a stable media id. */
function hash53(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const YT_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

/** Sites to watch with Cinema share (they block embedding or need a login). */
const SHARE_SITES: [RegExp, string][] = [
  [/(^|\.)netflix\.com$/, 'Netflix'],
  [/(^|\.)primevideo\.com$/, 'Prime Video'],
  [/(^|\.)amazon\.[a-z.]+$/, 'Prime Video'],
  [/(^|\.)hotstar\.com$/, 'JioHotstar'],
  [/(^|\.)jiocinema\.com$/, 'JioCinema'],
  [/(^|\.)disneyplus\.com$/, 'Disney+'],
  [/(^|\.)crunchyroll\.com$/, 'Crunchyroll'],
  [/(^|\.)hulu\.com$/, 'Hulu'],
  [/(^|\.)max\.com$/, 'Max'],
  [/(^|\.)sonyliv\.com$/, 'SonyLIV'],
  [/(^|\.)zee5\.com$/, 'ZEE5'],
  [/(^|\.)mxplayer\.in$/, 'MX Player'],
  [/(^|\.)twitch\.tv$/, 'Twitch'],
  [/(^|\.)vimeo\.com$/, 'Vimeo'],
];

/** `90`, `1m30s`, `1h2m3s` → seconds. */
function parseStart(raw: string | null): number {
  if (raw === null || raw === '') return 0;
  if (/^\d+$/.test(raw)) return Number(raw);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(raw);
  if (m === null) return 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

function youtube(id: string | null | undefined, url: URL): ParsedSource | null {
  if (id === null || id === undefined || !YT_ID.test(id)) return null;
  const start = parseStart(url.searchParams.get('t') ?? url.searchParams.get('start'));
  return { kind: 'youtube', mediaId: `yt:${id}`, videoId: id, start: Math.min(start, 604_800) };
}

/** Recognizes a pasted link (with or without `https://`). */
export function parseSource(input: string): ParsedSource {
  const text = input.trim();
  if (text === '' || text.length > 2048) return { kind: 'unknown' };
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return { kind: 'unknown' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { kind: 'unknown' };
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be') return youtube(parts[0], url) ?? { kind: 'unknown' };
  if (YT_HOSTS.has(host)) {
    const [first, second] = parts;
    const found =
      first === 'watch'
        ? youtube(url.searchParams.get('v'), url)
        : first === 'shorts' || first === 'embed' || first === 'live' || first === 'v'
          ? youtube(second, url)
          : null;
    return found ?? { kind: 'unknown' };
  }
  for (const [pattern, site] of SHARE_SITES)
    if (pattern.test(host))
      return {
        kind: 'share',
        site,
        sync: url.protocol === 'https:' ? syncTargetOf(url.href) : null,
      };
  const ext = DIRECT_EXT.exec(url.pathname);
  if (ext !== null && url.protocol === 'https:') {
    url.hash = '';
    const src = url.toString();
    const last = parts.at(-1) ?? '';
    let file = last;
    try {
      file = decodeURIComponent(last);
    } catch {
      // keep the raw segment
    }
    file = file.replace(DIRECT_EXT, '');
    return {
      kind: 'direct',
      mediaId: `url:${hash53(src)}`,
      src,
      format: ext[1]?.toLowerCase() === 'm3u8' ? 'hls' : 'file',
      name:
        file
          .replace(/[._-]+/g, ' ')
          .trim()
          .slice(0, 120) || host,
    };
  }
  return { kind: 'unknown' };
}

/** The YouTube video id inside a room media id, or null for other sources. */
export function youtubeIdOf(mediaId: string | null | undefined): string | null {
  if (mediaId?.startsWith('yt:') !== true) return null;
  const id = mediaId.slice(3);
  return YT_ID.test(id) ? id : null;
}

/**
 * Streaming services whose content may never be restreamed (docs/17 �4).
 * Matched against what a capture exposes: a window title, a tab label or a URL.
 */
const STREAMING_SERVICES: [RegExp, string][] = [
  [/netflix/i, 'Netflix'],
  [/prime\s*video|primevideo/i, 'Prime Video'],
  [/hotstar/i, 'JioHotstar'],
  [/jiocinema/i, 'JioCinema'],
  [/disney\s*\+|disneyplus/i, 'Disney+'],
  [/crunchyroll/i, 'Crunchyroll'],
  [/\bhulu\b/i, 'Hulu'],
  [/\bhbo\b|\bmax\.com\b/i, 'Max'],
  [/sonyliv/i, 'SonyLIV'],
  [/\bzee5\b/i, 'ZEE5'],
  [/apple\s*tv/i, 'Apple TV'],
  [/peacock/i, 'Peacock'],
  [/paramount\s*\+|paramountplus/i, 'Paramount+'],
  [/mx\s*player/i, 'MX Player'],
];

/** The streaming service a captured source shows, or null when it looks fine to restream. */
export function streamingServiceIn(label: string | null | undefined): string | null {
  if (label === null || label === undefined) return null;
  for (const [pattern, name] of STREAMING_SERVICES) if (pattern.test(label)) return name;
  return null;
}
