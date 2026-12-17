'use client';

import { Bookmark, BookmarkCheck, Check, ListPlus, Loader2, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Link } from '../../i18n/navigation';
import { ApiError } from '../../lib/api';
import { useResource } from '../../lib/use-resource';
import { useSession } from '../../lib/session';
import type { ListSummary } from '../../lib/watchlists';

type Holding = { listId: string; itemId: string }[];

/**
 * Saves a title to the default list in one click; the chevron menu picks other
 * lists (or makes a new one), with a check on each list that holds it.
 */
export function SaveButton({ titleKey }: { titleKey: string }) {
  const t = useTranslations('lists');
  const { request } = useSession();
  const lists = useResource<{ lists: ListSummary[] }>('/v1/watchlists');
  const held = useResource<{ holding: Holding }>(`/v1/watchlists/holding?title=${titleKey}`);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent | KeyboardEvent) => {
      if (
        e instanceof KeyboardEvent ? e.key === 'Escape' : !menu.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const all = lists.data?.lists ?? [];
  const holding = held.data?.holding ?? [];
  const def = all.find((l) => l.isDefault);
  const savedInDefault = def !== undefined && holding.some((h) => h.listId === def.id);
  const ready = lists.status === 'ready' && held.status === 'ready';

  const run = (key: string, work: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    work().then(
      () => {
        setBusy(null);
        held.reload();
        lists.reload();
      },
      (e: unknown) => {
        setBusy(null);
        setError(e instanceof ApiError ? e.message : t('failed'));
      },
    );
  };

  const toggle = (listId: string) => {
    const found = holding.find((h) => h.listId === listId);
    run(listId, () =>
      found === undefined
        ? request(`/v1/watchlists/${listId}/items`, { method: 'POST', body: { titleKey } })
        : request(`/v1/watchlists/${listId}/items/${found.itemId}`, { method: 'DELETE' }),
    );
  };

  return (
    <div ref={menu} className="relative">
      <div className="flex h-12 overflow-hidden rounded-[12px] border border-white/15 bg-white/[0.06] backdrop-blur">
        <button
          type="button"
          disabled={!ready || def === undefined || busy !== null}
          aria-pressed={savedInDefault}
          onClick={() => {
            if (def !== undefined) toggle(def.id);
          }}
          className="flex items-center gap-2 px-5 text-sm font-medium transition-colors hover:bg-white/[0.12] disabled:opacity-60"
        >
          {busy !== null && busy === def?.id ? (
            <Loader2 aria-hidden className="size-4 animate-spin" />
          ) : savedInDefault ? (
            <BookmarkCheck aria-hidden className="size-4 text-accent" />
          ) : (
            <Bookmark aria-hidden className="size-4" />
          )}
          {savedInDefault ? t('saved') : t('save')}
        </button>
        <button
          type="button"
          aria-label={t('saveTo')}
          aria-expanded={open}
          aria-haspopup="menu"
          disabled={!ready}
          onClick={() => {
            setOpen((o) => !o);
          }}
          className="grid w-11 place-items-center border-l border-white/10 transition-colors hover:bg-white/[0.12] disabled:opacity-60"
        >
          <ListPlus aria-hidden className="size-4" />
        </button>
      </div>

      {open ? (
        <div
          role="menu"
          className="absolute left-0 top-14 z-30 w-72 rounded-[14px] border border-white/10 bg-surface-solid p-1.5 shadow-[0_24px_64px_rgb(0_0_0/0.55)] backdrop-blur-xl"
        >
          <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-fg-3">
            {t('saveTo')}
          </p>
          <ul className="max-h-64 overflow-y-auto">
            {all.map((list) => {
              const on = holding.some((h) => h.listId === list.id);
              return (
                <li key={list.id}>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={on}
                    disabled={busy !== null}
                    onClick={() => {
                      toggle(list.id);
                    }}
                    className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left text-sm transition-colors hover:bg-white/[0.08] disabled:opacity-60"
                  >
                    <span
                      className={`grid size-5 shrink-0 place-items-center rounded-[6px] border ${
                        on ? 'border-accent bg-accent-solid text-white' : 'border-white/25'
                      }`}
                    >
                      {busy === list.id ? (
                        <Loader2 aria-hidden className="size-3 animate-spin" />
                      ) : on ? (
                        <Check aria-hidden className="size-3" />
                      ) : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{list.name}</span>
                    <span className="text-[12px] tabular-nums text-fg-3">{list.itemCount}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-1 border-t border-white/10 pt-1">
            {creating ? (
              <form
                className="flex gap-2 p-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = name.trim();
                  if (trimmed === '') return;
                  run('new', async () => {
                    const list = await request<ListSummary>('/v1/watchlists', {
                      method: 'POST',
                      body: { name: trimmed },
                    });
                    await request(`/v1/watchlists/${list.id}/items`, {
                      method: 'POST',
                      body: { titleKey },
                    });
                    setName('');
                    setCreating(false);
                  });
                }}
              >
                <input
                  autoFocus
                  value={name}
                  maxLength={60}
                  onChange={(e) => {
                    setName(e.target.value);
                  }}
                  placeholder={t('newListName')}
                  aria-label={t('newListName')}
                  className="h-9 min-w-0 flex-1 rounded-[8px] border border-white/15 bg-black/30 px-3 text-sm outline-none focus:border-accent"
                />
                <button
                  type="submit"
                  disabled={busy !== null || name.trim() === ''}
                  className="h-9 rounded-[8px] bg-accent-solid px-3 text-sm font-medium text-white disabled:opacity-50"
                >
                  {t('create')}
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setCreating(true);
                }}
                className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-sm text-fg-2 transition-colors hover:bg-white/[0.08] hover:text-fg-1"
              >
                <Plus aria-hidden className="size-4" />
                {t('newList')}
              </button>
            )}
            <Link
              href="/lists"
              className="block rounded-[10px] px-3 py-2 text-sm text-accent hover:bg-white/[0.08]"
            >
              {t('openLists')}
            </Link>
          </div>
        </div>
      ) : null}
      {error === null ? null : (
        <p role="alert" className="mt-2 text-[12px] text-accent">
          {error}
        </p>
      )}
    </div>
  );
}
