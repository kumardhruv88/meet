'use client';

import { Check, Loader2, Sparkles, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ApiError } from '../../lib/api';
import { useSession } from '../../lib/session';

export interface TasteProfile {
  genres: string[];
  languages: string[];
  platforms: string[];
}

export const TASTE_GENRES = [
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
/** Original languages, in their own script. */
export const TASTE_LANGUAGES: [string, string][] = [
  ['en', 'English'],
  ['hi', 'हिन्दी'],
  ['ta', 'தமிழ்'],
  ['te', 'తెలుగు'],
  ['ml', 'മലയാളം'],
  ['kn', 'ಕನ್ನಡ'],
  ['bn', 'বাংলা'],
  ['mr', 'मराठी'],
  ['ko', '한국어'],
  ['ja', '日本語'],
  ['es', 'Español'],
  ['fr', 'Français'],
];
export const TASTE_PLATFORMS: [string, string][] = [
  ['netflix', 'Netflix'],
  ['prime', 'Prime Video'],
  ['hotstar', 'JioHotstar'],
  ['sonyliv', 'SonyLIV'],
  ['zee5', 'ZEE5'],
  ['youtube', 'YouTube'],
  ['crunchyroll', 'Crunchyroll'],
  ['apple', 'Apple TV+'],
];

/**
 * First-visit taste picks (docs/19 §3.6): genres, languages and services seed
 * "For you" before there is any activity to learn from.
 */
export function TasteCard({
  initial,
  onSaved,
  onDismiss,
}: {
  initial: TasteProfile;
  onSaved: () => void;
  onDismiss: () => void;
}) {
  const t = useTranslations('catalog');
  const { request } = useSession();
  const [genres, setGenres] = useState(new Set(initial.genres));
  const [languages, setLanguages] = useState(new Set(initial.languages));
  const [platforms, setPlatforms] = useState(new Set(initial.platforms));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (set: Set<string>, update: (s: Set<string>) => void, value: string) => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    update(next);
  };

  const chip = (on: boolean, label: string, onClick: () => void) => (
    <button
      key={label}
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-all ${
        on
          ? 'bg-white text-black shadow-[0_6px_18px_rgb(255_255_255/0.12)]'
          : 'border border-white/12 bg-white/[0.04] text-fg-2 hover:-translate-y-0.5 hover:bg-white/[0.1] hover:text-fg-1'
      }`}
    >
      {on ? <Check aria-hidden className="size-3.5" /> : null}
      {label}
    </button>
  );

  return (
    <section
      aria-labelledby="taste-title"
      className="wa-chat-in relative mt-12 overflow-hidden rounded-[24px] border border-accent/25 bg-[radial-gradient(80%_120%_at_0%_0%,rgb(224_40_63/0.25)_0%,transparent_60%),linear-gradient(180deg,rgb(255_255_255/0.05),rgb(255_255_255/0.01))] p-6 sm:p-8"
    >
      <button
        type="button"
        aria-label={t('tasteLater')}
        onClick={onDismiss}
        className="absolute right-4 top-4 grid size-8 place-items-center rounded-full text-fg-3 hover:bg-white/10 hover:text-fg-1"
      >
        <X aria-hidden className="size-4" />
      </button>
      <p className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.12em] text-accent">
        <Sparkles aria-hidden className="size-3.5" />
        {t('tasteEyebrow')}
      </p>
      <h2 id="taste-title" className="mt-1 text-2xl font-semibold tracking-tight">
        {t('tasteTitle')}
      </h2>
      <p className="mt-1 max-w-xl text-sm text-fg-2">{t('tasteBody')}</p>

      <h3 className="mt-6 text-[13px] font-semibold text-fg-2">{t('tasteGenres')}</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        {TASTE_GENRES.map((g) =>
          chip(genres.has(g), t(`genre_${g}`), () => {
            toggle(genres, setGenres, g);
          }),
        )}
      </div>
      <h3 className="mt-5 text-[13px] font-semibold text-fg-2">{t('tasteLanguages')}</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        {TASTE_LANGUAGES.map(([code, label]) =>
          chip(languages.has(code), label, () => {
            toggle(languages, setLanguages, code);
          }),
        )}
      </div>
      <h3 className="mt-5 text-[13px] font-semibold text-fg-2">{t('tastePlatforms')}</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        {TASTE_PLATFORMS.map(([code, label]) =>
          chip(platforms.has(code), label, () => {
            toggle(platforms, setPlatforms, code);
          }),
        )}
      </div>

      <div className="mt-7 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy || genres.size === 0}
          onClick={() => {
            setBusy(true);
            setError(null);
            request('/v1/me/taste', {
              method: 'PUT',
              body: { genres: [...genres], languages: [...languages], platforms: [...platforms] },
            }).then(
              () => {
                setBusy(false);
                onSaved();
              },
              (e: unknown) => {
                setBusy(false);
                setError(e instanceof ApiError ? e.message : t('loadFailed'));
              },
            );
          }}
          className="flex h-11 items-center gap-2 rounded-[12px] bg-accent-solid px-6 text-sm font-semibold text-white shadow-[0_12px_32px_rgb(224_40_63/0.35)] transition-colors hover:bg-accent-solid-hover disabled:opacity-50"
        >
          {busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
          {t('tasteSave')}
        </button>
        <span className="text-[12px] text-fg-3">
          {genres.size === 0 ? t('tastePickOne') : t('tastePicked', { count: genres.size })}
        </span>
      </div>
      {error === null ? null : (
        <p role="alert" className="mt-3 text-[13px] text-accent">
          {error}
        </p>
      )}
    </section>
  );
}
