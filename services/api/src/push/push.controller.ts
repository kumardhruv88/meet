import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import type { AccessClaims } from '../auth/access-tokens.js';
import { AuthGuard, CurrentUser } from '../auth/guards.js';
import { RateLimit } from '../common/rate-limit.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { PushService } from './push.service.js';

const Endpoint = z.url({ protocol: /^https$/ }).max(1024);
/** What `PushSubscription.toJSON()` gives in the browser. */
const SubscriptionBody = z.object({
  endpoint: Endpoint,
  keys: z.object({ p256dh: z.string().min(1).max(256), auth: z.string().min(1).max(64) }),
});
const RemoveQuery = z.object({ endpoint: Endpoint });

/** Browser push for reminders. */
@Controller('v1/push')
@UseGuards(AuthGuard)
export class PushController {
  constructor(@Inject(PushService) private readonly push: PushService) {}

  /** The VAPID key to subscribe with (null: push is off), and whether I have a subscription. */
  @Get()
  async status(@CurrentUser() user: AccessClaims) {
    return { publicKey: this.push.publicKey(), subscribed: await this.push.subscribed(user.sub) };
  }

  @Post('subscriptions')
  @HttpCode(204)
  @RateLimit({ scope: 'push.subscribe', limit: 20, windowSeconds: 3600, by: 'user' })
  async subscribe(
    @CurrentUser() user: AccessClaims,
    @Body(new ZodValidationPipe(SubscriptionBody)) body: z.infer<typeof SubscriptionBody>,
  ) {
    await this.push.subscribe(user.sub, body);
  }

  @Delete('subscriptions')
  @HttpCode(204)
  async unsubscribe(
    @CurrentUser() user: AccessClaims,
    @Query(new ZodValidationPipe(RemoveQuery)) query: z.infer<typeof RemoveQuery>,
  ) {
    await this.push.unsubscribe(user.sub, query.endpoint);
  }
}
