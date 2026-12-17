import {
  Inject,
  Injectable,
  createParamDecorator,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { problem } from '@watchalong/protocol';
import type { FastifyRequest } from 'fastify';
import { ProblemException } from '../common/problem.filter.js';
import type { KeyValueStore } from '../kv.js';
import { KV } from '../tokens.js';
import { AccessTokens, type AccessClaims } from './access-tokens.js';

type AuthedRequest = FastifyRequest & { auth?: AccessClaims };

/** Requires `Authorization: Bearer <access token>`; exposes the claims via @CurrentUser(). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(AccessTokens) private readonly tokens: AccessTokens) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const header = request.headers.authorization;
    const token = header?.startsWith('Bearer ') === true ? header.slice(7).trim() : '';
    const claims = token === '' ? null : await this.tokens.verify(token);
    if (claims === null) throw new ProblemException(problem('UNAUTHENTICATED'));
    request.auth = claims;
    return true;
  }
}

export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const claims = context.switchToHttp().getRequest<AuthedRequest>().auth;
  if (claims === undefined) throw new Error('CurrentUser used without AuthGuard');
  return claims;
});

/** Auth endpoints: 10 requests per minute per IP (docs/07). */
export const AUTH_RATE_LIMIT = { limit: 10, windowSeconds: 60 };

@Injectable()
export class AuthRateLimitGuard implements CanActivate {
  constructor(@Inject(KV) private readonly kv: KeyValueStore) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const count = await this.kv.increment(`rl:auth:${request.ip}`, AUTH_RATE_LIMIT.windowSeconds);
    if (count > AUTH_RATE_LIMIT.limit) {
      throw new ProblemException(
        problem('RATE_LIMITED', { detail: 'Too many attempts. Try again in a minute.' }),
      );
    }
    return true;
  }
}
