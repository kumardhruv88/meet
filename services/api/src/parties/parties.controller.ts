import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { RoomSlug } from '@watchalong/protocol';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { AccessClaims } from '../auth/access-tokens.js';
import { AuthGuard, CurrentUser } from '../auth/guards.js';
import { RateLimit } from '../common/rate-limit.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { PartiesService } from './parties.service.js';

const When = z.coerce.date();
const CreateBody = z.object({
  roomSlug: RoomSlug,
  name: z.string().trim().min(1).max(80),
  startsAt: When,
  durationMin: z.number().int().min(15).max(720).optional(),
  note: z.string().trim().max(500).optional(),
  titleKey: z
    .string()
    .regex(/^(movie|tv)-\d{1,10}$/)
    .optional(),
});
const PatchBody = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    startsAt: When.optional(),
    durationMin: z.number().int().min(15).max(720).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();
const RsvpBody = z.object({ status: z.enum(['going', 'maybe', 'no']) });
const RangeQuery = z.object({ from: When.optional(), to: When.optional() });
const idPipe = new ZodValidationPipe(z.uuid());
const DAY_MS = 24 * 60 * 60 * 1000;

/** Scheduled watch parties (docs/07 Schedule). */
@Controller('v1')
@UseGuards(AuthGuard)
export class PartiesController {
  constructor(@Inject(PartiesService) private readonly parties: PartiesService) {}

  @Post('parties')
  @RateLimit({ scope: 'parties.create', limit: 20, windowSeconds: 3600, by: 'user' })
  create(
    @CurrentUser() user: AccessClaims,
    @Body(new ZodValidationPipe(CreateBody)) body: z.infer<typeof CreateBody>,
  ) {
    return this.parties.create(user.sub, body);
  }

  /** My upcoming parties (default: the next 60 days). */
  @Get('parties')
  async mine(
    @CurrentUser() user: AccessClaims,
    @Query(new ZodValidationPipe(RangeQuery)) query: z.infer<typeof RangeQuery>,
  ) {
    const from = query.from ?? new Date();
    const to = query.to ?? new Date(from.getTime() + 60 * DAY_MS);
    return { parties: await this.parties.mine(user.sub, from, to) };
  }

  @Get('rooms/:slug/parties')
  async room(
    @CurrentUser() user: AccessClaims,
    @Param('slug', new ZodValidationPipe(RoomSlug)) slug: string,
  ) {
    return { parties: await this.parties.forRoom(slug, user.sub) };
  }

  @Get('parties/:id')
  get(@CurrentUser() user: AccessClaims, @Param('id', idPipe) id: string) {
    return this.parties.get(user.sub, id);
  }

  @Patch('parties/:id')
  update(
    @CurrentUser() user: AccessClaims,
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(PatchBody)) body: z.infer<typeof PatchBody>,
  ) {
    return this.parties.update(user.sub, id, body);
  }

  @Delete('parties/:id')
  @HttpCode(204)
  async cancel(@CurrentUser() user: AccessClaims, @Param('id', idPipe) id: string) {
    await this.parties.cancel(user.sub, id);
  }

  @Put('parties/:id/rsvp')
  @RateLimit({ scope: 'parties.rsvp', limit: 60, windowSeconds: 60, by: 'user' })
  rsvp(
    @CurrentUser() user: AccessClaims,
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(RsvpBody)) body: z.infer<typeof RsvpBody>,
  ) {
    return this.parties.rsvp(user.sub, id, body.status);
  }

  /** Calendar file (Google, Apple, Outlook). */
  @Get('parties/:id/ics')
  @Header('cache-control', 'private, no-store')
  async ics(
    @CurrentUser() user: AccessClaims,
    @Param('id', idPipe) id: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const { filename, body } = await this.parties.ics(user.sub, id);
    void reply
      .header('content-type', 'text/calendar; charset=utf-8')
      .header('content-disposition', `attachment; filename="${filename}"`);
    return body;
  }
}
