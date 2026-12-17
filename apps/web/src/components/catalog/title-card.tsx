'use client';

import { Film, Star } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '../../i18n/navigation';
import { tmdbImage, type TitleSummary } from '../../lib/catalog';

/** A poster tile: lifts on hover, opens the title page. */
export function TitleCard({
  title,
  priority = false,
  caption,
}: {
  title: TitleSummary;
  priority?: boolean;
  /** A line under the title, e.g. why it was recommended. */
  caption?: string | undefined;
}) {
  const t = useTranslations('catalog');
  const poster = tmdbImage(title.posterPath, 'w342');
  return (
    <Link
      href={`/titles/${title.key}`}
      className="group/card block rounded-[12px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
    >
      <div className="relative aspect-[2/3] overflow-hidden rounded-[12px] bg-white/[0.05] shadow-[0_12px_32px_rgb(0_0_0/0.35)] ring-1 ring-white/10 transition duration-300 group-hover/card:-translate-y-1 group-hover/card:shadow-[0_20px_48px_rgb(224_40_63/0.25)] group-hover/card:ring-white/25">
        {poster === null ? (
          <div className="grid size-full place-items-center bg-gradient-to-br from-[#3a1418] to-black p-3 text-center">
            <Film aria-hidden className="size-8 text-white/40" />
          </div>
        ) : (
          <img
            src={poster}
            alt=""
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            className="size-full object-cover transition duration-500 group-hover/card:scale-[1.04]"
          />
        )}
        {title.tmdbRating === null ? null : (
          <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white backdrop-blur">
            <Star aria-hidden className="size-3 fill-[#F5C518] text-[#F5C518]" />
            {title.tmdbRating.toFixed(1)}
          </span>
        )}
        <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/70 to-transparent opacity-0 transition-opacity group-hover/card:opacity-100" />
      </div>
      <p className="mt-2 line-clamp-1 text-[13px] font-medium text-fg-1">{title.name}</p>
      {caption === undefined ? (
        <p className="text-[12px] text-fg-3">
          {title.year ?? '—'} · {title.type === 'movie' ? t('movie') : t('series')}
        </p>
      ) : (
        <p className="line-clamp-1 text-[12px] text-accent/90">{caption}</p>
      )}
    </Link>
  );
}

export function TitleCardSkeleton() {
  return (
    <div aria-hidden>
      <div className="aspect-[2/3] animate-pulse rounded-[12px] bg-white/[0.06]" />
      <div className="mt-2 h-3 w-3/4 animate-pulse rounded bg-white/[0.06]" />
      <div className="mt-1.5 h-3 w-1/3 animate-pulse rounded bg-white/[0.04]" />
    </div>
  );
}
