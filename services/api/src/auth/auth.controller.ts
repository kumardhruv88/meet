import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Env } from '@watchalong/config';
import { UsersRepository } from '@watchalong/db';
import { problem } from '@watchalong/protocol';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ProblemException } from '../common/problem.filter.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import type { KeyValueStore } from '../kv.js';
import { ENV, FETCH, KV } from '../tokens.js';
import { AuthService, publicUser, type ClientInfo, type IssuedSession } from './auth.service.js';
import { AuthGuard, AuthRateLimitGuard, CurrentUser } from './guards.js';
import type { AccessClaims } from './access-tokens.js';
import {
  authorizeUrl,
  exchangeCode,
  oauthProviders,
  randomToken,
  safeRedirectPath,
  type FetchFn,
  type OAuthProviderName,
} from './oauth.js';

export const REFRESH_COOKIE = 'wa_rt';
const OAUTH_STATE_TTL_SECONDS = 10 * 60;

const MagicLinkRequest = z.object({
  email: z
    .email()
    .max(254)
    .transform((e) => e.trim().toLowerCase()),
});
const MagicLinkVerify = z.object({ token: z.string().min(20).max(200) });
const GuestRequest = z.object({ displayName: z.string().trim().min(1).max(50) });
const ProviderParam = z.enum(['google', 'github']);

const clientInfo = (req: FastifyRequest): ClientInfo => ({
  ip: req.ip,
  userAgent: req.headers['user-agent'],
});

@Controller('v1/auth')
export class AuthController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(KV) private readonly kv: KeyValueStore,
    @Inject(FETCH) private readonly fetchFn: FetchFn,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(UsersRepository) private readonly users: UsersRepository,
  ) {}

  @Post('magic-link')
  @HttpCode(202)
  @UseGuards(AuthRateLimitGuard)
  async magicLink(
    @Body(new ZodValidationPipe(MagicLinkRequest)) body: z.output<typeof MagicLinkRequest>,
  ) {
    await this.auth.sendMagicLink(body.email);
    return { status: 'sent' };
  }

  @Post('magic-link/verify')
  @HttpCode(200)
  @UseGuards(AuthRateLimitGuard)
  async verifyMagicLink(
    @Body(new ZodValidationPipe(MagicLinkVerify)) body: z.output<typeof MagicLinkVerify>,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const user = await this.auth.verifyMagicLink(body.token);
    if (user === null) {
      throw new ProblemException(
        problem('UNAUTHENTICATED', { detail: 'This link is invalid or has expired.' }),
      );
    }
    return this.respond(reply, await this.auth.issue(user, clientInfo(req)));
  }

  @Post('guest')
  @HttpCode(200)
  @UseGuards(AuthRateLimitGuard)
  async guest(
    @Body(new ZodValidationPipe(GuestRequest)) body: z.output<typeof GuestRequest>,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const user = await this.users.createGuest(body.displayName);
    return this.respond(reply, await this.auth.issue(user, clientInfo(req)));
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    const token = req.cookies[REFRESH_COOKIE];
    const session = token === undefined ? null : await this.auth.refresh(token, clientInfo(req));
    if (session === null) {
      this.clearCookie(reply);
      throw new ProblemException(problem('UNAUTHENTICATED', { detail: 'Please sign in again.' }));
    }
    return this.respond(reply, session);
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    const token = req.cookies[REFRESH_COOKIE];
    if (token !== undefined) await this.auth.logout(token);
    this.clearCookie(reply);
  }

  @Get('oauth/:provider/start')
  async oauthStart(
    @Param('provider', new ZodValidationPipe(ProviderParam)) name: OAuthProviderName,
    @Query('redirect') redirect: unknown,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const provider = oauthProviders(this.env)[name];
    if (provider === undefined)
      throw new ProblemException(
        problem('NOT_FOUND', { detail: `${name} sign-in is not configured.` }),
      );
    const state = randomToken();
    const verifier = randomToken(48);
    await this.kv.set(
      `oauth:${state}`,
      JSON.stringify({ provider: name, verifier, redirect: safeRedirectPath(redirect) }),
      OAUTH_STATE_TTL_SECONDS,
    );
    void reply.redirect(authorizeUrl(provider, this.callbackUrl(name), state, verifier), 302);
  }

  @Get('oauth/:provider/callback')
  async oauthCallback(
    @Param('provider', new ZodValidationPipe(ProviderParam)) name: OAuthProviderName,
    @Query('code') code: unknown,
    @Query('state') state: unknown,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const fail = () => void reply.redirect(`${this.env.APP_URL}/auth/error?reason=oauth`, 302);
    const provider = oauthProviders(this.env)[name];
    if (provider === undefined || typeof code !== 'string' || typeof state !== 'string') {
      fail();
      return;
    }
    const stored = await this.kv.take(`oauth:${state}`);
    if (stored === null) {
      fail();
      return;
    }
    const flow = JSON.parse(stored) as { provider: string; verifier: string; redirect: string };
    if (flow.provider !== name) {
      fail();
      return;
    }
    try {
      const profile = await exchangeCode(provider, this.fetchFn, {
        code,
        verifier: flow.verifier,
        redirectUri: this.callbackUrl(name),
      });
      const { user } = await this.users.upsertFromIdentity({
        provider: name,
        providerSub: profile.sub,
        email: profile.email,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
      });
      const session = await this.auth.issue(user, clientInfo(req));
      this.setCookie(reply, session);
      // The web app then calls /refresh to obtain an access token.
      void reply.redirect(`${this.env.APP_URL}${flow.redirect}`, 302);
    } catch (error) {
      req.log.warn({ err: error, provider: name }, 'OAuth sign-in failed');
      fail();
    }
  }

  private callbackUrl(name: OAuthProviderName): string {
    return `${this.env.API_URL}/v1/auth/oauth/${name}/callback`;
  }

  private respond(reply: FastifyReply, session: IssuedSession) {
    this.setCookie(reply, session);
    return { accessToken: session.accessToken, user: session.user };
  }

  private setCookie(reply: FastifyReply, session: IssuedSession): void {
    void reply.setCookie(REFRESH_COOKIE, session.refreshToken, {
      httpOnly: true,
      secure: this.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/v1/auth',
      expires: session.refreshExpiresAt,
    });
  }

  private clearCookie(reply: FastifyReply): void {
    void reply.clearCookie(REFRESH_COOKIE, { path: '/v1/auth' });
  }
}

@Controller('v1/me')
export class MeController {
  constructor(@Inject(UsersRepository) private readonly users: UsersRepository) {}

  @Get()
  @UseGuards(AuthGuard)
  async me(@CurrentUser() claims: AccessClaims) {
    const user = await this.users.findById(claims.sub);
    if (user === null) throw new ProblemException(problem('UNAUTHENTICATED'));
    return publicUser(user);
  }
}
