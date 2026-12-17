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
} from '@nestjs/common';
import { z } from 'zod';
import type { AccessClaims } from '../auth/access-tokens.js';
import { AuthGuard, CurrentUser } from '../auth/guards.js';
import { UuidParam } from '../common/http.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { FriendsService } from './friends.service.js';
import { UpdateProfile, UsersService } from './users.service.js';

const FriendRequest = z.object({ username: z.string().trim().min(1).max(20) });

@Controller('v1')
@UseGuards(AuthGuard)
export class UsersController {
  constructor(
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(FriendsService) private readonly friends: FriendsService,
  ) {}

  @Get('me')
  me(@CurrentUser() user: AccessClaims) {
    return this.users.me(user.sub);
  }

  @Patch('me')
  update(
    @CurrentUser() user: AccessClaims,
    @Body(new ZodValidationPipe(UpdateProfile)) body: UpdateProfile,
  ) {
    return this.users.update(user.sub, body);
  }

  @Get('users/:username')
  profile(@CurrentUser() user: AccessClaims, @Param('username') username: string) {
    return this.users.byUsername(user.sub, username);
  }

  @Get('friends')
  listFriends(@CurrentUser() user: AccessClaims) {
    return this.friends.list(user.sub);
  }

  @Post('friends/requests')
  @HttpCode(200)
  async request(
    @CurrentUser() user: AccessClaims,
    @Body(new ZodValidationPipe(FriendRequest)) body: z.output<typeof FriendRequest>,
  ) {
    return { status: await this.friends.request(user.sub, body.username) };
  }

  @Post('friends/requests/:userId/accept')
  @HttpCode(204)
  accept(
    @CurrentUser() user: AccessClaims,
    @Param('userId', new ZodValidationPipe(UuidParam)) id: string,
  ) {
    return this.friends.accept(user.sub, id);
  }

  /** Decline an incoming request, cancel an outgoing one, or unfriend. */
  @Delete('friends/:userId')
  @HttpCode(204)
  remove(
    @CurrentUser() user: AccessClaims,
    @Param('userId', new ZodValidationPipe(UuidParam)) id: string,
  ) {
    return this.friends.remove(user.sub, id);
  }

  @Post('blocks/:userId')
  @HttpCode(204)
  block(
    @CurrentUser() user: AccessClaims,
    @Param('userId', new ZodValidationPipe(UuidParam)) id: string,
  ) {
    return this.friends.block(user.sub, id);
  }

  @Delete('blocks/:userId')
  @HttpCode(204)
  unblock(
    @CurrentUser() user: AccessClaims,
    @Param('userId', new ZodValidationPipe(UuidParam)) id: string,
  ) {
    return this.friends.unblock(user.sub, id);
  }
}
