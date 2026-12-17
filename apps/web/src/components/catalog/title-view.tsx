'use client';

import {
  ArrowLeft,
  CalendarPlus,
  ExternalLink,
  Film,
  Loader2,
  Play,
  User,
  Users,
  X,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Link, useRouter } from '../../i18n/navigation';
import { ApiError } from '../../lib/api';
import {
  runtimeLabel,
  tmdbImage,
  viewerRegion,
  type ProviderOffer,
  type TitleView as Title,
} from '../../lib/catalog';
import { useSession } from '../../lib/session';
import { ScheduleDialog } from '../parties/schedule-dialog';
import { SaveButton } from '../watchlist/save-button';
import { FeedbackButtons, useSignal } from './feedback-buttons';
import { RatingChips } from './rating-chips';

type Load =
  { status: 'loading' } | { status: 'ready'; title: Title } | { status: 'error'; message: string };

/** A title page (docs/19 §4): backdrop hero, ratings, trailer, where to watch, cast. */
export function TitleView({ titleKey }: { titleKey: string }) {
  const t = useTranslations('catalog');
  const { request } = useSession();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [region] = useState(viewerRegion);

  useEffect(() => {
    const controller = new AbortController();
    request<Title>(`/v1/catalog/titles/${titleKey}?region=${region}`, {
      signal: controller.signal,
    }).then(
      (title) => {
        setLoad({ status: 'ready', title });
      },
      (e: unknown) => {
        if (!controller.signal.aborted)
          setLoad({
            status: 'error',
            message: e instanceof ApiError ? e.message : t('loadFailed'),
          });
      },
    );
    return () => {
      controller.abort();
    };
  }, [request, titleKey, region, t]);

  if (load.status === 'loading') return <TitleSkeleton />;
  if (load.status === 'error')
    return (
      <div className="grid min-h-[50vh] place-items-center text-center">
        <div>
          <Film aria-hidden className="mx-auto size-10 text-fg-3" />
          <p role="alert" className="mt-3 text-fg-2">
            {load.message}
          </p>
          <Link href="/discover" className="mt-4 inline-block text-sm text-accent hover:underline">
            {t('backToExplore')}
          </Link>
        </div>
      </div>
    );
  return <TitleBody title={load.title} />;
}

