import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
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
import { GENRE_KEYS } from '../catalog/discover.js';
import { RecsService } from './recs.service.js';

const TitleKey = z.string().regex(/^(movie|tv)-\d{1,10}$/);
const Region = z
  .string()
  .regex(/^[A-Za-z]{2}$/)
  .transform((r) => r.toUpperCase())
  .default('IN');
const ForYouQuery = z.object({ region: Region });
const FeedbackBody = z.object({
  titleKey: TitleKey,
  signal: z.enum(['up', 'down', 'not_interested', 'trailer_view', 'click']),
  on: z.boolean().default(true),
});
const FeedbackQuery = z.object({ title: TitleKey });
const TasteBody = z.object({
  genres: z.array(z.enum(GENRE_KEYS)).max(12),
  languages: z.array(z.string().regex(/^[a-z]{2}$/)).max(8),
  platforms: z.array(z.string().regex(/^[a-z0-9_]{2,24}$/)).max(20),
});

/** Recommendations and feedback (docs/19 §3, §5). */
@Controller('v1')
@UseGuards(AuthGuard)
export class RecsController {
  constructor(@Inject(RecsService) private readonly recs: RecsService) {}

  @Get('discover/for-you')
  @RateLimit({ scope: 'recs.user', limit: 30, windowSeconds: 60, by: 'user' })
  async forYou(
    @CurrentUser() user: AccessClaims,
    @Query(new ZodValidationPipe(ForYouQuery)) query: z.infer<typeof ForYouQuery>,
  ) {
    return { results: await this.recs.forUser(user.sub, query.region) };
  }

  @Get('rooms/:slug/recommendations')
  @RateLimit({ scope: 'recs.room', limit: 20, windowSeconds: 60, by: 'user' })
  async room(
    @CurrentUser() user: AccessClaims,
    @Param('slug', new ZodValidationPipe(RoomSlug)) slug: string,
  ) {
    return { results: await this.recs.forRoom(slug, user.sub) };
  }

  @Get('feedback')
  async get(
    @CurrentUser() user: AccessClaims,
    @Query(new ZodValidationPipe(FeedbackQuery)) query: z.infer<typeof FeedbackQuery>,
  ) {
    return { signals: await this.recs.feedbackOn(user.sub, query.title) };
  }

  /** `on: false` takes a signal back (un-thumb). */
  @Put('feedback')
  @RateLimit({ scope: 'recs.feedback', limit: 120, windowSeconds: 60, by: 'user' })
  async put(
    @CurrentUser() user: AccessClaims,
    @Body(new ZodValidationPipe(FeedbackBody)) body: z.infer<typeof FeedbackBody>,
  ) {
    return { signals: await this.recs.feedback(user.sub, body.titleKey, body.signal, body.on) };
  }

  /** Onboarding picks: genres, original languages and streaming services. */
  @Get('me/taste')
  taste(@CurrentUser() user: AccessClaims) {
    return this.recs.profile(user.sub);
  }

  @Put('me/taste')
  @RateLimit({ scope: 'recs.taste', limit: 30, windowSeconds: 3600, by: 'user' })
  setTaste(
    @CurrentUser() user: AccessClaims,
    @Body(new ZodValidationPipe(TasteBody)) body: z.infer<typeof TasteBody>,
  ) {
    return this.recs.setProfile(user.sub, {
      genres: [...new Set(body.genres)],
      languages: [...new Set(body.languages)],
      platforms: [...new Set(body.platforms)],
    });
  }

  /** Reset my taste profile. */
  @Delete('feedback')
  async reset(@CurrentUser() user: AccessClaims) {
    return { removed: await this.recs.reset(user.sub) };
  }
}
