'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from './session';

export type Resource<T> =
  | { status: 'loading'; data?: undefined; reload: () => void }
  | { status: 'error'; data?: undefined; reload: () => void }
  | { status: 'ready'; data: T; reload: () => void };

/**
 * GETs an API path as the signed-in user; `reload()` refetches (after a mutation),
 * and so does a change of `version` (e.g. a realtime "this changed" signal).
 */
export function useResource<T>(path: string, version: number | string = 0): Resource<T> {
  const { request } = useSession();
  const [local, setLocal] = useState(0);
  const [result, setResult] = useState<{ key: string; ok: boolean; data?: T } | null>(null);
  const key = `${path}#${String(version)}#${String(local)}`;

  useEffect(() => {
    const controller = new AbortController();
    request<T>(path, { signal: controller.signal }).then(
      (data) => {
        setResult({ key, ok: true, data });
      },
      () => {
        if (!controller.signal.aborted) setResult({ key, ok: false });
      },
    );
    return () => {
      controller.abort();
    };
  }, [path, key, request]);

  const reload = useCallback(() => {
    setLocal((v) => v + 1);
  }, []);

  // Keep showing the last data while a reload is in flight.
  if (result === null) return { status: 'loading', reload };
  if (!result.ok)
    return result.key === key ? { status: 'error', reload } : { status: 'loading', reload };
  return { status: 'ready', data: result.data as T, reload };
}
