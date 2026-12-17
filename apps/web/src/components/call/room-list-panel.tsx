'use client';

import { ListVideo, Loader2, Play, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ApiError } from '../../lib/api';
import { useResource } from '../../lib/use-resource';
import { useSession } from '../../lib/session';
import { byVotes, type ListDetail, type ListItem } from '../../lib/watchlists';
import { RealtimeError } from '../../realtime/client';
import { useRealtime, useRoomState } from '../../realtime/provider';
import { ItemRow } from '../watchlist/item-row';

/** Media the room can start directly: YouTube, or a link with its own URL. */
function playable(item: ListItem): boolean {
  if (item.mediaId === null) return false;
  return item.mediaId.startsWith('yt:') || item.url?.startsWith('https://') === true;
}

/**
 * The room's shared "up next" list (docs/11): anyone adds links, everyone
 * votes, and whoever can control playback starts the winner. Refreshes live
 * when another member changes it.
 */
export function RoomListPanel({
  slug,
  canPlay,
  onClose,
}: {
  slug: string;
  canPlay: boolean;
  onClose: () => void;
}) {
  const t = useTranslations('lists');
  const { request } = useSession();
  const { send } = useRealtime();
  const changedAt = useRoomState((s) => s.watchlistAt);
  const list = useResource<ListDetail>(`/v1/rooms/${slug}/watchlist`, changedAt);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const data = list.data;
  const items = data === undefined ? [] : byVotes(data.items.filter((i) => i.status !== 'watched'));
  const base = data === undefined ? '' : `/v1/watchlists/${data.id}`;

  const mutate = (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    work().then(
      () => {
        setBusy(false);
        list.reload();
      },
      (e: unknown) => {
        setBusy(false);
        setError(e instanceof ApiError || e instanceof RealtimeError ? e.message : t('failed'));
      },
    );
  };

  const play = (item: ListItem) => {
    const mediaId = item.mediaId;
    if (mediaId === null) return;
    mutate(async () => {
      await send(
        'sync.cmd',
        mediaId.startsWith('yt:') || item.url === null
          ? { op: 'load', mediaId }
          : { op: 'load', mediaId, src: item.url },
      );
      await send('sync.cmd', {
        op: 'play',
        position: item.progress.position ?? 0,
        delayMs: 3_000,
      });
    });
  };

  return (
    <aside
      aria-label={t('roomList')}
      className="wa-tile flex h-full min-h-0 w-full flex-col bg-[#150a0c]/90"
    >
      <div className="flex items-center justify-between px-4 pt-4">
        <h2 className="flex items-center gap-2 text-[17px] font-medium">
          <ListVideo aria-hidden className="size-4 text-accent" />
          {t('roomList')}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="grid size-8 place-items-center rounded-[8px] text-fg-2 hover:bg-white/10 hover:text-fg-1"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>
      <p className="px-4 pt-1 text-[12px] text-fg-3">{t('roomListHint')}</p>

      <form
        className="mx-4 mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const url = link.trim();
          if (url === '' || data === undefined) return;
          mutate(async () => {
            await request(`${base}/items`, { method: 'POST', body: { url } });
            setLink('');
          });
        }}
      >
        <input
          value={link}
          onChange={(e) => {
            setLink(e.target.value);
          }}
          maxLength={2048}
          placeholder={t('addLink')}
          aria-label={t('addLink')}
          className="h-9 min-w-0 flex-1 rounded-[8px] border border-white/10 bg-black/30 px-3 text-[13px] outline-none placeholder:text-fg-3 focus:border-accent"
        />
        <button
          type="submit"
          disabled={busy || link.trim() === '' || data === undefined}
          aria-label={t('add')}
          className="grid size-9 shrink-0 place-items-center rounded-[8px] bg-accent-solid text-white transition-colors hover:bg-accent-solid-hover disabled:opacity-50"
        >
          {busy ? (
            <Loader2 aria-hidden className="size-4 animate-spin" />
          ) : (
            <Plus aria-hidden className="size-4" />
          )}
        </button>
      </form>
      {error === null ? null : (
        <p role="alert" className="mx-4 mt-2 text-[12px] text-accent">
          {error}
        </p>
      )}

      <div className="mt-3 min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {list.status === 'loading' ? (
          <div className="grid place-items-center py-10">
            <Loader2 aria-label={t('loading')} className="size-5 animate-spin text-fg-3" />
          </div>
        ) : list.status === 'error' ? (
          <p role="alert" className="px-2 py-6 text-center text-[13px] text-fg-2">
            {t('failed')}
          </p>
        ) : items.length === 0 ? (
          <p className="px-4 py-10 text-center text-[13px] text-fg-3">{t('empty')}</p>
        ) : (
          <ul>
            {items.map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                compact
                disabled={busy}
                onPatch={(patch) => {
                  mutate(() =>
                    request(`${base}/items/${item.id}`, { method: 'PATCH', body: patch }),
                  );
                }}
                onRemove={() => {
                  mutate(() => request(`${base}/items/${item.id}`, { method: 'DELETE' }));
                }}
                onVote={(value) => {
                  mutate(() =>
                    request(`${base}/items/${item.id}/vote`, { method: 'PUT', body: { value } }),
                  );
                }}
                action={
                  canPlay && playable(item) ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        play(item);
                      }}
                      aria-label={t('playNow')}
                      title={t('playNow')}
                      className="grid size-8 place-items-center rounded-full bg-white text-black transition-transform hover:scale-105 disabled:opacity-50"
                    >
                      <Play aria-hidden className="size-3.5 fill-current" />
                    </button>
                  ) : null
                }
              />
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
