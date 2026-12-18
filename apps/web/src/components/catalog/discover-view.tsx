'use client';

import { ChevronLeft, ChevronRight, Info, Search, Shuffle, Sparkles, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Link } from '../../i18n/navigation';
import { ApiError } from '../../lib/api';
import { tmdbImage, viewerRegion, type TitleSummary } from '../../lib/catalog';
import { useResource } from '../../lib/use-resource';
import { useSession } from '../../lib/session';
import { SaveButton } from '../watchlist/save-button';
import { Grid, useCatalog } from './catalog-grid';
import { TasteCard, type TasteProfile } from './taste-card';
import { TitleCard, TitleCardSkeleton } from './title-card';

const MOODS = ['laugh', 'thrill', 'feel', 'wonder', 'action', 'scare', 'family', 'learn'] as const;
const MOOD_EMOJI: Record<(typeof MOODS)[number], string> = {
  laugh: '😂',
  thrill: '😰',
  feel: '🥹',
  wonder: '🚀',
  action: '💥',
  scare: '👻',
  family: '🧸',
  learn: '🧠',
};
const GENRES = [
  'action',
  'comedy',
  'drama',
  'thriller',
  'horror',
  'romance',
  'scifi',
  'animation',
  'family',
  'documentary',
  'crime',
  'mystery',
] as const;
type Genre = (typeof GENRES)[number];
type Sort = 'popular' | 'rated' | 'new';

type Reason =
  | { kind: 'because'; name: string }
  | { kind: 'friends'; count: number }
  | { kind: 'acclaimed'; rating: number }
  | { kind: 'new' }
  | { kind: 'match' }
  | { kind: 'popular' };
type Recommended = TitleSummary & { reason: Reason };

interface Home {
  hero: TitleSummary[];
  rows: { id: string; results: TitleSummary[] }[];
}

/**
 * Discover (docs/19 §4): a cinematic hero carousel, "Pick for tonight" by mood,
 * genre filters and themed rows, with search on top.
 */
export function DiscoverView() {
  const t = useTranslations('catalog');
  const [region] = useState(viewerRegion);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [genre, setGenre] = useState<Genre | null>(null);
  const [type, setType] = useState<'movie' | 'tv'>('movie');
  const [sort, setSort] = useState<Sort>('popular');
  const home = useResource<Home>(`/v1/discover/home?region=${region}`);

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
  const browse = useCatalog(
    genre === null || searching
      ? null
      : `/v1/discover/browse?genre=${genre}&type=${type}&sort=${sort}`,
  );

  return (
    <div>
      <Hero titles={home.data?.hero ?? []} loading={home.status === 'loading'} />

      <label className="relative z-10 mx-auto -mt-7 flex h-14 max-w-2xl items-center gap-3 rounded-[16px] border border-white/15 bg-[#120709]/90 px-4 shadow-[0_20px_60px_rgb(0_0_0/0.5)] backdrop-blur-xl transition-colors focus-within:border-accent">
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
          <PickForTonight />

          <div
            role="group"
            aria-label={t('genres')}
            className="-mx-5 mt-12 flex gap-2 overflow-x-auto px-5 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
          >
            <Chip
              on={genre === null}
              onClick={() => {
                setGenre(null);
              }}
            >
              {t('genre_all')}
            </Chip>
            {GENRES.map((g) => (
              <Chip
                key={g}
                on={genre === g}
                onClick={() => {
                  setGenre(genre === g ? null : g);
                }}
              >
                {t(`genre_${g}`)}
              </Chip>
            ))}
          </div>

          {genre === null ? (
            home.status === 'error' ? (
              <p role="alert" className="mt-10 text-center text-fg-2">
                {t('loadFailed')}
              </p>
            ) : home.status === 'loading' ? (
              <RowSkeleton />
            ) : (
              <>
                <Personal region={region} />
                {home.data.rows.map((row) => (
                  <Shelf key={row.id} title={t(`row_${row.id}`)} items={row.results} />
                ))}
              </>
            )
          ) : (
            <section className="mt-8" aria-label={t(`genre_${genre}`)}>
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-2xl font-semibold tracking-tight">{t(`genre_${genre}`)}</h2>
                <div className="flex gap-2">
                  <Segmented
                    value={type}
                    onChange={setType}
                    options={[
                      ['movie', t('movies')],
                      ['tv', t('seriesPlural')],
                    ]}
                  />
                  <Segmented
                    value={sort}
                    onChange={setSort}
                    options={[
                      ['popular', t('sort_popular')],
                      ['rated', t('sort_rated')],
                      ['new', t('sort_new')],
                    ]}
                  />
                </div>
              </div>
              <Grid load={browse} />
            </section>
          )}
        </>
      )}

      <p className="mt-14 text-[11px] text-fg-3">{t('attribution')}</p>
    </div>
  );
}

