import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { RoomSlug } from '@watchalong/protocol';
import { z } from 'zod';
import type { AccessClaims } from '../auth/access-tokens.js';
import { AuthGuard, CurrentUser } from '../auth/guards.js';
import { fail } from '../common/http.js';
import { RateLimit } from '../common/rate-limit.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { LiveService, MAX_OUTPUTS, PLATFORMS } from './live.service.js';

const RtmpUrl = z
  .string()
  .trim()
  .max(512)
  .regex(/^rtmps?:\/\/[^\s/?#]+(?:\/[^\s?#]*)?$/, 'Use an rtmp:// or rtmps:// server URL.');
/** Stream keys: printable, no spaces or slashes that would break the ingest URL. */
const StreamKey = z
  .string()
  .trim()
  .min(4)
  .max(256)
  .regex(/^[\x21-\x7e]+$/)
  .refine((k) => !k.includes('/'));
const Name = z.string().trim().min(1).max(60);

const CreateBody = z.object({
  platform: z.enum(PLATFORMS),
  key: StreamKey,
  name: Name.optional(),
  url: RtmpUrl.optional(),
});
const PatchBody = z
  .object({ name: Name, url: RtmpUrl, key: StreamKey, enabled: z.boolean() })
  .partial()
  .strict();
const StartBody = z.object({
  destinations: z.array(z.uuid()).max(MAX_OUTPUTS).default([]),
  quality: z.enum(['720p60', '1080p60']).default('1080p60'),
  source: z.string().max(300).optional(),
});
const idPipe = new ZodValidationPipe(z.uuid());
const slugPipe = new ZodValidationPipe(RoomSlug);

/** Saved RTMP destinations (docs/17 §6). Keys are write-only. */
@Controller('v1/stream/destinations')
@UseGuards(AuthGuard)
export class StreamDestinationsController {
  constructor(@Inject(LiveService) private readonly live: LiveService) {}

  @Get()
  async list(@CurrentUser() user: AccessClaims) {
    return { destinations: await this.live.destinations(user.sub) };
  }

  @Post()
  @RateLimit({ scope: 'stream.destination', limit: 30, windowSeconds: 3600, by: 'user' })
  create(
    @CurrentUser() user: AccessClaims,
    @Body(new ZodValidationPipe(CreateBody)) body: z.infer<typeof CreateBody>,
  ) {
    return this.live.addDestination(user.sub, body);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AccessClaims,
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(PatchBody)) body: z.infer<typeof PatchBody>,
  ) {
    return this.live.updateDestination(user.sub, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AccessClaims, @Param('id', idPipe) id: string) {
    await this.live.removeDestination(user.sub, id);
  }
}

/** Going live in a room, with optional multistream. */
@Controller('v1/rooms/:slug/live')
@UseGuards(AuthGuard)
export class RoomLiveController {
  constructor(@Inject(LiveService) private readonly live: LiveService) {}

  @Get()
  async status(@CurrentUser() user: AccessClaims, @Param('slug', slugPipe) slug: string) {
    return { live: await this.live.status(user.sub, slug) };
  }

  @Post()
  @HttpCode(200)
  @RateLimit({ scope: 'live.start', limit: 20, windowSeconds: 600, by: 'user' })
  start(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Body(new ZodValidationPipe(StartBody)) body: z.infer<typeof StartBody>,
  ) {
    return this.live.start(user.sub, slug, body);
  }

  @Delete()
  @HttpCode(204)
  async stop(@CurrentUser() user: AccessClaims, @Param('slug', slugPipe) slug: string) {
    await this.live.stop(user.sub, slug);
  }
}

/** LiveKit webhooks (signed with the API secret): egress state changes. */
@Controller('v1/livekit')
export class LiveKitWebhookController {
  constructor(@Inject(LiveService) private readonly live: LiveService) {}

  @Post('webhook')
  @HttpCode(204)
  async receive(
    @Body() body: unknown,
    @Headers('authorization') authorization: string | undefined,
  ) {
    if (typeof body !== 'string' || body.length > 64_000) fail('VALIDATION_FAILED');
    if (!(await this.live.onWebhook(body, authorization))) fail('UNAUTHENTICATED');
  }
}
