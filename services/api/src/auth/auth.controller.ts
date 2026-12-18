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
import { AuthService, type ClientInfo, type IssuedSession } from './auth.service.js';
import { AUTH_RATE_LIMIT, RateLimit } from '../common/rate-limit.js';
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
/** Lifetime of the one-time code that hands an OAuth sign-in over to the web app. */
const OAUTH_HANDOFF_TTL_SECONDS = 60;

const MagicLinkRequest = z.object({
  email: z
    .email()
    .max(254)
    .transform((e) => e.trim().toLowerCase()),
});
const MagicLinkVerify = z.object({ token: z.string().min(20).max(200) });
const OAuthExchange = z.object({ code: z.string().min(20).max(200) });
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
  @RateLimit(AUTH_RATE_LIMIT)
  async magicLink(
    @Body(new ZodValidationPipe(MagicLinkRequest)) body: z.output<typeof MagicLinkRequest>,
  ) {
    await this.auth.sendMagicLink(body.email);
    return { status: 'sent' };
  }

  @Post('magic-link/verify')
  @HttpCode(200)
  @RateLimit(AUTH_RATE_LIMIT)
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
  @RateLimit(AUTH_RATE_LIMIT)
  async guest(
    @Body(new ZodValidationPipe(GuestRequest)) body: z.output<typeof GuestRequest>,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const user = await this.users.createGuest(body.displayName);
    return this.respond(reply, await this.auth.issue(user, clientInfo(req)));
  }

  @Post('refresh')
  @RateLimit({ ...AUTH_RATE_LIMIT, scope: 'auth.refresh', limit: 60 })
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

  /** Which one-click sign-in providers are set up, so the app only shows those buttons. */
  @Get('providers')
  providers() {
    const configured = oauthProviders(this.env);
    return { google: configured.google !== undefined, github: configured.github !== undefined };
  }

  @Get('oauth/:provider/start')
  @RateLimit(AUTH_RATE_LIMIT)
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
      await this.users.upsertFromIdentity({
        provider: name,
        providerSub: profile.sub,
        email: profile.email,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
      });
      // The session is issued by /oauth/exchange, called from the web app, so the
      // refresh cookie lands in the app's own (partitioned) cookie jar. Setting it
      // here, on the API's site, would hide it from the app's later requests.
      const handoff = randomToken();
      await this.kv.set(
        `oauth-handoff:${handoff}`,
        JSON.stringify({ provider: name, sub: profile.sub }),
        OAUTH_HANDOFF_TTL_SECONDS,
      );
      const next = encodeURIComponent(flow.redirect);
      void reply.redirect(`${this.env.APP_URL}/auth/oauth#code=${handoff}&next=${next}`, 302);
    } catch (error) {
      req.log.warn({ err: error, provider: name }, 'OAuth sign-in failed');
      fail();
    }
  }

  @Post('oauth/exchange')
  @HttpCode(200)
  @RateLimit(AUTH_RATE_LIMIT)
  async oauthExchange(
    @Body(new ZodValidationPipe(OAuthExchange)) body: z.output<typeof OAuthExchange>,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const stored = await this.kv.take(`oauth-handoff:${body.code}`);
    const identity =
      stored === null ? null : (JSON.parse(stored) as { provider: OAuthProviderName; sub: string });
    const user =
      identity === null ? null : await this.users.findByIdentity(identity.provider, identity.sub);
    if (user === null) {
      throw new ProblemException(
        problem('UNAUTHENTICATED', { detail: 'This sign-in has expired. Try again.' }),
      );
    }
    return this.respond(reply, await this.auth.issue(user, clientInfo(req)));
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
      ...this.cookieScope(),
      httpOnly: true,
      expires: session.refreshExpiresAt,
    });
  }

  private clearCookie(reply: FastifyReply): void {
    void reply.clearCookie(REFRESH_COOKIE, this.cookieScope());
  }

  /**
   * In production the web app and the API usually sit on different sites
   * (e.g. *.vercel.app and *.onrender.com), where a Lax cookie is never sent on
   * the app's fetches. SameSite=None + Partitioned (CHIPS) keeps the refresh
   * cookie working there, scoped to the app's top-level site. CORS still only
   * admits APP_URL, so no other site can read what a refresh returns.
   */
  private cookieScope() {
    const production = this.env.NODE_ENV === 'production';
    return {
      path: '/v1/auth',
      secure: production,
      sameSite: production ? ('none' as const) : ('lax' as const),
      partitioned: production,
    };
  }
}
