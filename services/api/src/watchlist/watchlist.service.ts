import { Inject, Injectable } from '@nestjs/common';
import {
  WatchlistsRepository,
  type Db,
  type ItemProgress,
  type ItemRecord,
  type ItemStatus,
  type Watchlist,
} from '@watchalong/db';
import { parseSource } from '@watchalong/protocol';
import { CatalogService } from '../catalog/catalog.service.js';
import { keyOfExternal } from '../catalog/tmdb.js';
import { fail } from '../common/http.js';
import type { RoomBus } from '../realtime/room-bus.js';
import { BUS, DB } from '../tokens.js';

/** Most lists a user may own (the default one included). */
export const MAX_LISTS = 20;
/** Most items on one list. */
export const MAX_ITEMS = 500;

export interface ListView {
  id: string;
  name: string;
  isDefault: boolean;
  roomId: string | null;
  itemCount: number;
  createdAt: number;
}

export interface ItemView {
  id: string;
  status: ItemStatus;
  rating: number | null;
  note: string;
  progress: ItemProgress;
  position: number;
  addedAt: number;
  watchedAt: number | null;
  addedById: string | null;
  /** Sum of up and down votes (room lists). */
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

export type NewItemInput =
  | { titleKey: string }
  | { url: string; label?: string | undefined }
  | { mediaId: string; url?: string | undefined; label?: string | undefined };

export interface ItemPatch {
  status?: ItemStatus | undefined;
  rating?: number | null | undefined;
  note?: string | undefined;
  progress?:
    | { position?: number | undefined; season?: number | undefined; episode?: number | undefined }
    | undefined;
  /** Move right after this item; null moves it to the top. */
  afterId?: string | null | undefined;
}

const num = (d: { toNumber(): number } | null | undefined) =>
  d === null || d === undefined ? null : d.toNumber();

export function itemView(item: ItemRecord, userId: string): ItemView {
  const t = item.title;
  const mine = item.votes.find((v) => v.userId === userId)?.value ?? 0;
  return {
    id: item.id,
    status: item.status as ItemStatus,
    rating: item.rating,
    note: item.note,
    progress: item.progress as ItemProgress,
    position: item.position,
    addedAt: item.addedAt.getTime(),
    watchedAt: item.watchedAt?.getTime() ?? null,
    addedById: item.addedById,
    score: item.votes.reduce((sum, v) => sum + v.value, 0),
    myVote: mine > 0 ? 1 : mine < 0 ? -1 : 0,
    title:
      t === null
        ? null
        : {
            key: keyOfExternal(t.externalId),
            type: t.type as 'movie' | 'series',
            name: t.name,
            year: t.year,
            runtime: t.runtime,
            posterPath: t.posterPath,
            backdropPath: t.backdropPath,
            imdb: num(t.ratings?.imdbRating),
            tmdb: num(t.ratings?.tmdbRating),
          },
    url: item.url,
    mediaId: item.mediaId,
    label: item.label,
  };
}

const listView = (list: Watchlist, itemCount: number): ListView => ({
  id: list.id,
  name: list.name,
  isDefault: list.isDefault,
  roomId: list.roomId,
  itemCount,
  createdAt: list.createdAt.getTime(),
});

/**
 * Personal and room watchlists (docs/11). Personal lists belong to their owner;
 * a room's list is shared by its members, who vote on what to watch next.
 * Changes to a room list are announced on the room socket so open panels refresh.
 */
@Injectable()
export class WatchlistService {
  private readonly lists: WatchlistsRepository;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(BUS) private readonly bus: RoomBus,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {
    this.lists = new WatchlistsRepository(db);
  }

  async mine(userId: string): Promise<ListView[]> {
    await this.lists.defaultFor(userId);
    const rows = await this.lists.listsOf(userId);
    return rows.map((l) => listView(l, l._count.items));
  }

  async create(userId: string, name: string): Promise<ListView> {
    const count = await this.db.watchlist.count({ where: { ownerId: userId } });
    if (count >= MAX_LISTS) fail('CONFLICT', `You can have up to ${MAX_LISTS} lists.`);
    return listView(await this.lists.create(userId, name), 0);
  }

  async get(userId: string, id: string) {
    const list = await this.access(userId, id);
    return this.withItems(list, userId);
  }

  async defaultList(userId: string) {
    return this.withItems(await this.lists.defaultFor(userId), userId);
  }

  async roomList(userId: string, slug: string) {
    const room = await this.db.room.findUnique({ where: { slug } });
    if (room?.archivedAt !== null) fail('NOT_FOUND', 'Room not found.');
    await this.requireMember(room.id, userId);
    return this.withItems(await this.lists.forRoom(room.id, room.name), userId);
  }

  async rename(userId: string, id: string, name: string): Promise<ListView> {
    const list = await this.access(userId, id);
    if (list.roomId !== null) fail('FORBIDDEN', 'A room list takes the room’s name.');
    const renamed = await this.lists.rename(id, name);
    const count = await this.db.watchlistItem.count({ where: { watchlistId: id } });
    return listView(renamed, count);
  }

  async remove(userId: string, id: string): Promise<void> {
    const list = await this.access(userId, id);
    if (list.isDefault) fail('FORBIDDEN', 'Your default list can’t be deleted.');
    if (list.roomId !== null) fail('FORBIDDEN', 'A room list can’t be deleted.');
    await this.lists.remove(id);
  }

