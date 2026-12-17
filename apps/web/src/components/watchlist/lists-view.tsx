'use client';

import { Bookmark, Check, Compass, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Link } from '../../i18n/navigation';
import { ApiError } from '../../lib/api';
import { useResource } from '../../lib/use-resource';
import { useSession } from '../../lib/session';
import {
  ITEM_STATUSES,
  type ItemStatus,
  type ListDetail,
  type ListItem,
  type ListSummary,
} from '../../lib/watchlists';
import { ItemRow, type ItemPatch } from './item-row';

type Filter = 'all' | ItemStatus;

/** `/lists`: the user's lists as tabs, the chosen list's items below (docs/11). */
export function ListsView() {
  const t = useTranslations('lists');
  const { request } = useSession();
  const lists = useResource<{ lists: ListSummary[] }>('/v1/watchlists');
  const [chosen, setChosen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const all = lists.data?.lists ?? [];
  const active = all.find((l) => l.id === chosen) ?? all[0];

  const create = () => {
    const trimmed = name.trim();
    if (trimmed === '') return;
    request<ListSummary>('/v1/watchlists', { method: 'POST', body: { name: trimmed } }).then(
      (list) => {
        setName('');
        setCreating(false);
        setChosen(list.id);
        lists.reload();
      },
      (e: unknown) => {
        setError(e instanceof ApiError ? e.message : t('failed'));
      },
    );
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-accent">
            {t('eyebrow')}
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">{t('title')}</h1>
        </div>
        <Link
          href="/discover"
          className="flex h-10 items-center gap-2 rounded-full border border-white/15 px-4 text-sm text-fg-2 transition-colors hover:bg-white/10 hover:text-fg-1"
        >
          <Compass aria-hidden className="size-4" />
          {t('findMore')}
        </Link>
      </div>

      <div
        role="tablist"
        aria-label={t('title')}
        className="-mx-5 mt-8 flex gap-2 overflow-x-auto px-5 pb-2 sm:mx-0 sm:flex-wrap sm:px-0"
      >
        {lists.status === 'loading'
          ? [0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-10 w-28 shrink-0 animate-pulse rounded-full bg-white/[0.06]"
              />
            ))
          : all.map((list) => {
              const on = list.id === active?.id;
              return (
                <button
                  key={list.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => {
                    setChosen(list.id);
                  }}
                  className={`flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors ${
                    on
                      ? 'bg-white text-black'
                      : 'border border-white/10 bg-white/[0.04] text-fg-2 hover:bg-white/[0.1] hover:text-fg-1'
                  }`}
                >
                  {list.isDefault ? <Bookmark aria-hidden className="size-3.5" /> : null}
                  {list.name}
                  <span
                    className={`text-[12px] tabular-nums ${on ? 'text-black/50' : 'text-fg-3'}`}
                  >
                    {list.itemCount}
                  </span>
                </button>
              );
            })}
        {creating ? (
          <form
            className="flex h-10 shrink-0 items-center gap-1 rounded-full border border-accent/60 bg-black/30 pl-4 pr-1"
            onSubmit={(e) => {
              e.preventDefault();
              create();
            }}
          >
            <input
              autoFocus
              value={name}
              maxLength={60}
              onChange={(e) => {
                setName(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setCreating(false);
              }}
              placeholder={t('newListName')}
              aria-label={t('newListName')}
              className="w-40 bg-transparent text-sm outline-none"
            />
            <button
              type="submit"
              aria-label={t('create')}
              className="grid size-8 place-items-center rounded-full bg-accent-solid text-white"
            >
              <Check aria-hidden className="size-4" />
            </button>
          </form>
        ) : lists.status === 'ready' ? (
          <button
            type="button"
            onClick={() => {
              setCreating(true);
            }}
            className="flex h-10 shrink-0 items-center gap-2 rounded-full border border-dashed border-white/20 px-4 text-sm text-fg-2 transition-colors hover:border-white/40 hover:text-fg-1"
          >
            <Plus aria-hidden className="size-4" />
            {t('newList')}
          </button>
        ) : null}
      </div>
      {error === null ? null : (
        <p role="alert" className="mt-2 text-[13px] text-accent">
          {error}
        </p>
      )}
      {lists.status === 'error' ? (
        <p role="alert" className="mt-10 text-center text-fg-2">
          {t('failed')}
        </p>
      ) : null}

      {active === undefined ? null : (
        <ListPanel
          key={active.id}
          summary={active}
          onChanged={lists.reload}
          onDeleted={() => {
            setChosen(null);
            lists.reload();
          }}
        />
      )}
    </div>
  );
}

function ListPanel({
  summary,
  onChanged,
  onDeleted,
}: {
  summary: ListSummary;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const t = useTranslations('lists');
  const { request } = useSession();
  const list = useResource<ListDetail>(`/v1/watchlists/${summary.id}`);
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const items = list.data?.items ?? [];
  const visible = filter === 'all' ? items : items.filter((i) => i.status === filter);
  const counts = Object.fromEntries(
    ITEM_STATUSES.map((s) => [s, items.filter((i) => i.status === s).length]),
  ) as Record<ItemStatus, number>;

  const mutate = (work: () => Promise<unknown>, after: () => void = onChanged) => {
    setBusy(true);
    setError(null);
    work().then(
      () => {
        setBusy(false);
        list.reload();
        after();
      },
      (e: unknown) => {
        setBusy(false);
        setError(e instanceof ApiError ? e.message : t('failed'));
      },
    );
  };
  const itemPath = (item: ListItem) => `/v1/watchlists/${summary.id}/items/${item.id}`;

  const move = (item: ListItem, dir: -1 | 1) => {
    const i = visible.indexOf(item);
    let afterId: string | null;
    if (dir === 1) {
      const next = visible[i + 1];
      if (next === undefined) return;
      afterId = next.id;
    } else {
      const prev = visible[i - 1];
      if (prev === undefined) return;
      afterId = items[items.indexOf(prev) - 1]?.id ?? null;
    }
    mutate(() => request(itemPath(item), { method: 'PATCH', body: { afterId } }));
  };

  return (
    <section aria-label={summary.name} className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div role="group" aria-label={t('filter')} className="flex flex-wrap gap-1">
          {(['all', ...ITEM_STATUSES] as Filter[]).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => {
                setFilter(f);
              }}
              className={`h-8 rounded-[8px] px-3 text-[13px] transition-colors ${
                filter === f ? 'bg-white/[0.12] font-medium text-fg-1' : 'text-fg-3 hover:text-fg-1'
              }`}
            >
              {f === 'all' ? t('all') : t(`status_${f}`)}
              <span className="ml-1.5 tabular-nums text-fg-3">
                {f === 'all' ? items.length : counts[f]}
              </span>
            </button>
          ))}
        </div>

        {summary.isDefault || summary.roomId !== null ? null : renaming === null ? (
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => {
                setRenaming(summary.name);
              }}
              className="flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[13px] text-fg-3 hover:bg-white/10 hover:text-fg-1"
            >
              <Pencil aria-hidden className="size-3.5" />
              {t('rename')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (window.confirm(t('confirmDelete', { name: summary.name })))
                  mutate(
                    () => request(`/v1/watchlists/${summary.id}`, { method: 'DELETE' }),
                    onDeleted,
                  );
              }}
              className="flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[13px] text-fg-3 hover:bg-white/10 hover:text-accent"
            >
              <Trash2 aria-hidden className="size-3.5" />
              {t('deleteList')}
            </button>
          </div>
        ) : (
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              const next = renaming.trim();
              if (next === '') return;
              mutate(() =>
                request(`/v1/watchlists/${summary.id}`, {
                  method: 'PATCH',
                  body: { name: next },
                }).then(() => {
                  setRenaming(null);
                }),
              );
            }}
          >
            <input
              autoFocus
              value={renaming}
              maxLength={60}
              onChange={(e) => {
                setRenaming(e.target.value);
              }}
              aria-label={t('rename')}
              className="h-8 w-44 rounded-[8px] border border-white/15 bg-black/30 px-3 text-sm outline-none focus:border-accent"
            />
            <button
              type="submit"
              aria-label={t('save')}
              className="grid size-8 place-items-center rounded-[8px] bg-accent-solid text-white"
            >
              <Check aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              aria-label={t('cancel')}
              onClick={() => {
                setRenaming(null);
              }}
              className="grid size-8 place-items-center rounded-[8px] text-fg-3 hover:bg-white/10"
            >
              <X aria-hidden className="size-4" />
            </button>
          </form>
        )}
      </div>

      {error === null ? null : (
        <p role="alert" className="mt-3 text-[13px] text-accent">
          {error}
        </p>
      )}

      {list.status === 'loading' ? (
        <div className="grid place-items-center py-20">
          <Loader2 aria-label={t('loading')} className="size-6 animate-spin text-fg-3" />
        </div>
      ) : visible.length === 0 ? (
        <EmptyList filtered={filter !== 'all' && items.length > 0} />
      ) : (
        <ul className="mt-2 divide-y divide-white/[0.06]">
          {visible.map((item) => (
            <ItemRow
              key={item.id}
              item={item}
              disabled={busy}
              onPatch={(patch: ItemPatch) => {
                mutate(() => request(itemPath(item), { method: 'PATCH', body: patch }));
              }}
              onRemove={() => {
                mutate(() => request(itemPath(item), { method: 'DELETE' }));
              }}
              onMove={(dir) => {
                move(item, dir);
              }}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function EmptyList({ filtered }: { filtered: boolean }) {
  const t = useTranslations('lists');
  return (
    <div className="mx-auto max-w-sm py-20 text-center">
      <div className="mx-auto grid size-14 place-items-center rounded-full bg-white/[0.06] ring-1 ring-white/10">
        <Bookmark aria-hidden className="size-6 text-fg-3" />
      </div>
      <p className="mt-4 font-medium">{filtered ? t('emptyFiltered') : t('empty')}</p>
      {filtered ? null : (
        <>
          <p className="mt-1 text-sm text-fg-3">{t('emptyHint')}</p>
          <Link
            href="/discover"
            className="mt-5 inline-flex h-10 items-center gap-2 rounded-[10px] bg-accent-solid px-4 text-sm font-semibold text-white hover:bg-accent-solid-hover"
          >
            <Compass aria-hidden className="size-4" />
            {t('browse')}
          </Link>
        </>
      )}
    </div>
  );
}
