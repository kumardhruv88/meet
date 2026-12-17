import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, formText, oauthStartUrl, type Session } from './api';
import { SessionProvider, useSession } from './session';
import { useResource } from './use-resource';

type Handler = (path: string, init: RequestInit) => Response | Promise<Response>;

const json = (status: number, body: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const user = { id: 'u1', username: 'asha', displayName: 'Asha', avatarUrl: null, isGuest: false };
const session = (token: string): Session => ({ accessToken: token, user });

let handler: Handler;
const fetchMock = vi.fn((input: string, init: RequestInit) =>
  Promise.resolve(handler(new URL(input).pathname + new URL(input).search, init)),
);

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const authOf = (init: RequestInit) => (init.headers as Record<string, string>).authorization;

describe('api', () => {
  it('sends JSON with the token and returns the body', async () => {
    handler = (path, init) => {
      expect(path).toBe('/v1/rooms');
      expect(init.method).toBe('POST');
      expect(init.body).toBe('{"name":"x"}');
      expect(authOf(init)).toBe('Bearer tok');
      return json(201, { slug: 'abc' });
    };
    await expect(
      api('/v1/rooms', { method: 'POST', body: { name: 'x' }, token: 'tok' }),
    ).resolves.toEqual({ slug: 'abc' });
  });

  it('turns problems, bad bodies and network failures into ApiError', async () => {
    handler = () => json(409, { code: 'ROOM_FULL', detail: 'Full up.' });
    await expect(api('/x')).rejects.toMatchObject({
      status: 409,
      code: 'ROOM_FULL',
      message: 'Full up.',
    });
    handler = () => new Response('<html>', { status: 502 });
    await expect(api('/x')).rejects.toMatchObject({ status: 502, code: 'UNKNOWN' });
    handler = () => json(403, { title: 'Not allowed' });
    await expect(api('/x')).rejects.toMatchObject({ message: 'Not allowed' });
    handler = () => {
      throw new TypeError('offline');
    };
    const error = await api('/x').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK' });
  });

  it('passes aborts through and returns nothing for 204', async () => {
    handler = () => new Response(null, { status: 204 });
    await expect(api('/x', { method: 'DELETE' })).resolves.toBeUndefined();
    handler = () => {
      throw new DOMException('aborted', 'AbortError');
    };
    await expect(api('/x', { signal: new AbortController().signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  it('builds OAuth links and reads form fields', () => {
    expect(oauthStartUrl('github', '/r/a b')).toMatch(
      /\/v1\/auth\/oauth\/github\/start\?redirect=%2Fr%2Fa%20b$/,
    );
    const form = document.createElement('form');
    form.innerHTML = '<input name="name" value="  Asha  " />';
    expect(formText(form, 'name')).toBe('Asha');
    expect(formText(form, 'missing')).toBe('');
  });
});

function Status() {
  const { state } = useSession();
  return (
    <p data-testid="state">
      {state.status}
      {state.status === 'signedIn' ? `:${state.accessToken}` : ''}
    </p>
  );
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <SessionProvider>{children}</SessionProvider>
);

describe('SessionProvider', () => {
  it('restores a session from the refresh cookie, and signs out', async () => {
    handler = (path) => {
      if (path === '/v1/auth/refresh') return json(200, session('a1'));
      if (path === '/v1/auth/logout') return new Response(null, { status: 204 });
      throw new Error(path);
    };
    const { result } = renderHook(() => useSession(), { wrapper });
    await waitFor(() => {
      expect(result.current.state).toMatchObject({ status: 'signedIn', accessToken: 'a1' });
    });
    await act(() => result.current.signOut());
    expect(result.current.state.status).toBe('signedOut');
  });

  it('is signed out without a valid refresh cookie, and accepts a new session', async () => {
    handler = () => json(401, { code: 'UNAUTHENTICATED' });
    render(<Status />, { wrapper });
    await waitFor(() => {
      expect(screen.getByTestId('state').textContent).toBe('signedOut');
    });

    handler = () => json(500, { code: 'INTERNAL' });
    const { result } = renderHook(() => useSession(), { wrapper });
    await waitFor(() => {
      expect(result.current.state.status).toBe('signedOut');
    });
    act(() => {
      result.current.signIn(session('g1'));
    });
    expect(result.current.state).toMatchObject({ status: 'signedIn', accessToken: 'g1' });
  });

  it('renews once on a 401 and retries the request with the new token', async () => {
    let refreshes = 0;
    handler = (path, init) => {
      if (path === '/v1/auth/refresh') {
        refreshes += 1;
        return json(200, session(`a${String(refreshes)}`));
      }
      return authOf(init) === 'Bearer a2'
        ? json(200, { ok: true })
        : json(401, { code: 'UNAUTHENTICATED' });
    };
    const { result } = renderHook(() => useSession(), { wrapper });
    await waitFor(() => {
      expect(result.current.state.status).toBe('signedIn');
    });
    await expect(result.current.request('/v1/me')).resolves.toEqual({ ok: true });
    await waitFor(() => {
      expect(result.current.state).toMatchObject({ accessToken: 'a2' });
    });
    expect(refreshes).toBe(2);
  });

  it('signs out when renewal fails, and passes other errors through', async () => {
    handler = (path) =>
      path === '/v1/auth/refresh'
        ? json(200, session('a1'))
        : path === '/v1/bad'
          ? json(400, { code: 'VALIDATION_FAILED' })
          : json(401, { code: 'UNAUTHENTICATED' });
    const { result } = renderHook(() => useSession(), { wrapper });
    await waitFor(() => {
      expect(result.current.state.status).toBe('signedIn');
    });
    await expect(result.current.request('/v1/bad')).rejects.toMatchObject({ status: 400 });

    handler = (path) =>
      path === '/v1/auth/refresh'
        ? json(401, { code: 'UNAUTHENTICATED' })
        : json(401, { code: 'UNAUTHENTICATED' });
    await expect(result.current.request('/v1/me')).rejects.toMatchObject({ status: 401 });
    await waitFor(() => {
      expect(result.current.state.status).toBe('signedOut');
    });
  });

  it('renews the access token before it expires', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let n = 0;
    handler = () => json(200, session(`t${String(++n)}`));
    const { result } = renderHook(() => useSession(), { wrapper });
    await waitFor(() => {
      expect(result.current.state).toMatchObject({ accessToken: 't1' });
    });
    await act(() => vi.advanceTimersByTimeAsync(13 * 60 * 1000));
    await waitFor(() => {
      expect(result.current.state).toMatchObject({ accessToken: 't2' });
    });
  });

  it('useSession needs the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useSession())).toThrow(/SessionProvider/);
  });
});

describe('useResource', () => {
  it('loads, reloads keeping old data, and reports errors', async () => {
    let calls = 0;
    handler = (path) => {
      if (path === '/v1/auth/refresh') return json(200, session('a1'));
      calls += 1;
      return calls === 3 ? json(500, { code: 'INTERNAL' }) : json(200, { n: calls });
    };
    const { result } = renderHook(() => useResource<{ n: number }>('/v1/rooms'), { wrapper });
    expect(result.current.status).toBe('loading');
    await waitFor(() => {
      expect(result.current).toMatchObject({ status: 'ready', data: { n: 1 } });
    });

    act(() => {
      result.current.reload();
    });
    // The previous data stays on screen while the reload runs.
    expect(result.current).toMatchObject({ status: 'ready', data: { n: 1 } });
    await waitFor(() => {
      expect(result.current).toMatchObject({ data: { n: 2 } });
    });

    act(() => {
      result.current.reload();
    });
    await waitFor(() => {
      expect(result.current.status).toBe('error');
    });
  });
});
