import { Controller, Get, Inject, Param, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../auth/guards.js';
import { RateLimit } from '../common/rate-limit.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CatalogService } from './catalog.service.js';
import { GENRE_KEYS, MOOD_KEYS } from './discover.js';

const Region = z
  .string()
  .regex(/^[A-Za-z]{2}$/)
  .transform((r) => r.toUpperCase())
  .default('IN');
const Page = z.coerce.number().int().min(1).max(20).default(1);

const SearchQuery = z.object({ q: z.string().trim().min(1).max(100), page: Page });
const ListQuery = z.object({
  type: z.enum(['movie', 'tv']).default('movie'),
  region: Region,
  page: Page,
});
const ListParam = z.enum(['trending', 'popular', 'top_rated', 'now_playing', 'upcoming', 'on_air']);
const TitleQuery = z.object({ region: Region });
const TitleKey = z.string().regex(/^(movie|tv)-\d{1,10}$/);

/** `/v1/catalog/*` (docs/07, docs/19 §5): search, lists and title pages. */
@Controller('v1/catalog')
@UseGuards(AuthGuard)
export class CatalogController {
  constructor(@Inject(CatalogService) private readonly catalog: CatalogService) {}

  @Get('search')
  @RateLimit({ scope: 'catalog.search', limit: 60, windowSeconds: 60, by: 'user' })
  async search(@Query(new ZodValidationPipe(SearchQuery)) query: z.infer<typeof SearchQuery>) {
    return { results: await this.catalog.search(query.q, query.page) };
  }

  @Get('lists/:kind')
  @RateLimit({ scope: 'catalog.lists', limit: 120, windowSeconds: 60, by: 'user' })
  async list(
    @Param('kind', new ZodValidationPipe(ListParam)) kind: z.infer<typeof ListParam>,
    @Query(new ZodValidationPipe(ListQuery)) query: z.infer<typeof ListQuery>,
  ) {
    return { results: await this.catalog.list(kind, query.type, query.region, query.page) };
  }

  @Get('titles/:key')
  @RateLimit({ scope: 'catalog.title', limit: 120, windowSeconds: 60, by: 'user' })
  title(
    @Param('key', new ZodValidationPipe(TitleKey)) key: z.infer<typeof TitleKey>,
    @Query(new ZodValidationPipe(TitleQuery)) query: z.infer<typeof TitleQuery>,
  ) {
    return this.catalog.title(key, query.region);
  }
}

const HomeQuery = z.object({ region: Region });
const BrowseQuery = z.object({
  type: z.enum(['movie', 'tv']).default('movie'),
  genre: z.enum(GENRE_KEYS),
  sort: z.enum(['popular', 'rated', 'new']).default('popular'),
  page: Page,
});
const PickQuery = z.object({
  mood: z.enum(MOOD_KEYS),
  type: z.enum(['movie', 'tv']).default('movie'),
  maxRuntime: z.coerce.number().int().min(30).max(300).optional(),
});

/** `/v1/discover/*` (docs/19 §4): the Discover home, genre browse and "Pick for tonight". */
@Controller('v1/discover')
@UseGuards(AuthGuard)
export class DiscoverController {
  constructor(@Inject(CatalogService) private readonly catalog: CatalogService) {}

  @Get('home')
  @RateLimit({ scope: 'discover.home', limit: 60, windowSeconds: 60, by: 'user' })
  home(@Query(new ZodValidationPipe(HomeQuery)) query: z.infer<typeof HomeQuery>) {
    return this.catalog.home(query.region);
  }

  @Get('browse')
  @RateLimit({ scope: 'discover.browse', limit: 120, windowSeconds: 60, by: 'user' })
  async browse(@Query(new ZodValidationPipe(BrowseQuery)) query: z.infer<typeof BrowseQuery>) {
    return {
      results: await this.catalog.browse(query.type, query.genre, query.sort, query.page),
    };
  }

  @Get('pick')
  @RateLimit({ scope: 'discover.pick', limit: 60, windowSeconds: 60, by: 'user' })
  async pick(@Query(new ZodValidationPipe(PickQuery)) query: z.infer<typeof PickQuery>) {
    return {
      results: await this.catalog.pick(query.mood, query.type, query.maxRuntime ?? null),
    };
  }
}
