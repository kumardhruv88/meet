'use client';

import { Search, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { ApiError } from '../../lib/api';
import { viewerRegion, type TitleSummary } from '../../lib/catalog';
import { useSession } from '../../lib/session';
import { TitleCard, TitleCardSkeleton } from './title-card';

type Load =
  | { status: 'loading' }
  | { status: 'ready'; items: TitleSummary[] }
  | { status: 'error'; message: string };

function useCatalog(path: string | null): Load {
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

function Row({ title, path }: { title: string; path: string }) {
  const load = useCatalog(path);
  return (
    <section className="mt-10" aria-label={title}>
      <h2 className="mb-4 text-lg font-semibold tracking-tight">{title}</h2>
      <Grid load={load} />
    </section>
  );
}

function Grid({ load }: { load: Load }) {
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

/** Search the catalog, or browse what is trending this week. */
export function ExploreView() {
  const t = useTranslations('catalog');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [region] = useState(viewerRegion);

  useEffect(() => {
    const id = setTimeout(() => {
      setDebounced(query.trim());
    }, 300);
    return () => {
      clearTimeout(id);
    };
  }, [query]);

  const searching = debounced.length > 0;
  const results = useCatalog(
    searching ? `/v1/catalog/search?q=${encodeURIComponent(debounced)}` : null,
  );

  return (
    <div>
      <div className="relative overflow-hidden rounded-[24px] border border-white/10 bg-[radial-gradient(120%_120%_at_0%_0%,#4a1520_0%,#1a0c0e_50%,#0b0506_100%)] px-6 py-10 sm:px-10 sm:py-14">
        <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-[#ff4545]/15 blur-3xl" />
        <h1 className="relative max-w-xl text-[clamp(28px,4.5vw,44px)] font-semibold leading-[1.1] tracking-tight">
          {t('heroTitle')}
        </h1>
        <p className="relative mt-3 max-w-lg text-fg-2">{t('heroBody')}</p>
        <label className="relative mt-7 flex h-14 max-w-xl items-center gap-3 rounded-[14px] border border-white/15 bg-black/40 px-4 backdrop-blur transition-colors focus-within:border-accent">
          <Search aria-hidden className="size-5 shrink-0 text-fg-3" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
            placeholder={t('searchPlaceholder')}
            aria-label={t('searchPlaceholder')}
            maxLength={100}
            className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-fg-3 [&::-webkit-search-cancel-button]:hidden"
          />
          {query === '' ? null : (
            <button
              type="button"
              aria-label={t('clear')}
              onClick={() => {
                setQuery('');
              }}
              className="grid size-8 place-items-center rounded-full text-fg-2 hover:bg-white/10"
            >
              <X aria-hidden className="size-4" />
            </button>
          )}
        </label>
      </div>

      {searching ? (
        <section
          className="mt-10"
          aria-live="polite"
          aria-label={t('resultsFor', { q: debounced })}
        >
          <h2 className="mb-4 text-lg font-semibold tracking-tight">
            {t('resultsFor', { q: debounced })}
          </h2>
          <Grid load={results} />
        </section>
      ) : (
        <>
          <Row
            title={t('trendingMovies')}
            path={`/v1/catalog/lists/trending?type=movie&region=${region}`}
          />
          <Row
            title={t('trendingSeries')}
            path={`/v1/catalog/lists/trending?type=tv&region=${region}`}
          />
        </>
      )}

      <p className="mt-14 text-[11px] text-fg-3">{t('attribution')}</p>
    </div>
  );
}
