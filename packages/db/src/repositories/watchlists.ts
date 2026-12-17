import type { Db } from '../client.js';
import { isUniqueViolation } from '../errors.js';
import type { Prisma, Title, TitleRating, Watchlist, WatchlistItem } from '../generated/client.js';

export type ItemStatus = 'want' | 'watching' | 'watched' | 'dropped';

// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- stored as JSON
export type ItemProgress = {
  /** Seconds into the media. */
  position?: number;
  season?: number;
  episode?: number;
};

export interface NewItem {
  watchlistId: string;
  addedById: string;
  titleId?: string | null;
  url?: string | null;
  mediaId?: string | null;
  label?: string | null;
}

export type ItemRecord = WatchlistItem & {
  title: (Title & { ratings: TitleRating | null }) | null;
  votes: { userId: string; value: number }[];
};

export type ListSummary = Watchlist & { _count: { items: number } };

const DEFAULT_NAME = 'My list';

const itemInclude = {
  title: { include: { ratings: true } },
  votes: { select: { userId: true, value: true } },
} as const;

/** Personal and room watchlists (docs/11). */
export class WatchlistsRepository {
  constructor(private readonly db: Db) {}

  /** The user's default list, created the first time it is needed. */
  async defaultFor(userId: string): Promise<Watchlist> {
    const found = await this.db.watchlist.findFirst({
      where: { ownerId: userId, isDefault: true },
    });
    if (found !== null) return found;
    try {
      return await this.db.watchlist.create({
        data: { ownerId: userId, name: DEFAULT_NAME, isDefault: true },
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return this.db.watchlist.findFirstOrThrow({ where: { ownerId: userId, isDefault: true } });
    }
  }

  /** The room's shared list, created on first use. */
  async forRoom(roomId: string, name: string): Promise<Watchlist> {
    const found = await this.db.watchlist.findUnique({ where: { roomId } });
    if (found !== null) return found;
    try {
      return await this.db.watchlist.create({ data: { roomId, name: name.slice(0, 60) } });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return this.db.watchlist.findUniqueOrThrow({ where: { roomId } });
    }
  }

  find(id: string): Promise<Watchlist | null> {
    return this.db.watchlist.findUnique({ where: { id } });
  }

  listsOf(userId: string): Promise<ListSummary[]> {
    return this.db.watchlist.findMany({
      where: { ownerId: userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      include: { _count: { select: { items: true } } },
    });
  }

  create(ownerId: string, name: string): Promise<Watchlist> {
    return this.db.watchlist.create({ data: { ownerId, name } });
  }

  rename(id: string, name: string): Promise<Watchlist> {
    return this.db.watchlist.update({ where: { id }, data: { name } });
  }

  async remove(id: string): Promise<void> {
    await this.db.watchlist.delete({ where: { id } });
  }

  items(watchlistId: string): Promise<ItemRecord[]> {
    return this.db.watchlistItem.findMany({
      where: { watchlistId },
      orderBy: { position: 'asc' },
      include: itemInclude,
    });
  }

  item(id: string): Promise<ItemRecord | null> {
    return this.db.watchlistItem.findUnique({ where: { id }, include: itemInclude });
  }

  /** Lists of this user that already hold the title (the Save button's state). */
  async listsHolding(userId: string, titleId: string): Promise<string[]> {
    const rows = await this.db.watchlistItem.findMany({
      where: { titleId, watchlist: { ownerId: userId } },
      select: { watchlistId: true },
    });
    return rows.map((r) => r.watchlistId);
  }

  /** Appends an item; adding the same title or media twice returns the first one. */
  async addItem(input: NewItem): Promise<{ item: ItemRecord; created: boolean }> {
    const last = await this.db.watchlistItem.findFirst({
      where: { watchlistId: input.watchlistId },
      orderBy: { position: 'desc' },
      select: { position: true },
    });
    try {
      const item = await this.db.watchlistItem.create({
        data: {
          watchlistId: input.watchlistId,
          addedById: input.addedById,
          titleId: input.titleId ?? null,
          url: input.url ?? null,
          mediaId: input.mediaId ?? null,
          label: input.label ?? null,
          position: (last?.position ?? 0) + 1,
        },
        include: itemInclude,
      });
      return { item, created: true };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const existing = await this.db.watchlistItem.findFirst({
        where: {
          watchlistId: input.watchlistId,
          OR: [
            ...(input.titleId === undefined || input.titleId === null
              ? []
              : [{ titleId: input.titleId }]),
            ...(input.mediaId === undefined || input.mediaId === null
              ? []
              : [{ mediaId: input.mediaId }]),
          ],
        },
        include: itemInclude,
      });
      if (existing === null) throw error;
      return { item: existing, created: false };
    }
  }

  async updateItem(
    id: string,
    patch: {
      status?: ItemStatus;
      rating?: number | null;
      note?: string;
      progress?: ItemProgress;
    },
    now = new Date(),
  ): Promise<ItemRecord> {
    const data: Prisma.WatchlistItemUpdateInput = {};
    if (patch.status !== undefined) {
      data.status = patch.status;
      data.watchedAt = patch.status === 'watched' ? now : null;
    }
    if (patch.rating !== undefined) data.rating = patch.rating;
    if (patch.note !== undefined) data.note = patch.note;
    if (patch.progress !== undefined) data.progress = patch.progress;
    return this.db.watchlistItem.update({ where: { id }, data, include: itemInclude });
  }

  /**
   * Moves an item right after `afterId` (or to the top when null) by giving it
   * a position between its new neighbours: one write, no renumbering.
   */
  async moveItem(id: string, afterId: string | null): Promise<ItemRecord> {
    const item = await this.db.watchlistItem.findUniqueOrThrow({ where: { id } });
    let position: number;
    if (afterId === null) {
      const first = await this.db.watchlistItem.findFirst({
        where: { watchlistId: item.watchlistId, id: { not: id } },
        orderBy: { position: 'asc' },
        select: { position: true },
      });
      position = (first?.position ?? 1) - 1;
    } else {
      const after = await this.db.watchlistItem.findFirstOrThrow({
        where: { id: afterId, watchlistId: item.watchlistId },
        select: { position: true },
      });
      const next = await this.db.watchlistItem.findFirst({
        where: { watchlistId: item.watchlistId, id: { not: id }, position: { gt: after.position } },
        orderBy: { position: 'asc' },
        select: { position: true },
      });
      position = next === null ? after.position + 1 : (after.position + next.position) / 2;
    }
    return this.db.watchlistItem.update({
      where: { id },
      data: { position },
      include: itemInclude,
    });
  }

  async removeItem(id: string): Promise<void> {
    await this.db.watchlistItem.delete({ where: { id } });
  }

  /** Up (+1), down (-1) or clear (0) this user's vote. */
  async vote(itemId: string, userId: string, value: -1 | 0 | 1): Promise<void> {
    if (value === 0) {
      await this.db.watchlistVote.deleteMany({ where: { itemId, userId } });
      return;
    }
    await this.db.watchlistVote.upsert({
      where: { itemId_userId: { itemId, userId } },
      create: { itemId, userId, value },
      update: { value },
    });
  }

  /**
   * A room stopped playing `mediaId` at `position`: the matching item on the
   * room's list moves to "watching" (or "watched" when finished) with that
   * progress. Returns how many items changed.
   */
  async recordProgress(
    roomId: string,
    mediaId: string,
    position: number,
    finished: boolean,
    now = new Date(),
  ): Promise<number> {
    const result = await this.db.watchlistItem.updateMany({
      where: { mediaId, watchlist: { roomId }, status: { not: 'watched' } },
      data: finished
        ? { status: 'watched', watchedAt: now, progress: { position } }
        : { status: 'watching', progress: { position } },
    });
    return result.count;
  }
}
