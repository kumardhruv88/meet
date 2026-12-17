import { createHash, createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Env } from '@watchalong/config';
import { SessionsRepository, UsersRepository, type User } from '@watchalong/db';
import type { KeyValueStore } from '../kv.js';
import type { Mailer } from '../mailer.js';
import { ENV, KV, MAILER } from '../tokens.js';
import { AccessTokens } from './access-tokens.js';
import { randomToken } from './oauth.js';

export const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const GUEST_REFRESH_TTL_MS = 24 * 60 * 60 * 1000;
export const MAGIC_LINK_TTL_SECONDS = 15 * 60;

export interface ClientInfo {
  ip: string;
  userAgent: string | undefined;
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isGuest: boolean;
}

export interface IssuedSession {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  user: PublicUser;
}

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export function publicUser(user: User): PublicUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    isGuest: user.isGuest,
  };
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(KV) private readonly kv: KeyValueStore,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(AccessTokens) private readonly tokens: AccessTokens,
    @Inject(UsersRepository) private readonly users: UsersRepository,
    @Inject(SessionsRepository) private readonly sessions: SessionsRepository,
  ) {}

  /** Starts a new refresh-token family and returns both tokens. */
  async issue(user: User, client: ClientInfo): Promise<IssuedSession> {
    const refreshToken = randomToken();
    const refreshExpiresAt = new Date(
      Date.now() + (user.isGuest ? GUEST_REFRESH_TTL_MS : REFRESH_TTL_MS),
    );
    await this.sessions.create({
      userId: user.id,
      refreshHash: sha256(refreshToken),
      expiresAt: refreshExpiresAt,
      userAgent: client.userAgent?.slice(0, 300) ?? null,
      ipHash: this.hashIp(client.ip),
    });
    return {
      accessToken: await this.tokens.sign({ sub: user.id, guest: user.isGuest }),
      refreshToken,
      refreshExpiresAt,
      user: publicUser(user),
    };
  }

  /** Rotates a refresh token. Null means "sign in again" (unknown, expired, reused or deleted user). */
  async refresh(refreshToken: string, client: ClientInfo): Promise<IssuedSession | null> {
    const current = await this.sessions.findByRefreshHash(sha256(refreshToken));
    if (current === null) return null;
    const user = await this.users.findById(current.userId);
    if (user === null) return null;
    const next = randomToken();
    const refreshExpiresAt = new Date(
      Date.now() + (user.isGuest ? GUEST_REFRESH_TTL_MS : REFRESH_TTL_MS),
    );
    const result = await this.sessions.rotate(sha256(refreshToken), {
      refreshHash: sha256(next),
      expiresAt: refreshExpiresAt,
      userAgent: client.userAgent?.slice(0, 300) ?? null,
      ipHash: this.hashIp(client.ip),
    });
    if (result.status !== 'rotated') return null;
    return {
      accessToken: await this.tokens.sign({ sub: user.id, guest: user.isGuest }),
      refreshToken: next,
      refreshExpiresAt,
      user: publicUser(user),
    };
  }

  /** Revokes the token's whole family (this device). Unknown tokens are ignored. */
  async logout(refreshToken: string): Promise<void> {
    const session = await this.sessions.findByRefreshHash(sha256(refreshToken));
    if (session !== null) await this.sessions.revokeFamily(session.familyId);
  }

  /** Emails a single-use sign-in link. Always succeeds from the caller's view (no account probing). */
  async sendMagicLink(email: string): Promise<void> {
    const token = randomToken();
    await this.kv.set(`ml:${sha256(token)}`, email, MAGIC_LINK_TTL_SECONDS);
    // A fragment is never sent to servers or leaked through Referer headers.
    const link = `${this.env.APP_URL}/auth/magic#token=${token}`;
    await this.mailer.send({
      to: email,
      subject: 'Your WatchAlong sign-in link',
      text: `Sign in to WatchAlong:\n\n${link}\n\nThis link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.`,
      html: `<p>Sign in to WatchAlong:</p><p><a href="${link}">Sign in</a></p><p>This link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.</p>`,
    });
  }

  /** Consumes a magic-link token; returns the signed-in user or null if invalid/used/expired. */
  async verifyMagicLink(token: string): Promise<User | null> {
    const email = await this.kv.take(`ml:${sha256(token)}`);
    if (email === null) return null;
    const { user } = await this.users.upsertFromIdentity({
      provider: 'email',
      providerSub: email,
      email,
      displayName: email.split('@')[0] ?? email,
    });
    return user;
  }

  private hashIp(ip: string): string {
    return createHmac('sha256', this.env.IP_HASH_SALT).update(ip).digest('hex');
  }
}
