import type { Env } from '@watchalong/config';
import { describe, expect, it, vi } from 'vitest';
import {
  authorizeUrl,
  exchangeCode,
  oauthProviders,
  safeRedirectPath,
  type FetchFn,
} from './oauth.js';

const env = {
  GOOGLE_CLIENT_ID: 'gid',
  GOOGLE_CLIENT_SECRET: 'gsecret',
  GITHUB_CLIENT_ID: 'hid',
  GITHUB_CLIENT_SECRET: 'hsecret',
} as unknown as Env;
const providers = oauthProviders(env);
function configured<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('provider not configured');
  return value;
}
const google = configured(providers.google);
const github = configured(providers.github);

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

/** Answers each known URL (token endpoint, profile endpoints) with a canned response. */
function fakeFetch(routes: Record<string, Response>): FetchFn {
  return vi.fn<FetchFn>((input) => {
    const url = input instanceof Request ? input.url : String(input);
    const res = routes[url];
    if (res === undefined) throw new Error(`unexpected ${url}`);
    return Promise.resolve(res.clone());
  });
}

const input = { code: 'c', verifier: 'v', redirectUri: 'https://api.test/cb' };
const token = (url: string) => ({ [url]: json(200, { access_token: 'at' }) });

describe('oauth', () => {
  it('only offers configured providers', () => {
    expect(Object.keys(oauthProviders({} as Env))).toEqual([]);
    expect(Object.keys(providers).sort()).toEqual(['github', 'google']);
  });

  it('builds a PKCE authorize URL', () => {
    const url = new URL(authorizeUrl(google, 'https://api.test/cb', 'st', 'verifier'));
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).not.toBe('verifier');
    expect(url.searchParams.get('state')).toBe('st');
  });

  it('google: keeps only a verified email and falls back for the name', async () => {
    const userinfo = 'https://openidconnect.googleapis.com/v1/userinfo';
    const verified = fakeFetch({
      ...token(google.tokenUrl),
      [userinfo]: json(200, { sub: 's1', email: 'a@x.io', email_verified: true }),
    });
    await expect(exchangeCode(google, verified, input)).resolves.toEqual({
      sub: 's1',
      email: 'a@x.io',
      displayName: 'a',
      avatarUrl: null,
    });
    const unverified = fakeFetch({
      ...token(google.tokenUrl),
      [userinfo]: json(200, { sub: 's1', email: 'a@x.io', name: 'Asha', picture: 'p' }),
    });
    await expect(exchangeCode(google, unverified, input)).resolves.toMatchObject({
      email: null,
      displayName: 'Asha',
      avatarUrl: 'p',
    });
    const anonymous = fakeFetch({ ...token(google.tokenUrl), [userinfo]: json(200, { sub: 's' }) });
    await expect(exchangeCode(google, anonymous, input)).resolves.toMatchObject({
      displayName: 'Google user',
    });
    const noSub = fakeFetch({ ...token(google.tokenUrl), [userinfo]: json(200, { sub: '' }) });
    await expect(exchangeCode(google, noSub, input)).rejects.toThrow(/without sub/);
    const failing = fakeFetch({ ...token(google.tokenUrl), [userinfo]: json(500, {}) });
    await expect(exchangeCode(google, failing, input)).rejects.toThrow(/500/);
  });

  it('github: uses the primary verified email only', async () => {
    const routes = (user: unknown, emails: unknown) =>
      fakeFetch({
        ...token(github.tokenUrl),
        'https://api.github.com/user': json(200, user),
        'https://api.github.com/user/emails': json(200, emails),
      });
    await expect(
      exchangeCode(
        github,
        routes({ id: 7, login: 'asha', avatar_url: 'av' }, [
          { email: 'old@x.io', primary: false, verified: true },
          { email: 'a@x.io', primary: true, verified: true },
        ]),
        input,
      ),
    ).resolves.toEqual({ sub: '7', email: 'a@x.io', displayName: 'asha', avatarUrl: 'av' });
    await expect(
      exchangeCode(
        github,
        routes({ id: 7, name: 'Asha' }, [{ email: 'a@x.io', primary: true, verified: false }]),
        input,
      ),
    ).resolves.toMatchObject({ email: null, displayName: 'Asha' });
    await expect(
      exchangeCode(github, routes({ id: 7 }, { message: 'no scope' }), input),
    ).resolves.toMatchObject({ email: null, displayName: 'GitHub user' });
    await expect(exchangeCode(github, routes({ login: 'x' }, []), input)).rejects.toThrow(
      /without id/,
    );
  });

  it('rejects a failed token exchange', async () => {
    const denied = fakeFetch({ [google.tokenUrl]: json(400, { error: 'invalid_grant' }) });
    await expect(exchangeCode(google, denied, input)).rejects.toThrow(/400/);
    const odd = fakeFetch({ [google.tokenUrl]: json(200, { token: 'x' }) });
    await expect(exchangeCode(google, odd, input)).rejects.toThrow(/200/);
  });

  it('only redirects to same-site paths', () => {
    expect(safeRedirectPath('/r/abc?x=1')).toBe('/r/abc?x=1');
    expect(safeRedirectPath('//evil.example')).toBe('/');
    expect(safeRedirectPath('/\\evil')).toBe('/');
    expect(safeRedirectPath('https://evil.example')).toBe('/');
    expect(safeRedirectPath(42)).toBe('/');
  });
});
