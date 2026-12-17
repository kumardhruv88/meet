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
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { RoomSlug } from '@watchalong/protocol';
import { z } from 'zod';
import type { AccessClaims } from '../auth/access-tokens.js';
import { AuthGuard, CurrentUser } from '../auth/guards.js';
import { UuidParam } from '../common/http.js';
import { IdempotencyInterceptor } from '../common/idempotency.js';
import { RateLimit } from '../common/rate-limit.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CreateRoom, RoomsService, UpdateRoom } from './rooms.service.js';

const SetRole = z.object({ role: z.enum(['cohost', 'member', 'guest']) });
const slugPipe = new ZodValidationPipe(RoomSlug);
const uuidPipe = new ZodValidationPipe(UuidParam);

@Controller('v1/rooms')
@UseGuards(AuthGuard)
export class RoomsController {
  constructor(@Inject(RoomsService) private readonly rooms: RoomsService) {}

  @Post()
  @RateLimit({ scope: 'rooms.create', limit: 20, windowSeconds: 3600, by: 'user' })
  @UseInterceptors(IdempotencyInterceptor)
  create(
    @CurrentUser() user: AccessClaims,
    @Body(new ZodValidationPipe(CreateRoom)) body: CreateRoom,
  ) {
    return this.rooms.create(user.sub, user.guest, body);
  }

  @Get()
  list(@CurrentUser() user: AccessClaims) {
    return this.rooms.listMine(user.sub);
  }

  @Get(':slug')
  get(@CurrentUser() user: AccessClaims, @Param('slug', slugPipe) slug: string) {
    return this.rooms.get(slug, user.sub);
  }

  @Patch(':slug')
  update(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Body(new ZodValidationPipe(UpdateRoom)) body: UpdateRoom,
  ) {
    return this.rooms.update(slug, user.sub, body);
  }

  @Delete(':slug')
  @HttpCode(204)
  archive(@CurrentUser() user: AccessClaims, @Param('slug', slugPipe) slug: string) {
    return this.rooms.archive(slug, user.sub);
  }

  @Post(':slug/join')
  @HttpCode(200)
  join(@CurrentUser() user: AccessClaims, @Param('slug', slugPipe) slug: string) {
    return this.rooms.join(slug, user.sub);
  }

  /** A new realtime ticket for a member who is reconnecting (tickets are single-use, 60 s). */
  @Post(':slug/ticket')
  @HttpCode(200)
  @RateLimit({ scope: 'rooms.ticket', limit: 30, windowSeconds: 60, by: 'user' })
  ticket(@CurrentUser() user: AccessClaims, @Param('slug', slugPipe) slug: string) {
    return this.rooms.ticket(slug, user.sub);
  }

  @Get(':slug/members')
  members(@CurrentUser() user: AccessClaims, @Param('slug', slugPipe) slug: string) {
    return this.rooms.members(slug, user.sub);
  }

  @Patch(':slug/members/:userId')
  @HttpCode(204)
  setRole(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Param('userId', uuidPipe) target: string,
    @Body(new ZodValidationPipe(SetRole)) body: z.output<typeof SetRole>,
  ) {
    return this.rooms.setRole(slug, user.sub, target, body.role);
  }

  @Post(':slug/members/:userId/kick')
  @HttpCode(204)
  kick(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Param('userId', uuidPipe) target: string,
  ) {
    return this.rooms.remove(slug, user.sub, target, false);
  }

  @Post(':slug/members/:userId/mute')
  @HttpCode(204)
  mute(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Param('userId', uuidPipe) target: string,
  ) {
    return this.rooms.mute(slug, user.sub, target);
  }

  @Post(':slug/mute-all')
  @HttpCode(204)
  muteAll(@CurrentUser() user: AccessClaims, @Param('slug', slugPipe) slug: string) {
    return this.rooms.muteAll(slug, user.sub);
  }

  @Post(':slug/members/:userId/ban')
  @HttpCode(204)
  ban(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Param('userId', uuidPipe) target: string,
  ) {
    return this.rooms.remove(slug, user.sub, target, true);
  }

  @Delete(':slug/members/:userId/ban')
  @HttpCode(204)
  unban(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Param('userId', uuidPipe) target: string,
  ) {
    return this.rooms.unban(slug, user.sub, target);
  }

  @Get(':slug/requests')
  requests(@CurrentUser() user: AccessClaims, @Param('slug', slugPipe) slug: string) {
    return this.rooms.joinRequests(slug, user.sub);
  }

  @Post(':slug/requests/:userId/admit')
  @HttpCode(204)
  admit(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Param('userId', uuidPipe) target: string,
  ) {
    return this.rooms.respondToRequest(slug, user.sub, target, true);
  }

  @Post(':slug/requests/:userId/deny')
  @HttpCode(204)
  deny(
    @CurrentUser() user: AccessClaims,
    @Param('slug', slugPipe) slug: string,
    @Param('userId', uuidPipe) target: string,
  ) {
    return this.rooms.respondToRequest(slug, user.sub, target, false);
  }
}
