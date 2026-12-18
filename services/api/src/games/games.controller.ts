import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { RoomSlug } from '@watchalong/protocol';
import { z } from 'zod';
import type { AccessClaims } from '../auth/access-tokens.js';
import { AuthGuard, CurrentUser } from '../auth/guards.js';
import { RateLimit } from '../common/rate-limit.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { GamesService } from './games.service.js';

const CreateBody = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('ludo'),
    options: z
      .object({ tokens: z.union([z.literal(2), z.literal(4)]) })
      .partial()
      .strict()
      .default({}),
  }),
  z.object({ kind: z.literal('colour-clash'), options: z.object({}).strict().default({}) }),
  z.object({
    kind: z.literal('teen-patti'),
    options: z
      .object({
        boot: z.number().int().min(1).max(1000),
        chips: z.number().int().min(10).max(100_000),
        rounds: z.number().int().min(1).max(50),
      })
      .partial()
      .strict()
      .default({}),
  }),
  z.object({ kind: z.literal('rummy'), options: z.object({}).strict().default({}) }),
]);
/** Engines validate the move itself; this only bounds its shape and size. */
const MoveBody = z.object({
  move: z
    .object({ type: z.string().min(1).max(20) })
    .catchall(z.union([z.string().max(20), z.number().int().min(-1).max(1000), z.boolean()])),
});
const slugPipe = new ZodValidationPipe(RoomSlug);
const seatPipe = new ZodValidationPipe(z.string().min(1).max(64));

/** One table game per room (docs/10): lobby, seats, bots, moves. */
@Controller('v1/rooms/:slug/game')
@UseGuards(AuthGuard)
export class GamesController {
  constructor(@Inject(GamesService) private readonly games: GamesService) {}

  @Get()
  async get(@CurrentUser() user: AccessClaims, @Param('slug', slugPipe) slug: string) {
    return { game: await this.games.get(user.sub, slug) };
  }

  @Post()
  @RateLimit({ scope: 'game.create', limit: 30, windowSeconds: 3600, by: 'user' })
  create(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Body(new ZodValidationPipe(CreateBody)) body: z.infer<typeof CreateBody>,
  ) {
    return this.games.create(user.sub, slug, body.kind, body.options);
  }

  @Post('join')
  @HttpCode(200)
  join(@CurrentUser() user: AccessClaims, @Param('slug', slugPipe) slug: string) {
    return this.games.join(user.sub, slug);
  }

  @Post('leave')
  @HttpCode(200)
  leave(@CurrentUser() user: AccessClaims, @Param('slug', slugPipe) slug: string) {
    return this.games.leave(user.sub, slug);
  }

  @Post('bots')
  @HttpCode(200)
  addBot(@CurrentUser() user: AccessClaims, @Param('slug', slugPipe) slug: string) {
    return this.games.addBot(user.sub, slug);
  }

  @Delete('seats/:seat')
  removeSeat(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Param('seat', seatPipe) seat: string,
  ) {
    return this.games.removeSeat(user.sub, slug, seat);
  }

  @Post('start')
  @HttpCode(200)
  start(@CurrentUser() user: AccessClaims, @Param('slug', slugPipe) slug: string) {
    return this.games.start(user.sub, slug);
  }

  @Post('moves')
  @HttpCode(200)
  @RateLimit({ scope: 'game.move', limit: 120, windowSeconds: 60, by: 'user' })
  move(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Body(new ZodValidationPipe(MoveBody)) body: z.infer<typeof MoveBody>,
  ) {
    return this.games.move(user.sub, slug, body.move);
  }

  @Delete()
  end(@CurrentUser() user: AccessClaims, @Param('slug', slugPipe) slug: string) {
    return this.games.end(user.sub, slug);
  }
}
