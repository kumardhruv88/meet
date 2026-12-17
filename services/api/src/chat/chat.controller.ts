import {
  Body,
  Controller,
  Get,
  HttpCode,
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
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { ChatService } from './chat.service.js';

const HistoryQuery = z.object({
  before: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
type HistoryQuery = z.infer<typeof HistoryQuery>;
const ReadBody = z.object({ messageId: z.uuid() });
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
}
