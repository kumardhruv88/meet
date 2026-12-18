import {
  Inject,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { problem } from '@watchalong/protocol';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AccessTokens } from '../auth/access-tokens.js';
import type { KeyValueStore } from '../kv.js';
import type { Env } from '@watchalong/config';
import { ENV, KV } from '../tokens.js';
import { ProblemException } from './problem.filter.js';

export interface RateLimitRule {
  /** Counter namespace, e.g. "auth" or "rooms.create". */
  scope: string;
  limit: number;
  windowSeconds: number;
  /** Count per signed-in user (falls back to IP when anonymous) or per IP. */
  by: 'ip' | 'user';
}

const RULE = Symbol('rateLimit');

/** Every route not otherwise configured: 300 requests per minute per IP. */
export const DEFAULT_RATE_LIMIT: RateLimitRule = {
  scope: 'api',
  limit: 300,
  windowSeconds: 60,
  by: 'ip',
};
/** Sign-in endpoints (docs/07): 10 per minute per IP. */
export const AUTH_RATE_LIMIT: RateLimitRule = {
  scope: 'auth',
  limit: 10,
  windowSeconds: 60,
  by: 'ip',
};

export const RateLimit = (rule: RateLimitRule | false) => SetMetadata(RULE, rule);
/** Health probes and similar must never be throttled. */
export const SkipRateLimit = () => RateLimit(false);

/** Global guard: fixed-window counters in Redis, shared by every API instance. */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(KV) private readonly kv: KeyValueStore,
    @Inject(AccessTokens) private readonly tokens: AccessTokens,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const configured = this.reflector.getAllAndOverride<RateLimitRule | false | undefined>(RULE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (configured === false || this.env.RATE_LIMITS === 'off') return true;
    const rule = configured ?? DEFAULT_RATE_LIMIT;
    const http = context.switchToHttp();
    const request = http.getRequest<FastifyRequest>();

    let subject = `ip:${request.ip}`;
    if (rule.by === 'user') {
      const header = request.headers.authorization;
      const claims =
        header?.startsWith('Bearer ') === true ? await this.tokens.verify(header.slice(7)) : null;
      if (claims !== null) subject = `user:${claims.sub}`;
    }
    const count = await this.kv.increment(`rl:${rule.scope}:${subject}`, rule.windowSeconds);
    if (count > rule.limit) {
      void http.getResponse<FastifyReply>().header('retry-after', String(rule.windowSeconds));
      throw new ProblemException(
        problem('RATE_LIMITED', { detail: 'Too many requests. Please slow down.' }),
      );
    }
    return true;
  }
}
