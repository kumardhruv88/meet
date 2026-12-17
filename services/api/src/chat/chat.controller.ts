import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { REPORT_REASONS, RoomSlug } from '@watchalong/protocol';
import { z } from 'zod';
import type { AccessClaims } from '../auth/access-tokens.js';
import { AuthGuard, CurrentUser } from '../auth/guards.js';
import { fail } from '../common/http.js';
import { RateLimit } from '../common/rate-limit.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { ChatService } from './chat.service.js';
import { IMAGE_MAX_BYTES } from './images.js';

const HistoryQuery = z.object({
  before: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
type HistoryQuery = z.infer<typeof HistoryQuery>;
const ReadBody = z.object({ messageId: z.uuid() });
const GifQuery = z.object({
  q: z.string().max(100).default(''),
  pos: z.string().max(64).optional(),
});
type GifQuery = z.infer<typeof GifQuery>;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const ReportBody = z.object({ reason: z.enum(REPORT_REASONS) });
const MuteBody = z.object({
  minutes: z
    .number()
    .int()
    .min(1)
    .max(24 * 60)
    .nullable(),
});
const idPipe = new ZodValidationPipe(z.uuid());
const slugPipe = new ZodValidationPipe(RoomSlug);

/** Chat history and read markers; live messages go over the realtime socket. */
@Controller('v1/rooms/:slug')
@UseGuards(AuthGuard)
export class ChatController {
  constructor(@Inject(ChatService) private readonly chat: ChatService) {}

  /** Older messages, newest page first; `nextCursor` goes into `before` for the next page. */
  @Get('messages')
  history(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Query(new ZodValidationPipe(HistoryQuery)) query: HistoryQuery,
  ) {
    return this.chat.history(slug, user.sub, {
      ...(query.before === undefined ? {} : { before: query.before }),
      ...(query.limit === undefined ? {} : { limit: query.limit }),
    });
  }

  @Put('read')
  @HttpCode(204)
  read(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Body(new ZodValidationPipe(ReadBody)) body: z.infer<typeof ReadBody>,
  ) {
    return this.chat.markRead(slug, user.sub, body.messageId);
  }

  /**
   * One image as `multipart/form-data` (field `file`). The API re-encodes it
   * (docs/13), so whatever a browser later loads is a WebP the server made.
   */
  @Post('attachments')
  @RateLimit({ scope: 'chat.upload', limit: 30, windowSeconds: 600, by: 'user' })
  async upload(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Req() req: FastifyRequest,
  ) {
    if (!req.isMultipart()) fail('VALIDATION_FAILED', 'Send the image as multipart/form-data.');
    const file = await req.file({ limits: { fileSize: IMAGE_MAX_BYTES, files: 1 } });
    if (file === undefined) fail('VALIDATION_FAILED', 'No file was sent.');
    if (!IMAGE_TYPES.has(file.mimetype))
      fail('VALIDATION_FAILED', 'Only JPEG, PNG, WebP and GIF images can be shared.');
    let body: Buffer;
    try {
      body = await file.toBuffer();
    } catch (error) {
      if ((error as { code?: unknown }).code === 'FST_REQ_FILE_TOO_LARGE')
        fail('PAYLOAD_TOO_LARGE', 'Images can be up to 10 MB.');
      throw error;
    }
    return this.chat.upload(slug, user.sub, body);
  }

  /** Trending GIFs for an empty query, search results otherwise (Tenor, rated). */
  @Get('gifs')
  @RateLimit({ scope: 'chat.gifs', limit: 60, windowSeconds: 60, by: 'user' })
  gifs(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Query(new ZodValidationPipe(GifQuery)) query: GifQuery,
  ) {
    return this.chat.searchGifs(slug, user.sub, query.q, query.pos);
  }

  @Post('messages/:messageId/report')
  @HttpCode(204)
  @RateLimit({ scope: 'chat.report', limit: 20, windowSeconds: 3600, by: 'user' })
  report(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Param('messageId', idPipe) messageId: string,
    @Body(new ZodValidationPipe(ReportBody)) body: z.infer<typeof ReportBody>,
  ) {
    return this.chat.report(slug, user.sub, messageId, body.reason);
  }

  /** Open reports grouped by message (hosts and co-hosts). */
  @Get('reports')
  reports(@CurrentUser() user: AccessClaims, @Param('slug', slugPipe) slug: string) {
    return this.chat.openReports(slug, user.sub);
  }

  @Delete('reports/:messageId')
  @HttpCode(204)
  resolve(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Param('messageId', idPipe) messageId: string,
  ) {
    return this.chat.resolveReports(slug, user.sub, messageId);
  }

  /** Mutes a member's chat for `minutes`, or unmutes with `null`. */
  @Put('members/:userId/chat-mute')
  @HttpCode(204)
  mute(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Param('userId', idPipe) userId: string,
    @Body(new ZodValidationPipe(MuteBody)) body: z.infer<typeof MuteBody>,
  ) {
    return this.chat.setMute(slug, user.sub, userId, body.minutes);
  }
}
