'use client';

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiError, type PublicUser, type RequestOptions, type Session } from './api';

type SessionState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; user: PublicUser; accessToken: string };

interface SessionContextValue {
  state: SessionState;
  /** Store a session the API just issued (magic link, guest). */
  signIn: (session: Session) => void;
  signOut: () => Promise<void>;
  /** Calls the API as the signed-in user; renews the token once on 401. */
  request: <T>(path: string, options?: Omit<RequestOptions, 'token'>) => Promise<T>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

/** Access tokens live 15 minutes; renew a little before that. */
const RENEW_AFTER_MS = 13 * 60 * 1000;

/**
 * Refresh tokens rotate and reuse revokes the whole family, so two concurrent refreshes
 * (React strict mode, two tabs mounting at once) must share one request.
 */
let inflight: Promise<Session | null> | null = null;
function refreshOnce(): Promise<Session | null> {
  inflight ??= api<Session>('/v1/auth/refresh', { method: 'POST' })
    .catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'loading' });
  const apply = useCallback((session: Session | null) => {
    setState(
      session === null
        ? { status: 'signedOut' }
        : { status: 'signedIn', user: session.user, accessToken: session.accessToken },
    );
  }, []);

  useEffect(() => {
    refreshOnce().then(apply, () => {
      apply(null);
    });
  }, [apply]);

  // Renew shortly before the access token expires; a new token restarts the timer.
  const token = state.status === 'signedIn' ? state.accessToken : null;
  useEffect(() => {
    if (token === null) return;
    const id = setTimeout(() => {
      void refreshOnce().then(apply, () => undefined);
    }, RENEW_AFTER_MS);
    return () => {
      clearTimeout(id);
    };
  }, [token, apply]);

  const tokenRef = useRef<string | null>(null);
  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  const request = useCallback(
    async <T,>(path: string, options: Omit<RequestOptions, 'token'> = {}): Promise<T> => {
      try {
        return await api<T>(path, { ...options, token: tokenRef.current ?? undefined });
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
        const renewed = await refreshOnce().catch(() => null);
        apply(renewed);
        if (renewed === null) throw error;
        tokenRef.current = renewed.accessToken;
        return api<T>(path, { ...options, token: renewed.accessToken });
      }
    },
    [apply],
  );

  const signOut = useCallback(async () => {
    await api('/v1/auth/logout', { method: 'POST' }).catch(() => undefined);
    apply(null);
  }, [apply]);

  const value = useMemo(
    () => ({ state, signIn: apply, signOut, request }),
    [state, apply, signOut, request],
  );
  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession(): SessionContextValue {
  const value = use(SessionContext);
  if (value === null) throw new Error('useSession must be used inside <SessionProvider>');
  return value;
}