function TitleBody({ title }: { title: Title }) {
  const t = useTranslations('catalog');
  const [trailer, setTrailer] = useState(false);
  const [planning, setPlanning] = useState(false);
  const signal = useSignal();
  const backdrop = tmdbImage(title.backdropPath, 'w1280');
  const poster = tmdbImage(title.posterPath, 'w500');
  const facts = [
    title.year === null ? null : String(title.year),
    title.type === 'series'
      ? title.seasons === null
        ? t('series')
        : t('seasons', { count: title.seasons })
      : runtimeLabel(title.runtime),
    title.certification,
  ].filter((f): f is string => f !== null && f !== '');

  return (
    <article>
      {/* Hero: backdrop fades into the page. */}
      <div className="relative -mx-5 -mt-8 overflow-hidden sm:-mx-8 sm:-mt-12 sm:rounded-b-[28px]">
        {backdrop === null ? (
          <div className="h-[44vh] min-h-72 bg-[radial-gradient(120%_120%_at_20%_0%,#4a1520,#0b0506)]" />
        ) : (
          <img src={backdrop} alt="" className="h-[52vh] min-h-80 w-full object-cover object-top" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0f0708] via-[#0f0708]/55 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0f0708]/80 via-transparent to-transparent" />
        <Link
          href="/discover"
          className="absolute left-5 top-5 flex items-center gap-1.5 rounded-full bg-black/50 px-3 py-1.5 text-[13px] text-white backdrop-blur hover:bg-black/70 sm:left-8"
        >
          <ArrowLeft aria-hidden className="size-4" />
          {t('explore')}
        </Link>
      </div>

      <div className="relative -mt-40 grid gap-8 sm:-mt-48 md:grid-cols-[240px_1fr]">
        <div className="mx-auto w-44 md:mx-0 md:w-full">
          {poster === null ? (
            <div className="grid aspect-[2/3] place-items-center rounded-[16px] bg-white/[0.06] ring-1 ring-white/10">
              <Film aria-hidden className="size-10 text-white/40" />
            </div>
          ) : (
            <img
              src={poster}
              alt={t('posterOf', { name: title.name })}
              className="aspect-[2/3] w-full rounded-[16px] object-cover shadow-[0_24px_64px_rgb(0_0_0/0.6)] ring-1 ring-white/15"
            />
          )}
        </div>

        <div className="min-w-0 md:pt-24">
          <h1 className="text-[clamp(30px,5vw,52px)] font-semibold leading-[1.05] tracking-tight">
            {title.name}
          </h1>
          {title.originalName === null ? null : (
            <p className="mt-1 text-fg-3">{title.originalName}</p>
          )}
          <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-fg-2">
            {facts.map((f, i) => (
              <span key={f} className="flex items-center gap-2">
                {i > 0 ? (
                  <span aria-hidden className="text-fg-3">
                    ·
                  </span>
                ) : null}
                {f === title.certification ? (
                  <span className="rounded-[4px] border border-white/25 px-1.5 text-[12px]">
                    {f}
                  </span>
                ) : (
                  f
                )}
              </span>
            ))}
          </p>
          {title.genres.length === 0 ? null : (
            <ul className="mt-3 flex flex-wrap gap-1.5">
              {title.genres.map((g) => (
                <li
                  key={g}
                  className="rounded-full bg-white/[0.07] px-3 py-1 text-[12px] text-fg-2"
                >
                  {g}
                </li>
              ))}
            </ul>
          )}

          <div className="mt-5">
            <RatingChips ratings={title.ratings} />
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <WatchTogether title={title} />
            <SaveButton titleKey={title.key} />
            {title.trailerKey === null ? null : (
              <button
                type="button"
                onClick={() => {
                  setTrailer(true);
                  signal(title.key, 'trailer_view');
                }}
                className="flex h-12 items-center gap-2 rounded-[12px] border border-white/15 bg-white/[0.06] px-5 text-sm font-medium backdrop-blur transition-colors hover:bg-white/[0.12]"
              >
                <Play aria-hidden className="size-4 fill-current" />
                {t('trailer')}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPlanning(true);
              }}
              className="flex h-12 items-center gap-2 rounded-[12px] border border-white/15 bg-white/[0.06] px-5 text-sm font-medium backdrop-blur transition-colors hover:bg-white/[0.12]"
            >
              <CalendarPlus aria-hidden className="size-4" />
              {t('planParty')}
            </button>
            <FeedbackButtons titleKey={title.key} />
          </div>
          {planning ? (
            <ScheduleDialog
              titleKey={title.key}
              defaultName={t('roomName', { name: title.name }).slice(0, 80)}
              onClose={() => {
                setPlanning(false);
              }}
            />
          ) : null}

          {title.tagline === null ? null : (
            <p className="mt-8 text-[15px] italic text-fg-2">“{title.tagline}”</p>
          )}
          <p className="mt-3 max-w-2xl leading-relaxed text-fg-1/90">
            {title.overview || t('noOverview')}
          </p>
          {title.directors.length === 0 ? null : (
            <p className="mt-4 text-[13px] text-fg-3">
              {title.type === 'series' ? t('createdBy') : t('directedBy')}{' '}
              <span className="text-fg-1">{title.directors.join(', ')}</span>
            </p>
          )}
        </div>
      </div>

      <WhereToWatch watch={title.watch} />
      <Cast cast={title.cast} />

      <p className="mt-14 text-[11px] text-fg-3">{t('attribution')}</p>

      {trailer && title.trailerKey !== null ? (
        <TrailerDialog
          videoKey={title.trailerKey}
          name={title.name}
          onClose={() => {
            setTrailer(false);
          }}
        />
      ) : null}
    </article>
  );
}

/** Starts a room named after the title and goes straight to it. */
function WatchTogether({ title }: { title: Title }) {
  const t = useTranslations('catalog');
  const { request } = useSession();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setPending(true);
          setError(null);
          request<{ slug: string }>('/v1/rooms', {
            method: 'POST',
            body: { name: t('roomName', { name: title.name }).slice(0, 80) },
            headers: { 'idempotency-key': crypto.randomUUID() },
          }).then(
            (room) => {
              router.push(`/r/${room.slug}`);
            },
            (e: unknown) => {
              setPending(false);
              setError(e instanceof ApiError ? e.message : t('loadFailed'));
            },
          );
        }}
        className="flex h-12 items-center gap-2 rounded-[12px] bg-accent-solid px-6 text-sm font-semibold text-white shadow-[0_12px_32px_rgb(224_40_63/0.35)] transition-colors hover:bg-accent-solid-hover disabled:opacity-60"
      >
        {pending ? (
          <Loader2 aria-hidden className="size-4 animate-spin" />
        ) : (
          <Users aria-hidden className="size-4" />
        )}
        {t('watchTogether')}
      </button>
      {error === null ? null : (
        <p role="alert" className="mt-2 text-[12px] text-accent">
          {error}
        </p>
      )}
    </div>
  );
}

