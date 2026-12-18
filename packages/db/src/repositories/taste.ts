import type { Db } from '../client.js';

export type FeedbackSignal = 'up' | 'down' | 'not_interested' | 'trailer_view' | 'click';

/** One thing a user did with a title, as the recommender weighs it (docs/19 §3.1). */
export interface TasteSignal {
  externalId: string;
  name: string;
  kind: FeedbackSignal | 'watched' | 'watchlist' | 'rated' | 'voted_up' | 'voted_down';
  /** 1–5 for `rated`. */
  rating?: number;
  at: Date;
}

export interface StoredEmbedding {
  externalId: string;
  vector: number[];
}

/** Feedback, derived taste signals and cached title embeddings for recommendations. */
export class TasteRepository {
  constructor(private readonly db: Db) {}

  /** Records feedback; thumbs up and down replace each other. */
  async setFeedback(userId: string, titleId: string, signal: FeedbackSignal): Promise<void> {
    const opposite = signal === 'up' ? 'down' : signal === 'down' ? 'up' : null;
    await this.db.$transaction([
      ...(opposite === null
        ? []
        : [this.db.titleFeedback.deleteMany({ where: { userId, titleId, signal: opposite } })]),
      this.db.titleFeedback.upsert({
        where: { userId_titleId_signal: { userId, titleId, signal } },
        create: { userId, titleId, signal },
        update: { createdAt: new Date() },
      }),
    ]);
  }

  async clearFeedback(userId: string, titleId: string, signal: FeedbackSignal): Promise<void> {
    await this.db.titleFeedback.deleteMany({ where: { userId, titleId, signal } });
  }

  /** This user's explicit feedback on one title (the title page's thumbs state). */
  async feedbackOn(userId: string, titleId: string): Promise<FeedbackSignal[]> {
    const rows = await this.db.titleFeedback.findMany({
      where: { userId, titleId },
      select: { signal: true },
    });
    return rows.map((r) => r.signal as FeedbackSignal);
  }

  /** Forget everything explicit (the "reset my taste" control). */
  async resetFeedback(userId: string): Promise<number> {
    const { count } = await this.db.titleFeedback.deleteMany({ where: { userId } });
    return count;
  }

  /**
   * Everything that says what this user likes: feedback, their own lists
   * (saved, watched, rated) and their votes on room lists. Newest first, capped.
   */
  async signalsOf(userId: string, limit = 300): Promise<TasteSignal[]> {
    const [feedback, items, votes] = await Promise.all([
      this.db.titleFeedback.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: limit,
        include: { title: { select: { externalId: true, name: true } } },
      }),
      this.db.watchlistItem.findMany({
        where: { titleId: { not: null }, watchlist: { ownerId: userId } },
        orderBy: { addedAt: 'desc' },
        take: limit,
        include: { title: { select: { externalId: true, name: true } } },
      }),
      this.db.watchlistVote.findMany({
        where: { userId, item: { titleId: { not: null } } },
        take: limit,
        include: { item: { include: { title: { select: { externalId: true, name: true } } } } },
      }),
    ]);
    const out: TasteSignal[] = [];
    for (const f of feedback)
      out.push({
        externalId: f.title.externalId,
        name: f.title.name,
        kind: f.signal as FeedbackSignal,
        at: f.createdAt,
      });
    for (const i of items) {
      if (i.title === null) continue;
      const base = { externalId: i.title.externalId, name: i.title.name };
      out.push({
        ...base,
        kind: i.status === 'watched' ? 'watched' : 'watchlist',
        at: i.watchedAt ?? i.addedAt,
      });
      if (i.rating !== null)
        out.push({ ...base, kind: 'rated', rating: i.rating, at: i.watchedAt ?? i.addedAt });
    }
    for (const v of votes) {
      const title = v.item.title;
      if (title === null) continue;
      out.push({
        externalId: title.externalId,
        name: title.name,
        kind: v.value > 0 ? 'voted_up' : 'voted_down',
        at: v.item.addedAt,
      });
    }
    return out.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
  }

  /**
   * Every positive implicit signal (saves, watches, thumbs-up, up-votes) for
   * collaborative filtering, newest first and capped so a nightly job stays bounded.
   */
  async interactions(
    limit = 500_000,
  ): Promise<{ userId: string; externalId: string; kind: TasteSignal['kind'] }[]> {
    const [feedback, items, votes] = await Promise.all([
      this.db.titleFeedback.findMany({
        where: { signal: 'up' },
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: { userId: true, title: { select: { externalId: true } } },
      }),
      this.db.watchlistItem.findMany({
        where: { titleId: { not: null }, watchlist: { ownerId: { not: null } } },
        orderBy: { addedAt: 'desc' },
        take: limit,
        select: {
          status: true,
          watchlist: { select: { ownerId: true } },
          title: { select: { externalId: true } },
        },
      }),
      this.db.watchlistVote.findMany({
        where: { value: { gt: 0 }, item: { titleId: { not: null } } },
        take: limit,
        select: { userId: true, item: { select: { title: { select: { externalId: true } } } } },
      }),
    ]);
    const out: { userId: string; externalId: string; kind: TasteSignal['kind'] }[] = [];
    for (const f of feedback)
      out.push({ userId: f.userId, externalId: f.title.externalId, kind: 'up' });
    for (const i of items) {
      const owner = i.watchlist.ownerId;
      if (owner === null || i.title === null) continue;
      out.push({
        userId: owner,
        externalId: i.title.externalId,
        kind: i.status === 'watched' ? 'watched' : 'watchlist',
      });
    }
    for (const v of votes) {
      const title = v.item.title;
      if (title !== null)
        out.push({ userId: v.userId, externalId: title.externalId, kind: 'voted_up' });
    }
    return out;
  }

  /** External ids of titles on this user's friends' personal lists (the "social" factor). */
  async friendsTitles(userId: string): Promise<Map<string, number>> {
    const friendships = await this.db.friendship.findMany({
      where: { status: 'accepted', OR: [{ userLowId: userId }, { userHighId: userId }] },
      select: { userLowId: true, userHighId: true },
    });
    const friends = friendships.map((f) => (f.userLowId === userId ? f.userHighId : f.userLowId));
    if (friends.length === 0) return new Map();
    const rows = await this.db.watchlistItem.findMany({
      where: { titleId: { not: null }, watchlist: { ownerId: { in: friends } } },
      select: { title: { select: { externalId: true } } },
      take: 2000,
    });
    const counts = new Map<string, number>();
    for (const r of rows) {
      const id = r.title?.externalId;
      if (id !== undefined) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  }

  async embeddings(externalIds: string[], model: string): Promise<Map<string, number[]>> {
    if (externalIds.length === 0) return new Map();
    const rows = await this.db.titleEmbedding.findMany({
      where: { externalId: { in: externalIds }, model },
      select: { externalId: true, vector: true },
    });
    return new Map(rows.map((r) => [r.externalId, r.vector]));
  }

  async saveEmbeddings(rows: StoredEmbedding[], model: string): Promise<void> {
    await this.db.$transaction(
      rows.map((r) =>
        this.db.titleEmbedding.upsert({
          where: { externalId: r.externalId },
          create: { externalId: r.externalId, model, vector: r.vector },
          update: { model, vector: r.vector },
        }),
      ),
    );
  }
}
