'use client';

import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Film,
  Link2,
  Star,
  Trash2,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '../../i18n/navigation';
import { tmdbImage } from '../../lib/catalog';
import {
  ITEM_STATUSES,
  itemName,
  itemThumb,
  progressLabel,
  type ItemStatus,
  type ListItem,
} from '../../lib/watchlists';

export interface ItemPatch {
  status?: ItemStatus;
  rating?: number | null;
}

const STATUS_TONE: Record<ItemStatus, string> = {
  want: 'text-fg-2',
  watching: 'text-info',
  watched: 'text-success',
  dropped: 'text-fg-3',
};

/**
 * One watchlist entry: art, name, progress, status and rating. Room lists add
 * vote arrows; personal lists add reorder arrows. `compact` fits the call sidebar.
 */
export function ItemRow({
  item,
  compact = false,
  disabled = false,
  onPatch,
  onRemove,
  onMove,
  onVote,
  action,
}: {
  item: ListItem;
  compact?: boolean;
  disabled?: boolean;
  onPatch: (patch: ItemPatch) => void;
  onRemove: () => void;
  onMove?: ((dir: -1 | 1) => void) | undefined;
  onVote?: ((value: -1 | 0 | 1) => void) | undefined;
  /** Extra button, e.g. "Play now" in a call. */
  action?: React.ReactNode;
}) {
  const t = useTranslations('lists');
  const name = itemName(item);
  const art =
    item.title === null
      ? itemThumb(item)
      : tmdbImage(item.title.posterPath, compact ? 'w92' : 'w185');
  const position = item.progress.position ?? 0;
  const runtime = item.title?.runtime ?? null;
  const pct =
    item.status === 'watching' && runtime !== null && runtime > 0
      ? Math.min(100, (position / (runtime * 60)) * 100)
      : null;

  const media = (
    <div
      className={`relative shrink-0 overflow-hidden rounded-[8px] bg-white/[0.06] ring-1 ring-white/10 ${
        item.title === null
          ? compact
            ? 'h-10 w-[72px]'
            : 'h-[72px] w-[128px]'
          : compact
            ? 'h-[60px] w-10'
            : 'h-[96px] w-16'
      }`}
    >
      {art === null ? (
        <div className="grid size-full place-items-center">
          {item.title === null ? (
            <Link2 aria-hidden className="size-4 text-fg-3" />
          ) : (
            <Film aria-hidden className="size-4 text-fg-3" />
          )}
        </div>
      ) : (
        <img src={art} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
      )}
      {pct === null ? null : (
        <div className="absolute inset-x-0 bottom-0 h-1 bg-black/60">
          <div className="h-full bg-accent-solid" style={{ width: `${String(pct)}%` }} />
        </div>
      )}
    </div>
  );

  return (
    <li
      className={`group/item flex items-center gap-3 rounded-[12px] transition-colors hover:bg-white/[0.04] ${
        compact ? 'p-2' : 'p-3'
      } ${item.status === 'dropped' ? 'opacity-60' : ''}`}
    >
      {onVote === undefined ? null : (
        <div className="flex flex-col items-center" aria-label={t('votes', { count: item.score })}>
          <button
            type="button"
            disabled={disabled}
            aria-pressed={item.myVote === 1}
            aria-label={t('upvote')}
            onClick={() => {
              onVote(item.myVote === 1 ? 0 : 1);
            }}
            className={`grid size-6 place-items-center rounded-[6px] transition-colors hover:bg-white/10 ${
              item.myVote === 1 ? 'text-accent' : 'text-fg-3'
            }`}
          >
            <ChevronUp aria-hidden className="size-4" />
          </button>
          <span className="text-[12px] font-semibold tabular-nums">{item.score}</span>
          <button
            type="button"
            disabled={disabled}
            aria-pressed={item.myVote === -1}
            aria-label={t('downvote')}
            onClick={() => {
              onVote(item.myVote === -1 ? 0 : -1);
            }}
            className={`grid size-6 place-items-center rounded-[6px] transition-colors hover:bg-white/10 ${
              item.myVote === -1 ? 'text-info' : 'text-fg-3'
            }`}
          >
            <ChevronDown aria-hidden className="size-4" />
          </button>
        </div>
      )}

      {item.title === null ? (
        item.url === null ? (
          media
        ) : (
          <a href={item.url} target="_blank" rel="noopener noreferrer" tabIndex={-1}>
            {media}
          </a>
        )
      ) : (
        <Link href={`/titles/${item.title.key}`} tabIndex={-1}>
          {media}
        </Link>
      )}

      <div className="min-w-0 flex-1">
        {item.title === null ? (
          <p className={`truncate font-medium ${compact ? 'text-[13px]' : 'text-sm'}`}>{name}</p>
        ) : (
          <Link
            href={`/titles/${item.title.key}`}
            className={`block truncate font-medium hover:underline ${compact ? 'text-[13px]' : 'text-sm'}`}
          >
            {name}
          </Link>
        )}
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-fg-3">
          {item.title === null ? (
            <span>{t('link')}</span>
          ) : (
            <>
              <span>{item.title.year ?? '—'}</span>
              {item.title.imdb === null ? null : (
                <span className="flex items-center gap-1">
                  <Star aria-hidden className="size-3 fill-[#F5C518] text-[#F5C518]" />
                  {item.title.imdb.toFixed(1)}
                </span>
              )}
            </>
          )}
          {item.status === 'watching' && position > 0 ? (
            <span className="text-info">{t('stoppedAt', { time: progressLabel(position) })}</span>
          ) : null}
        </p>

        {compact ? null : (
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <label className="relative">
              <span className="sr-only">{t('status')}</span>
              <select
                value={item.status}
                disabled={disabled}
                onChange={(e) => {
                  onPatch({ status: e.target.value as ItemStatus });
                }}
                className={`h-8 appearance-none rounded-full border border-white/10 bg-white/[0.05] pl-3 pr-7 text-[12px] font-medium outline-none hover:bg-white/[0.1] focus-visible:border-accent ${STATUS_TONE[item.status]}`}
              >
                {ITEM_STATUSES.map((s) => (
                  <option key={s} value={s} className="bg-surface-solid text-fg-1">
                    {t(`status_${s}`)}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden
                className="pointer-events-none absolute right-2.5 top-1/2 size-3 -translate-y-1/2 text-fg-3"
              />
            </label>
            <Stars
              value={item.rating}
              disabled={disabled}
              onChange={(rating) => {
                onPatch({ rating });
              }}
            />
          </div>
        )}
      </div>

      <div
        className={`flex shrink-0 items-center gap-1 ${
          compact
            ? ''
            : 'opacity-100 sm:opacity-0 sm:group-hover/item:opacity-100 sm:group-focus-within/item:opacity-100'
        }`}
      >
        {action}
        {onMove === undefined ? null : (
          <>
            <IconButton
              label={t('moveUp')}
              disabled={disabled}
              onClick={() => {
                onMove(-1);
              }}
            >
              <ArrowUp aria-hidden className="size-4" />
            </IconButton>
            <IconButton
              label={t('moveDown')}
              disabled={disabled}
              onClick={() => {
                onMove(1);
              }}
            >
              <ArrowDown aria-hidden className="size-4" />
            </IconButton>
          </>
        )}
        <IconButton label={t('remove', { name })} disabled={disabled} onClick={onRemove}>
          <Trash2 aria-hidden className="size-4" />
        </IconButton>
      </div>
    </li>
  );
}

function IconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-8 place-items-center rounded-[8px] text-fg-3 transition-colors hover:bg-white/10 hover:text-fg-1 disabled:opacity-50"
    >
      {children}
    </button>
  );
}

/** Five tappable stars; tapping the current rating clears it. */
function Stars({
  value,
  disabled,
  onChange,
}: {
  value: number | null;
  disabled: boolean;
  onChange: (rating: number | null) => void;
}) {
  const t = useTranslations('lists');
  return (
    <div role="group" aria-label={t('yourRating')} className="flex items-center">
      {[1, 2, 3, 4, 5].map((n) => {
        const on = value !== null && n <= value;
        return (
          <button
            key={n}
            type="button"
            disabled={disabled}
            aria-label={t('rateN', { count: n })}
            aria-pressed={value === n}
            onClick={() => {
              onChange(value === n ? null : n);
            }}
            className="grid size-6 place-items-center rounded-[6px] transition-transform hover:scale-110 disabled:opacity-50"
          >
            <Star
              aria-hidden
              className={`size-3.5 ${on ? 'fill-[#F5C518] text-[#F5C518]' : 'text-white/25'}`}
            />
          </button>
        );
      })}
    </div>
  );
}
