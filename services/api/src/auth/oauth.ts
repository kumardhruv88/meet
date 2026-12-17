import { createHash, randomBytes } from 'node:crypto';
import type { Env } from '@watchalong/config';

export type OAuthProviderName = 'google' | 'github';
export type FetchFn = typeof fetch;

export interface OAuthProfile {
  sub: string;
  /** Only a verified email; null otherwise (never link accounts on unverified email). */
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
}

interface ProviderConfig {
  authorizeUrl: string;
  tokenUrl: string;
  scope: string;
  clientId: string;
  clientSecret: string;
  profile: (accessToken: string, fetchFn: FetchFn) => Promise<OAuthProfile>;
}

export const base64url = (bytes: Buffer) => bytes.toString('base64url');
export const randomToken = (bytes = 32) => base64url(randomBytes(bytes));
export const pkceChallenge = (verifier: string) =>
  base64url(createHash('sha256').update(verifier).digest());

async function getJson(fetchFn: FetchFn, url: string, accessToken: string): Promise<unknown> {
  const res = await fetchFn(url, {
    headers: {
      authorization: `Bearer ${accessToken}`,
      accept: 'application/json',
      'user-agent': 'WatchAlong',
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Profile request failed with ${String(res.status)}`);
  return res.json();
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

async function googleProfile(token: string, fetchFn: FetchFn): Promise<OAuthProfile> {
  const p = (await getJson(
    fetchFn,
    'https://openidconnect.googleapis.com/v1/userinfo',
    token,
  )) as Record<string, unknown>;
  const sub = str(p.sub);
  if (sub === null) throw new Error('Google profile without sub');
  return {
    sub,
    email: p.email_verified === true ? str(p.email) : null,
    displayName: str(p.name) ?? str(p.email)?.split('@')[0] ?? 'Google user',
    avatarUrl: str(p.picture),
  };
}

async function githubProfile(token: string, fetchFn: FetchFn): Promise<OAuthProfile> {
  const user = (await getJson(fetchFn, 'https://api.github.com/user', token)) as Record<
    string,
    unknown
  >;
  const emails = (await getJson(fetchFn, 'https://api.github.com/user/emails', token)) as {
    email?: unknown;
    primary?: unknown;
    verified?: unknown;
  }[];
  if (typeof user.id !== 'number') throw new Error('GitHub profile without id');
  const primary = Array.isArray(emails)
    ? emails.find((e) => e.primary === true && e.verified === true)
    : undefined;
  return {
    sub: String(user.id),
    email: str(primary?.email),
    displayName: str(user.name) ?? str(user.login) ?? 'GitHub user',
    avatarUrl: str(user.avatar_url),
  };
}

/** Configured providers only: a provider without client credentials is simply unavailable. */
export function oauthProviders(env: Env): Partial<Record<OAuthProviderName, ProviderConfig>> {
  const providers: Partial<Record<OAuthProviderName, ProviderConfig>> = {};
  if (env.GOOGLE_CLIENT_ID !== undefined && env.GOOGLE_CLIENT_SECRET !== undefined) {
    providers.google = {
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      scope: 'openid email profile',
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      profile: googleProfile,
    };
  }
  if (env.GITHUB_CLIENT_ID !== undefined && env.GITHUB_CLIENT_SECRET !== undefined) {
    providers.github = {
      authorizeUrl: 'https://github.com/login/oauth/authorize',
      tokenUrl: 'https://github.com/login/oauth/access_token',
      scope: 'read:user user:email',
      clientId: env.GITHUB_CLIENT_ID,
      clientSecret: env.GITHUB_CLIENT_SECRET,
      profile: githubProfile,
    };
  }
  return providers;
}

export function authorizeUrl(
  provider: ProviderConfig,
  redirectUri: string,
  state: string,
  verifier: string,
): string {
  const url = new URL(provider.authorizeUrl);
  url.search = new URLSearchParams({
    client_id: provider.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: provider.scope,
    state,
    code_challenge: pkceChallenge(verifier),
    code_challenge_method: 'S256',
  }).toString();
  return url.toString();
}

export async function exchangeCode(
  provider: ProviderConfig,
  fetchFn: FetchFn,
  input: { code: string; verifier: string; redirectUri: string },
): Promise<OAuthProfile> {
  const res = await fetchFn(provider.tokenUrl, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: provider.clientId,
      client_secret: provider.clientSecret,
      code: input.code,
      code_verifier: input.verifier,
      redirect_uri: input.redirectUri,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json()) as { access_token?: unknown };
  if (!res.ok || typeof body.access_token !== 'string') {
    throw new Error(`Token exchange failed with ${String(res.status)}`);
  }
  return provider.profile(body.access_token, fetchFn);
}

/** Only same-site relative paths, so the login flow cannot become an open redirect. */
export function safeRedirectPath(value: unknown): string {
  return typeof value === 'string' && /^\/(?![/\\])[\w\-./?=&%#]*$/.test(value) ? value : '/';
}
