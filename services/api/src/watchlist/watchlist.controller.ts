import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { RoomSlug } from '@watchalong/protocol';
import { z } from 'zod';
import type { AccessClaims } from '../auth/access-tokens.js';
import { AuthGuard, CurrentUser } from '../auth/guards.js';
import { RateLimit } from '../common/rate-limit.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { WatchlistService } from './watchlist.service.js';

const TitleKey = z.string().regex(/^(movie|tv)-\d{1,10}$/);
const Name = z.string().trim().min(1).max(60);
const Label = z.string().trim().min(1).max(120).optional();
const NameBody = z.object({ name: Name });
const AddBody = z.union([
  z.object({ titleKey: TitleKey }).strict(),
  z.object({ url: z.string().trim().min(1).max(2048), label: Label }).strict(),
  z
    .object({
      mediaId: z.string().regex(/^[a-z]{2,12}:[A-Za-z0-9_.-]{1,64}$/),
      url: z
        .url({ protocol: /^https$/ })
        .max(2048)
        .optional(),
      label: Label,
    })
    .strict(),
]);
const ItemPatch = z
  .object({
    status: z.enum(['want', 'watching', 'watched', 'dropped']).optional(),
    rating: z.number().int().min(1).max(5).nullable().optional(),
    note: z.string().max(500).optional(),
    progress: z
      .object({
        position: z.number().min(0).max(604_800).optional(),
        season: z.number().int().min(0).max(999).optional(),
        episode: z.number().int().min(0).max(9999).optional(),
      })
      .strict()
      .optional(),
    afterId: z.uuid().nullable().optional(),
  })
  .strict();
const VoteBody = z.object({ value: z.union([z.literal(-1), z.literal(0), z.literal(1)]) });
const HoldingQuery = z.object({ title: TitleKey });
const idPipe = new ZodValidationPipe(z.uuid());

/** Personal and room watchlists (docs/11). */
@Controller('v1')
@UseGuards(AuthGuard)
export class WatchlistController {
  constructor(@Inject(WatchlistService) private readonly lists: WatchlistService) {}

  @Get('watchlists')
  async mine(@CurrentUser() user: AccessClaims) {
    return { lists: await this.lists.mine(user.sub) };
  }

  @Post('watchlists')
  @RateLimit({ scope: 'watchlist.create', limit: 20, windowSeconds: 3600, by: 'user' })
  create(
    @CurrentUser() user: AccessClaims,
    @Body(new ZodValidationPipe(NameBody)) body: z.infer<typeof NameBody>,
  ) {
    return this.lists.create(user.sub, body.name);
  }

  @Get('watchlists/default')
  defaultList(@CurrentUser() user: AccessClaims) {
    return this.lists.defaultList(user.sub);
  }

  /** The user's lists holding a title, with the item in each (the Save menu's state). */
  @Get('watchlists/holding')
  async holding(
    @CurrentUser() user: AccessClaims,
    @Query(new ZodValidationPipe(HoldingQuery)) query: z.infer<typeof HoldingQuery>,
  ) {
    return { holding: await this.lists.holding(user.sub, query.title) };
  }

  @Get('watchlists/:id')
  get(@CurrentUser() user: AccessClaims, @Param('id', idPipe) id: string) {
    return this.lists.get(user.sub, id);
  }

  @Patch('watchlists/:id')
  rename(
    @CurrentUser() user: AccessClaims,
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(NameBody)) body: z.infer<typeof NameBody>,
  ) {
    return this.lists.rename(user.sub, id, body.name);
  }

  @Delete('watchlists/:id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AccessClaims, @Param('id', idPipe) id: string) {
    await this.lists.remove(user.sub, id);
  }

  @Post('watchlists/:id/items')
  @RateLimit({ scope: 'watchlist.add', limit: 120, windowSeconds: 60, by: 'user' })
  add(
    @CurrentUser() user: AccessClaims,
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(AddBody)) body: z.infer<typeof AddBody>,
  ) {
    return this.lists.addItem(user.sub, id, body);
  }

  @Patch('watchlists/:id/items/:itemId')
  @RateLimit({ scope: 'watchlist.edit', limit: 240, windowSeconds: 60, by: 'user' })
  update(
    @CurrentUser() user: AccessClaims,
    @Param('id', idPipe) id: string,
    @Param('itemId', idPipe) itemId: string,
    @Body(new ZodValidationPipe(ItemPatch)) body: z.infer<typeof ItemPatch>,
  ) {
    return this.lists.updateItem(user.sub, id, itemId, body);
  }

  @Delete('watchlists/:id/items/:itemId')
  @HttpCode(204)
  async removeItem(
    @CurrentUser() user: AccessClaims,
    @Param('id', idPipe) id: string,
    @Param('itemId', idPipe) itemId: string,
  ) {
    await this.lists.removeItem(user.sub, id, itemId);
  }

  @Put('watchlists/:id/items/:itemId/vote')
  @RateLimit({ scope: 'watchlist.vote', limit: 120, windowSeconds: 60, by: 'user' })
  vote(
    @CurrentUser() user: AccessClaims,
    @Param('id', idPipe) id: string,
    @Param('itemId', idPipe) itemId: string,
    @Body(new ZodValidationPipe(VoteBody)) body: z.infer<typeof VoteBody>,
  ) {
    return this.lists.vote(user.sub, id, itemId, body.value);
  }

  /** The room's shared list (members only), created on first use. */
  @Get('rooms/:slug/watchlist')
  room(
    @CurrentUser() user: AccessClaims,
    @Param('slug', new ZodValidationPipe(RoomSlug)) slug: string,
  ) {
    return this.lists.roomList(user.sub, slug);
  }
}
