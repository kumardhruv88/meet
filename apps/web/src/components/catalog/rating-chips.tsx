'use client';

import { useLocale, useTranslations } from 'next-intl';
import { compactCount, type TitleView } from '../../lib/catalog';

const chip =
  'inline-flex h-8 items-center gap-2 rounded-[8px] border border-white/10 bg-white/[0.06] px-2.5 text-[12px] font-semibold tabular-nums text-fg-1 backdrop-blur';

/**
 * Ratings side by side (docs/19 §4): IMDb with votes, Rotten Tomatoes (fresh
 * or rotten), Metacritic (colored by band) and TMDB. Each chip reads out in
 * full for screen readers.
 */
export function RatingChips({ ratings }: { ratings: TitleView['ratings'] }) {
  const t = useTranslations('catalog');
  const locale = useLocale();
  const { imdb, rottenTomatoes, metacritic, tmdb } = ratings;
  if (imdb === null && rottenTomatoes === null && metacritic === null && tmdb === null) return null;

  return (
    <ul className="flex flex-wrap gap-2" aria-label={t('ratings')}>
      {imdb === null ? null : (
        <li
          className={chip}
          aria-label={t('imdbLabel', {
            value: imdb.value.toFixed(1),
            votes: imdb.votes === null ? '' : compactCount(imdb.votes, locale),
          })}
        >
          <span className="rounded-[4px] bg-[#F5C518] px-1 text-[10px] font-black leading-4 text-black">
            IMDb
          </span>
          <span aria-hidden>{imdb.value.toFixed(1)}</span>
          {imdb.votes === null ? null : (
            <span aria-hidden className="font-medium text-fg-3">
              {compactCount(imdb.votes, locale)}
            </span>
          )}
        </li>
      )}
      {rottenTomatoes === null ? null : (
        <li className={chip} aria-label={t('rtLabel', { value: rottenTomatoes })}>
          <span aria-hidden className="text-[14px] leading-none">
            {rottenTomatoes >= 60 ? '🍅' : '🤢'}
          </span>
          <span aria-hidden>{rottenTomatoes}%</span>
        </li>
      )}
      {metacritic === null ? null : (
        <li className={chip} aria-label={t('mcLabel', { value: metacritic })}>
          <span
            aria-hidden
            className={`grid size-5 place-items-center rounded-[4px] text-[10px] font-black text-white ${
              metacritic >= 61 ? 'bg-[#2e9e48]' : metacritic >= 40 ? 'bg-[#d6a10b]' : 'bg-[#d23c3c]'
            }`}
          >
            {metacritic}
          </span>
          <span aria-hidden className="font-medium text-fg-2">
            Metacritic
          </span>
        </li>
      )}
      {tmdb === null ? null : (
        <li className={chip} aria-label={t('tmdbLabel', { value: tmdb.value.toFixed(1) })}>
          <span
            aria-hidden
            className="rounded-[4px] bg-[#0d253f] px-1 text-[10px] font-black leading-4 text-[#01b4e4]"
          >
            TMDB
          </span>
          <span aria-hidden>{tmdb.value.toFixed(1)}</span>
        </li>
      )}
    </ul>
  );
}