function WhereToWatch({ watch }: { watch: Title['watch'] }) {
  const t = useTranslations('catalog');
  const groups: [string, ProviderOffer[]][] =
    watch === null
      ? []
      : [
          [t('stream'), watch.flatrate],
          [t('free'), [...watch.free, ...watch.ads]],
          [t('rent'), watch.rent],
          [t('buy'), watch.buy],
        ];
  const any = groups.some(([, list]) => list.length > 0);
  return (
    <section className="mt-14" aria-labelledby="where-to-watch">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 id="where-to-watch" className="text-lg font-semibold tracking-tight">
          {t('whereToWatch')}
          {watch === null ? null : (
            <span className="ml-2 text-[13px] font-normal text-fg-3">{watch.region}</span>
          )}
        </h2>
        {watch === null || watch.link === null ? null : (
          <a
            href={watch.link}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-[12px] text-fg-3 hover:text-fg-1"
          >
            {t('viaJustWatch')}
            <ExternalLink aria-hidden className="size-3" />
          </a>
        )}
      </div>
      {!any ? (
        <p className="rounded-[14px] border border-white/10 bg-white/[0.03] p-4 text-sm text-fg-2">
          {t('notStreaming')}
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {groups.map(([label, list]) =>
            list.length === 0 ? null : (
              <div
                key={label}
                className="rounded-[14px] border border-white/10 bg-white/[0.03] p-4"
              >
                <p className="text-[12px] font-medium uppercase tracking-wider text-fg-3">
                  {label}
                </p>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {list.map((p) => {
                    const logo = tmdbImage(p.logoPath, 'w92');
                    return (
                      <li key={p.id} title={p.name}>
                        {logo === null ? (
                          <span className="grid size-11 place-items-center rounded-[10px] bg-white/10 text-[10px]">
                            {p.name.slice(0, 3)}
                          </span>
                        ) : (
                          <img
                            src={logo}
                            alt={p.name}
                            className="size-11 rounded-[10px] ring-1 ring-white/10"
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ),
          )}
        </div>
      )}
    </section>
  );
}

function Cast({ cast }: { cast: Title['cast'] }) {
  const t = useTranslations('catalog');
  if (cast.length === 0) return null;
  return (
    <section className="mt-14" aria-labelledby="cast">
      <h2 id="cast" className="mb-4 text-lg font-semibold tracking-tight">
        {t('cast')}
      </h2>
      <ul className="-mx-1 flex snap-x gap-4 overflow-x-auto px-1 pb-2">
        {cast.map((c) => {
          const photo = tmdbImage(c.profilePath, 'w185');
          return (
            <li key={`${c.name}-${c.character ?? ''}`} className="w-28 shrink-0 snap-start">
              {photo === null ? (
                <div className="grid aspect-[2/3] place-items-center rounded-[12px] bg-white/[0.05]">
                  <User aria-hidden className="size-8 text-white/30" />
                </div>
              ) : (
                <img
                  src={photo}
                  alt=""
                  loading="lazy"
                  className="aspect-[2/3] w-full rounded-[12px] object-cover"
                />
              )}
              <p className="mt-2 line-clamp-1 text-[13px] font-medium">{c.name}</p>
              {c.character === null ? null : (
                <p className="line-clamp-1 text-[12px] text-fg-3">{c.character}</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function TrailerDialog({
  videoKey,
  name,
  onClose,
}: {
  videoKey: string;
  name: string;
  onClose: () => void;
}) {
  const t = useTranslations('catalog');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('trailerOf', { name })}
      className="fixed inset-0 z-50 grid place-items-center bg-black/85 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-5xl"
        onClick={(e) => {
          e.stopPropagation();
        }}
      >
        <button
          type="button"
          autoFocus
          onClick={onClose}
          aria-label={t('close')}
          className="absolute -top-11 right-0 grid size-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
        >
          <X aria-hidden className="size-5" />
        </button>
        <iframe
          title={t('trailerOf', { name })}
          src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoKey)}?autoplay=1&rel=0&modestbranding=1`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          className="aspect-video w-full rounded-[16px] shadow-2xl"
        />
      </div>
    </div>
  );
}

function TitleSkeleton() {
  return (
    <div aria-busy="true" aria-live="polite">
      <div className="-mx-5 -mt-8 h-[52vh] min-h-80 animate-pulse bg-white/[0.04] sm:-mx-8 sm:-mt-12 sm:rounded-b-[28px]" />
      <div className="relative -mt-40 grid gap-8 md:grid-cols-[240px_1fr]">
        <div className="mx-auto aspect-[2/3] w-44 animate-pulse rounded-[16px] bg-white/[0.08] md:w-full" />
        <div className="space-y-3 md:pt-24">
          <div className="h-10 w-2/3 animate-pulse rounded bg-white/[0.08]" />
          <div className="h-4 w-1/3 animate-pulse rounded bg-white/[0.06]" />
          <div className="h-8 w-1/2 animate-pulse rounded bg-white/[0.06]" />
        </div>
      </div>
    </div>
  );
}