  /** Adds a title, link or room media; adding it again returns the existing item. */
  async addItem(
    userId: string,
    listId: string,
    input: NewItemInput,
  ): Promise<{ item: ItemView; created: boolean }> {
    const list = await this.access(userId, listId);
    const count = await this.db.watchlistItem.count({ where: { watchlistId: list.id } });
    if (count >= MAX_ITEMS) fail('CONFLICT', `A list holds up to ${MAX_ITEMS} items.`);

    let target: { titleId?: string; url?: string | null; mediaId?: string | null };
    let label: string | null = null;
    if ('titleKey' in input) {
      target = { titleId: await this.catalog.ensure(input.titleKey) };
    } else if ('mediaId' in input) {
      target = { mediaId: input.mediaId, url: input.url ?? null };
      label = input.label ?? null;
    } else {
      const source = parseSource(input.url);
      const mediaId =
        source.kind === 'youtube' || source.kind === 'direct'
          ? source.mediaId
          : source.kind === 'share'
            ? (source.sync?.mediaId ?? null)
            : null;
      if (source.kind === 'unknown')
        fail('VALIDATION_FAILED', 'That link isn’t something we can play.');
      target = { url: input.url.trim(), mediaId };
      label = input.label ?? (source.kind === 'direct' ? source.name : null);
    }

    const { item, created } = await this.lists.addItem({
      watchlistId: list.id,
      addedById: userId,
      ...target,
      label,
    });
    if (created) await this.changed(list);
    return { item: itemView(item, userId), created };
  }

  async updateItem(
    userId: string,
    listId: string,
    itemId: string,
    patch: ItemPatch,
  ): Promise<ItemView> {
    const list = await this.access(userId, listId);
    await this.itemOf(list.id, itemId);
    const { afterId, ...fields } = patch;
    let record: ItemRecord | null = null;
    if (afterId !== undefined) {
      if (afterId !== null) await this.itemOf(list.id, afterId);
      record = await this.lists.moveItem(itemId, afterId);
    }
    const changes = Object.fromEntries(
      Object.entries(fields).filter(([, v]) => v !== undefined),
    ) as Parameters<WatchlistsRepository['updateItem']>[1];
    if (Object.keys(changes).length > 0) record = await this.lists.updateItem(itemId, changes);
    record ??= await this.itemOf(list.id, itemId);
    await this.changed(list);
    return itemView(record, userId);
  }

  async removeItem(userId: string, listId: string, itemId: string): Promise<void> {
    const list = await this.access(userId, listId);
    await this.itemOf(list.id, itemId);
    await this.lists.removeItem(itemId);
    await this.changed(list);
  }

  async vote(userId: string, listId: string, itemId: string, value: -1 | 0 | 1): Promise<ItemView> {
    const list = await this.access(userId, listId);
    if (list.roomId === null) fail('FORBIDDEN', 'Votes are for room lists.');
    await this.itemOf(list.id, itemId);
    await this.lists.vote(itemId, userId, value);
    await this.changed(list);
    return itemView(await this.itemOf(list.id, itemId), userId);
  }

  /** Which of the user's lists already hold this title, and as which item (the Save menu). */
  async holding(userId: string, titleKey: string): Promise<{ listId: string; itemId: string }[]> {
    const [type, id] = titleKey.split('-');
    const rows = await this.db.watchlistItem.findMany({
      where: {
        watchlist: { ownerId: userId },
        title: { source: 'tmdb', externalId: `${type ?? ''}:${id ?? ''}` },
      },
      select: { id: true, watchlistId: true },
    });
    return rows.map((r) => ({ listId: r.watchlistId, itemId: r.id }));
  }

  // ---- internals ------------------------------------------------------------

  private async withItems(list: Watchlist, userId: string) {
    const items = await this.lists.items(list.id);
    return { ...listView(list, items.length), items: items.map((i) => itemView(i, userId)) };
  }

  /** The list if this user may use it; anything else looks like it doesn't exist. */
  private async access(userId: string, id: string): Promise<Watchlist> {
    const list = await this.lists.find(id);
    if (list === null) fail('NOT_FOUND', 'List not found.');
    if (list.ownerId === userId) return list;
    if (list.roomId !== null && (await this.isMember(list.roomId, userId))) return list;
    fail('NOT_FOUND', 'List not found.');
  }

  private async itemOf(listId: string, itemId: string): Promise<ItemRecord> {
    const item = await this.lists.item(itemId);
    if (item?.watchlistId !== listId) fail('NOT_FOUND', 'Item not found.');
    return item;
  }

  private async isMember(roomId: string, userId: string): Promise<boolean> {
    const member = await this.db.roomMember.findUnique({
      where: { roomId_userId: { roomId, userId } },
    });
    return member !== null && !member.banned;
  }

  private async requireMember(roomId: string, userId: string): Promise<void> {
    if (!(await this.isMember(roomId, userId))) fail('FORBIDDEN', 'You are not in this room.');
  }

  private async changed(list: Watchlist): Promise<void> {
    if (list.roomId === null) return;
    await this.bus.broadcast(list.roomId, { t: 'watchlist.changed', d: { watchlistId: list.id } });
  }
}