/** Full-bleed backdrops that cross-fade every few seconds (paused on hover or focus). */
function Hero({ titles, loading }: { titles: TitleSummary[]; loading: boolean }) {
  const t = useTranslations('catalog');
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = titles.length;

  useEffect(() => {
    if (paused || count < 2) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = setInterval(() => {
      setIndex((i) => (i + 1) % count);
    }, 7000);
    return () => {
      clearInterval(id);
    };
  }, [paused, count]);

  if (loading || count === 0)
    return (
      <div className="relative -mx-5 h-[min(68vh,560px)] overflow-hidden bg-[radial-gradient(120%_120%_at_0%_0%,#4a1520_0%,#1a0c0e_50%,#0b0506_100%)] sm:mx-0 sm:rounded-[28px]">
        {loading ? <div className="absolute inset-0 animate-pulse bg-white/[0.03]" /> : null}
        <div className="absolute bottom-16 left-6 max-w-xl sm:left-12">
          <h1 className="text-[clamp(28px,4.5vw,48px)] font-semibold leading-[1.05] tracking-tight">
            {t('heroTitle')}
          </h1>
          <p className="mt-3 text-fg-2">{t('heroBody')}</p>
        </div>
      </div>
    );

  const current = titles[index % count] ?? titles[0];
  if (current === undefined) return null;
  const go = (delta: number) => {
    setIndex((i) => (i + delta + count) % count);
  };

  return (
    <section
      aria-roledescription="carousel"
      aria-label={t('featured')}
      onMouseEnter={() => {
        setPaused(true);
      }}
      onMouseLeave={() => {
        setPaused(false);
      }}
      onFocus={() => {
        setPaused(true);
      }}
      onBlur={() => {
        setPaused(false);
      }}
      className="group/hero relative -mx-5 h-[min(72vh,600px)] overflow-hidden bg-black sm:mx-0 sm:rounded-[28px]"
    >
      {titles.map((title, i) => (
        <img
          key={title.key}
          src={tmdbImage(title.backdropPath, 'w1280') ?? ''}
          alt=""
          aria-hidden
          loading={i === 0 ? 'eager' : 'lazy'}
          className={`absolute inset-0 size-full object-cover transition-[opacity,transform] duration-[1400ms] ease-out ${
            i === index % count ? 'scale-100 opacity-100' : 'scale-[1.04] opacity-0'
          }`}
        />
      ))}
      <div className="absolute inset-0 bg-gradient-to-t from-[#0b0506] via-[#0b0506]/40 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-r from-[#0b0506]/90 via-[#0b0506]/30 to-transparent" />

      <div
        key={current.key}
        aria-live="polite"
        className="wa-chat-in absolute inset-x-6 bottom-16 max-w-xl sm:left-12"
      >
        <p className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.14em] text-accent">
          <Sparkles aria-hidden className="size-3.5" />
          {t('trendingNow')}
        </p>
        <h1 className="mt-2 text-[clamp(30px,5vw,56px)] font-semibold leading-[1.02] tracking-tight drop-shadow-lg">
          {current.name}
        </h1>
        <p className="mt-2 text-[13px] text-fg-2">
          {current.year ?? '—'} · {current.type === 'movie' ? t('movie') : t('series')}
          {current.tmdbRating === null ? null : <> · ★ {current.tmdbRating.toFixed(1)}</>}
        </p>
        <p className="mt-3 line-clamp-3 max-w-lg text-[15px] leading-relaxed text-fg-1/85">
          {current.overview}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href={`/titles/${current.key}`}
            className="flex h-12 items-center gap-2 rounded-[12px] bg-white px-6 text-sm font-semibold text-black transition-transform hover:scale-[1.02]"
          >
            <Info aria-hidden className="size-4" />
            {t('details')}
          </Link>
          <SaveButton titleKey={current.key} />
        </div>
      </div>

      {count > 1 ? (
        <>
          <button
            type="button"
            aria-label={t('previous')}
            onClick={() => {
              go(-1);
            }}
            className="absolute left-3 top-1/2 hidden size-11 -translate-y-1/2 place-items-center rounded-full bg-black/40 text-white opacity-0 backdrop-blur transition-opacity hover:bg-black/60 focus-visible:opacity-100 group-hover/hero:opacity-100 sm:grid"
          >
            <ChevronLeft aria-hidden className="size-5" />
          </button>
          <button
            type="button"
            aria-label={t('next')}
            onClick={() => {
              go(1);
            }}
            className="absolute right-3 top-1/2 hidden size-11 -translate-y-1/2 place-items-center rounded-full bg-black/40 text-white opacity-0 backdrop-blur transition-opacity hover:bg-black/60 focus-visible:opacity-100 group-hover/hero:opacity-100 sm:grid"
          >
            <ChevronRight aria-hidden className="size-5" />
          </button>
          <div className="absolute bottom-6 right-6 flex gap-1.5 sm:right-12">
            {titles.map((title, i) => (
              <button
                key={title.key}
                type="button"
                aria-label={t('slide', { n: i + 1, name: title.name })}
                aria-current={i === index % count}
                onClick={() => {
                  setIndex(i);
                }}
                className={`h-1.5 rounded-full transition-all ${
                  i === index % count ? 'w-8 bg-white' : 'w-3 bg-white/35 hover:bg-white/60'
                }`}
              />
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}

/** Mood + runtime → three picks, re-rolled on demand. */
function PickForTonight() {
  const t = useTranslations('catalog');
  const { request } = useSession();
  const [mood, setMood] = useState<(typeof MOODS)[number] | null>(null);
  const [runtime, setRuntime] = useState<'any' | '120' | '90'>('any');
  const [type, setType] = useState<'movie' | 'tv'>('movie');
  const [state, setState] = useState<
    | { status: 'idle' }
    | { status: 'loading' }
    | { status: 'ready'; picks: TitleSummary[] }
    | { status: 'error'; message: string }
  >({ status: 'idle' });
  const seq = useRef(0);

  const roll = (m: (typeof MOODS)[number]) => {
    const id = ++seq.current;
    setMood(m);
    setState({ status: 'loading' });
    const params = new URLSearchParams({ mood: m, type });
    if (runtime !== 'any' && type === 'movie') params.set('maxRuntime', runtime);
    request<{ results: TitleSummary[] }>(`/v1/discover/pick?${params.toString()}`).then(
      (r) => {
        if (id === seq.current) setState({ status: 'ready', picks: r.results });
      },
      (e: unknown) => {
        if (id === seq.current)
          setState({
            status: 'error',
            message: e instanceof ApiError ? e.message : t('loadFailed'),
          });
      },
    );
  };

  return (
    <section
      aria-labelledby="pick-tonight"
      className="relative mt-12 overflow-hidden rounded-[24px] border border-white/10 bg-[radial-gradient(90%_140%_at_100%_0%,rgb(224_40_63/0.22)_0%,transparent_60%),linear-gradient(180deg,rgb(255_255_255/0.04),rgb(255_255_255/0.01))] p-6 sm:p-8"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="pick-tonight" className="text-2xl font-semibold tracking-tight">
            {t('pickTitle')}
          </h2>
          <p className="mt-1 text-sm text-fg-2">{t('pickBody')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Segmented
            value={type}
            onChange={setType}
            options={[
              ['movie', t('movies')],
              ['tv', t('seriesPlural')],
            ]}
          />
          {type === 'movie' ? (
            <Segmented
              value={runtime}
              onChange={setRuntime}
              options={[
                ['any', t('runtime_any')],
                ['120', t('runtime_120')],
                ['90', t('runtime_90')],
              ]}
            />
          ) : null}
        </div>
      </div>

      <div role="group" aria-label={t('mood')} className="mt-5 flex flex-wrap gap-2">
        {MOODS.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mood === m}
            onClick={() => {
              roll(m);
            }}
            className={`flex h-11 items-center gap-2 rounded-full px-4 text-sm font-medium transition-all ${
              mood === m
                ? 'bg-white text-black shadow-[0_8px_24px_rgb(255_255_255/0.15)]'
                : 'border border-white/10 bg-white/[0.05] text-fg-1 hover:-translate-y-0.5 hover:bg-white/[0.1]'
            }`}
          >
            <span aria-hidden className="text-base">
              {MOOD_EMOJI[m]}
            </span>
            {t(`mood_${m}`)}
          </button>
        ))}
      </div>

      <div aria-live="polite">
        {state.status === 'loading' ? (
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="aspect-video animate-pulse rounded-[16px] bg-white/[0.06]" />
            ))}
          </div>
        ) : state.status === 'error' ? (
          <p role="alert" className="mt-6 text-sm text-accent">
            {state.message}
          </p>
        ) : state.status === 'ready' ? (
          state.picks.length === 0 ? (
            <p className="mt-6 text-sm text-fg-3">{t('pickNone')}</p>
          ) : (
            <>
              <ul className="mt-6 grid gap-4 sm:grid-cols-3">
                {state.picks.map((p, i) => (
                  <li
                    key={p.key}
                    className="wa-chat-in"
                    style={{ animationDelay: `${String(i * 80)}ms` }}
                  >
                    <PickCard title={p} />
                  </li>
                ))}
              </ul>
              {mood === null ? null : (
                <button
                  type="button"
                  onClick={() => {
                    roll(mood);
                  }}
                  className="mt-5 flex h-10 items-center gap-2 rounded-full border border-white/15 px-4 text-sm text-fg-2 transition-colors hover:bg-white/10 hover:text-fg-1"
                >
                  <Shuffle aria-hidden className="size-4" />
                  {t('pickAgain')}
                </button>
              )}
            </>
          )
        ) : null}
      </div>
    </section>
  );
}

