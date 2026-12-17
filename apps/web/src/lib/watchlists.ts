/**
 * Watchlist types (mirroring `/v1/watchlists/*`) and display helpers.
 */

export type ItemStatus = 'want' | 'watching' | 'watched' | 'dropped';

export const ITEM_STATUSES: readonly ItemStatus[] = ['want', 'watching', 'watched', 'dropped'];

export interface ListSummary {
  id: string;
  name: string;
  isDefault: boolean;
  roomId: string | null;
  itemCount: number;
  createdAt: number;
}

export interface ListItem {
  id: string;
  status: ItemStatus;
  rating: number | null;
  note: string;
  progress: { position?: number; season?: number; episode?: number };
  position: number;
  addedAt: number;
  watchedAt: number | null;
  addedById: string | null;
  score: number;
  myVote: -1 | 0 | 1;
  title: {
    key: string;
    type: 'movie' | 'series';
    name: string;
    year: number | null;
    runtime: number | null;
    posterPath: string | null;
    backdropPath: string | null;
    imdb: number | null;
    tmdb: number | null;
  } | null;
  url: string | null;
  mediaId: string | null;
  label: string | null;
}

export interface ListDetail extends ListSummary {
  items: ListItem[];
}

/** What to call an item: the title, its label, or the link's host. */
export function itemName(item: ListItem): string {
  if (item.title !== null) return item.title.name;
  if (item.label !== null) return item.label;
  if (item.url !== null) {
    try {
      return new URL(item.url).hostname.replace(/^www\./, '');
    } catch {
      return item.url;
    }
  }
  return item.mediaId ?? '';
}

/** A YouTube thumbnail for `yt:` items without a catalog title. */
export function itemThumb(item: ListItem): string | null {
  const yt = /^yt:([\w-]{11})$/.exec(item.mediaId ?? '');
  return yt === null ? null : `https://i.ytimg.com/vi/${yt[1] ?? ''}/hqdefault.jpg`;
}

/** Room lists: most votes first, then oldest first (what the room wanted earliest). */
export function byVotes(items: readonly ListItem[]): ListItem[] {
  return [...items].sort((a, b) => b.score - a.score || a.addedAt - b.addedAt);
}

/** `1:02:03` / `4:05` progress label. */
export function progressLabel(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${String(h)}:${String(m).padStart(2, '0')}:${sec}` : `${String(m)}:${sec}`;
}
