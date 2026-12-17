import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import type { Env } from '@watchalong/config';
import { parseSource, SYNC_SITES } from '@watchalong/protocol';
import { z } from 'zod';
import type { FetchFn } from '../auth/oauth.js';
import { AuthGuard } from '../auth/guards.js';
import { fail } from '../common/http.js';
import { RateLimit } from '../common/rate-limit.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import type { KeyValueStore } from '../kv.js';
import { ENV, FETCH, KV } from '../tokens.js';

const ResolveQuery = z.object({ url: z.string().trim().min(1).max(2048) });
const CACHE_SECONDS = 24 * 60 * 60;

export type ResolvedSource =
  | {
      kind: 'youtube';
      mediaId: string;
      videoId: string;
      start: number;
      title: string | null;
      channel: string | null;
      thumbnail: string;
    }
  | {
      kind: 'sync';
      site: string;
      siteName: string;
      mediaId: string;
      watchUrl: string;
    }
  | {
      kind: 'direct';
      mediaId: string;
      src: string;
      format: 'file' | 'hls';
      title: string;
      channel: string;
      thumbnail: null;
    };

/**
 * `GET /v1/sources/resolve?url=…` (docs/03): what a pasted link is and how to
 * watch it. YouTube links come back with title and thumbnail (oEmbed, no key);
 * streaming sites are pointed to Cinema share.
 */
@Controller('v1/sources')
export class SourcesController {
  constructor(
    @Inject(KV) private readonly kv: KeyValueStore,
    @Inject(FETCH) private readonly fetchFn: FetchFn,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * `GET /v1/sources/sites` (docs/06 §7): which extension adapters are on. A
   * broken site is switched off here, without waiting for a store review.
   */
  @Get('sites')
  sites() {
    const off = new Set(this.env.EXTENSION_DISABLED_SITES);
    return {
      sites: SYNC_SITES.map((s) => ({ key: s.key, name: s.name, enabled: !off.has(s.key) })),
    };
  }

  @Get('resolve')
  @UseGuards(AuthGuard)
  @RateLimit({ scope: 'sources.resolve', limit: 60, windowSeconds: 60, by: 'user' })
  async resolve(@Query(new ZodValidationPipe(ResolveQuery)) query: z.infer<typeof ResolveQuery>) {
    const source = parseSource(query.url);
    if (source.kind === 'share' && source.sync !== null) {
      const sync: ResolvedSource = {
        kind: 'sync',
        site: source.sync.site,
        siteName: source.site,
        mediaId: source.sync.mediaId,
        watchUrl: source.sync.watchUrl,
      };
      return sync;
    }
    if (source.kind === 'share')
      fail(
        'VALIDATION_FAILED',
        `${source.site} can't be embedded. Use Cinema share to watch it together.`,
      );
    if (source.kind === 'unknown')
      fail(
        'VALIDATION_FAILED',
        'Paste a YouTube or video file link (.mp4, .webm, .m3u8), or use Cinema share.',
      );
    if (source.kind === 'direct') {
      const direct: ResolvedSource = {
        kind: 'direct',
        mediaId: source.mediaId,
        src: source.src,
        format: source.format,
        title: source.name,
        channel: new URL(source.src).hostname,
        thumbnail: null,
      };
      return direct;
    }
    const meta = await this.oembed(source.videoId);
    const resolved: ResolvedSource = {
      ...source,
      title: meta?.title ?? null,
      channel: meta?.author_name ?? null,
      thumbnail: `https://i.ytimg.com/vi/${source.videoId}/hqdefault.jpg`,
    };
    return resolved;
  }

  /** Title and channel; null when YouTube does not answer (private or removed video). */
  private async oembed(videoId: string): Promise<{ title?: string; author_name?: string } | null> {
    const key = `oembed:yt:${videoId}`;
    const cached = await this.kv.get(key);
    if (cached !== null)
      return JSON.parse(cached) as { title?: string; author_name?: string } | null;
    let meta: { title?: string; author_name?: string } | null = null;
    try {
      const target = encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`);
      const res = await this.fetchFn(`https://www.youtube.com/oembed?format=json&url=${target}`, {
        signal: AbortSignal.timeout(3_000),
      });
      if (res.ok) {
        const body = (await res.json()) as { title?: unknown; author_name?: unknown };
        meta = {
          ...(typeof body.title === 'string' ? { title: body.title.slice(0, 300) } : {}),
          ...(typeof body.author_name === 'string'
            ? { author_name: body.author_name.slice(0, 100) }
            : {}),
        };
      }
    } catch {
      return null;
    }
    await this.kv.set(key, JSON.stringify(meta), CACHE_SECONDS);
    return meta;
  }
}