function PickCard({ title }: { title: TitleSummary }) {
  const t = useTranslations('catalog');
  const art = tmdbImage(title.backdropPath, 'w780') ?? tmdbImage(title.posterPath, 'w500');
  return (
    <Link
      href={`/titles/${title.key}`}
      className="group/pick relative block aspect-video overflow-hidden rounded-[16px] bg-white/[0.05] ring-1 ring-white/10 transition hover:-translate-y-1 hover:ring-white/30 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
    >
      {art === null ? null : (
        <img
          src={art}
          alt=""
          loading="lazy"
          className="size-full object-cover transition duration-500 group-hover/pick:scale-[1.05]"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
      <div className="absolute inset-x-4 bottom-3">
        <p className="line-clamp-1 font-semibold">{title.name}</p>
        <p className="text-[12px] text-fg-2">
          {title.year ?? '—'} · {title.type === 'movie' ? t('movie') : t('series')}
          {title.tmdbRating === null ? null : <> · ★ {title.tmdbRating.toFixed(1)}</>}
        </p>
      </div>
    </Link>
  );
}

const TASTE_DISMISSED = 'wa:taste-dismissed';

/** The taste card for new users (or when editing), then the "For you" row. */
function Personal({ region }: { region: string }) {
  const t = useTranslations('catalog');
  const taste = useResource<TasteProfile>('/v1/me/taste');
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState(false);
  const [dismissed, setDismissed] = useState(
    () => typeof window !== 'undefined' && window.localStorage.getItem(TASTE_DISMISSED) === '1',
  );
  const empty = taste.status === 'ready' && taste.data.genres.length === 0;
  const showCard = taste.status === 'ready' && (editing || (empty && !dismissed));
  return (
    <>
      {showCard ? (
        <TasteCard
          initial={taste.data}
          onSaved={() => {
            setEditing(false);
            taste.reload();
            setVersion((v) => v + 1);
          }}
          onDismiss={() => {
            setEditing(false);
            setDismissed(true);
            window.localStorage.setItem(TASTE_DISMISSED, '1');
          }}
        />
      ) : null}
      <ForYou
        region={region}
        version={version}
        onTune={
          showCard
            ? undefined
            : () => {
                setEditing(true);
              }
        }
        tuneLabel={empty ? t('tasteStart') : t('tasteEdit')}
      />
    </>
  );
}

/** Personal picks with a "why" line under each (hidden until there's something to show). */
function ForYou({
  region,
  version,
  onTune,
  tuneLabel,
}: {
  region: string;
  version: number;
  onTune: (() => void) | undefined;
  tuneLabel: string;
}) {
  const t = useTranslations('catalog');
  const recs = useResource<{ results: Recommended[] }>(
    `/v1/discover/for-you?region=${region}`,
    version,
  );
  const items = recs.data?.results ?? [];
  if (items.length === 0) return null;
  const why = (r: Reason): string => {
    switch (r.kind) {
      case 'because':
        return t('why_because', { name: r.name });
      case 'friends':
        return t('why_friends', { count: r.count });
      case 'acclaimed':
        return t('why_acclaimed', { rating: r.rating.toFixed(1) });
      default:
        return t(`why_${r.kind}`);
    }
  };
  return (
    <Shelf
      title={t('row_for_you')}
      items={items}
      caption={(item) => why((item as Recommended).reason)}
      action={
        onTune === undefined ? undefined : (
          <button
            type="button"
            onClick={onTune}
            className="mr-1 flex h-8 items-center gap-1.5 rounded-full border border-white/12 px-3 text-[12px] text-fg-2 transition-colors hover:bg-white/10 hover:text-fg-1"
          >
            <Sparkles aria-hidden className="size-3.5 text-accent" />
            {tuneLabel}
          </button>
        )
      }
    />
  );
}

/** A horizontally scrolling row with snap and arrow buttons. */
function Shelf({
  title,
  items,
  caption,
  action,
}: {
  title: string;
  items: TitleSummary[];
  caption?: (item: TitleSummary) => string;
  action?: React.ReactNode;
}) {
  const t = useTranslations('catalog');
  const track = useRef<HTMLUListElement>(null);
  const scroll = (dir: number) => {
    const el = track.current;
    if (el !== null) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' });
  };
  return (
    <section className="group/shelf mt-10" aria-label={title}>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        <div className="flex items-center gap-1">
          {action}
          <div className="hidden gap-1 sm:flex">
            <button
              type="button"
              aria-label={t('previous')}
              onClick={() => {
                scroll(-1);
              }}
              className="grid size-8 place-items-center rounded-full text-fg-3 transition-colors hover:bg-white/10 hover:text-fg-1"
            >
              <ChevronLeft aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              aria-label={t('next')}
              onClick={() => {
                scroll(1);
              }}
              className="grid size-8 place-items-center rounded-full text-fg-3 transition-colors hover:bg-white/10 hover:text-fg-1"
            >
              <ChevronRight aria-hidden className="size-4" />
            </button>
          </div>
        </div>
      </div>
      <ul
        ref={track}
        className="-mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth px-5 pb-3 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {items.slice(0, 20).map((item, i) => (
          <li
            key={item.key}
            className="w-[38%] shrink-0 snap-start sm:w-[24%] md:w-[19%] lg:w-[15.5%]"
          >
            <TitleCard title={item} priority={i < 4} caption={caption?.(item)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function RowSkeleton() {
  return (
    <div className="mt-10 flex gap-4 overflow-hidden" aria-hidden>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="w-[38%] shrink-0 sm:w-[24%] md:w-[19%] lg:w-[15.5%]">
          <TitleCardSkeleton />
        </div>
      ))}
    </div>
  );
}

function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`h-9 shrink-0 rounded-full px-4 text-[13px] font-medium transition-colors ${
        on
          ? 'bg-accent-solid text-white'
          : 'border border-white/10 bg-white/[0.04] text-fg-2 hover:bg-white/[0.1] hover:text-fg-1'
      }`}
    >
      {children}
    </button>
  );
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: [T, string][];
}) {
  return (
    <div className="flex h-9 rounded-full border border-white/10 bg-black/30 p-0.5">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => {
            onChange(v);
          }}
          className={`rounded-full px-3 text-[12px] font-medium transition-colors ${
            value === v ? 'bg-white/[0.14] text-fg-1' : 'text-fg-3 hover:text-fg-1'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
