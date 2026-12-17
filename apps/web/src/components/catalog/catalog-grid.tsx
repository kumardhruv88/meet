'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { ApiError } from '../../lib/api';
import type { TitleSummary } from '../../lib/catalog';
import { useSession } from '../../lib/session';
import { TitleCard, TitleCardSkeleton } from './title-card';

export type Load =
  | { status: 'loading' }
  | { status: 'ready'; items: TitleSummary[] }
  | { status: 'error'; message: string };

export function useCatalog(path: string | null): Load {
  const { request } = useSession();
  const t = useTranslations('catalog');
  const [state, setState] = useState<{ path: string | null; load: Load }>({
    path,
    load: { status: 'loading' },
  });
  // A new path starts loading straight away (derived, no effect needed).
  const current = state.path === path ? state.load : { status: 'loading' as const };

  useEffect(() => {
    if (path === null) return;
    const controller = new AbortController();
    request<{ results: TitleSummary[] }>(path, { signal: controller.signal }).then(
      (r) => {
        setState({ path, load: { status: 'ready', items: r.results } });
      },
      (e: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          path,
          load: { status: 'error', message: e instanceof ApiError ? e.message : t('loadFailed') },
        });
      },
    );
    return () => {
      controller.abort();
    };
  }, [path, request, t]);
  return current;
}

export function Row({ title, path }: { title: string; path: string }) {
  const load = useCatalog(path);
  return (
    <section className="mt-10" aria-label={title}>
      <h2 className="mb-4 text-lg font-semibold tracking-tight">{title}</h2>
      <Grid load={load} />
    </section>
  );
}

export function Grid({ load }: { load: Load }) {
  const t = useTranslations('catalog');
  if (load.status === 'error')
    return (
      <p
        role="alert"
        className="rounded-[12px] border border-white/10 bg-white/[0.03] p-4 text-sm text-fg-2"
      >
        {load.message}
      </p>
    );
  if (load.status === 'ready' && load.items.length === 0)
    return <p className="text-sm text-fg-3">{t('noResults')}</p>;
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
      {load.status === 'loading'
        ? Array.from({ length: 12 }, (_, i) => (
            <li key={i}>
              <TitleCardSkeleton />
            </li>
          ))
        : load.items.slice(0, 18).map((item, i) => (
            <li
              key={item.key}
              className="wa-chat-in"
              style={{ animationDelay: `${String(Math.min(i, 12) * 25)}ms` }}
            >
              <TitleCard title={item} priority={i < 6} />
            </li>
          ))}
    </ul>
  );
}
