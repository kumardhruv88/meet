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
