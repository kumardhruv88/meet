import type { TasteSignal } from '@watchalong/db';
import { createRng } from '@watchalong/games';
import { hashEmbedder } from './embedder.js';
import { mmr, score, tasteVector, type Candidate } from './rank.js';

/**
 * Offline evaluation (docs/19 §3.8): leave-last-out on interaction histories,
 * Recall@10 and NDCG@10 of the real ranking pipeline (taste → score → MMR).
 */
export interface EvalTitle {
  id: string;
  text: string;
  year: number;
  rating: number;
}

export interface EvalUser {
  /** Oldest first; the last one is held out. */
  history: string[];
}

export interface Metrics {
  recall: number;
  ndcg: number;
  /** Share of the catalog that appears in anyone's top 10. */
  coverage: number;
}

const THEMES: Record<string, string[]> = {
  space: ['astronaut', 'galaxy', 'starship', 'orbit', 'alien', 'planet', 'mission', 'cosmos'],
  crime: ['detective', 'murder', 'heist', 'gangster', 'police', 'mafia', 'robbery', 'informant'],
  romance: ['love', 'wedding', 'heartbreak', 'couple', 'romance', 'kiss', 'letters', 'summer'],
  horror: ['ghost', 'haunted', 'demon', 'curse', 'possessed', 'nightmare', 'blood', 'cabin'],
  sport: ['cricket', 'coach', 'match', 'tournament', 'team', 'stadium', 'champion', 'training'],
  family: ['puppy', 'grandma', 'holiday', 'kids', 'adventure', 'magic', 'treehouse', 'school'],
};

/** A deterministic synthetic catalog and users who mostly stick to one or two themes. */
export function fixture(seed = 'recs-eval-v1', titlesPerTheme = 25, users = 120) {
  const rng = createRng(seed);
  const themes = Object.keys(THEMES);
  const titles: EvalTitle[] = [];
  const byTheme = new Map<string, string[]>();
  for (const theme of themes) {
    const words = THEMES[theme] ?? [];
    for (let i = 0; i < titlesPerTheme; i++) {
      const id = `${theme}-${String(i)}`;
      const pick = () => rng.pick(words);
      titles.push({
        id,
        text: `${pick()} ${pick()} story. A ${pick()} and a ${pick()} change everything. ${pick()} ${pick()}`,
        year: 1990 + rng.int(0, 35),
        rating: 5 + rng.int(0, 40) / 10,
      });
      byTheme.set(theme, [...(byTheme.get(theme) ?? []), id]);
    }
  }
  const people: EvalUser[] = [];
  for (let u = 0; u < users; u++) {
    const main = rng.pick(themes);
    const side = rng.pick(themes);
    const history: string[] = [];
    const length = 6 + rng.int(0, 6);
    while (history.length < length) {
      const theme = rng.next() < 0.8 ? main : side;
      const id = rng.pick(byTheme.get(theme) ?? []);
      if (!history.includes(id)) history.push(id);
    }
    people.push({ history });
  }
  return { titles, users: people };
}

export async function evaluate(titles: EvalTitle[], users: EvalUser[], k = 10): Promise<Metrics> {
  const embedder = hashEmbedder();
  const vectors = new Map<string, number[]>();
  const embedded = await embedder.embed(titles.map((t) => t.text));
  titles.forEach((t, i) => vectors.set(t.id, embedded[i] ?? []));
  const now = new Date('2026-12-01T00:00:00Z');
  let hits = 0;
  let ndcg = 0;
  const shown = new Set<string>();

  for (const user of users) {
    const heldOut = user.history.at(-1);
    if (heldOut === undefined) continue;
    const seen = new Set(user.history.slice(0, -1));
    const signals: TasteSignal[] = [...seen].map((id, i) => ({
      externalId: id,
      name: id,
      kind: 'watched',
      at: new Date(now.getTime() - (seen.size - i) * 86_400_000),
    }));
    const taste = tasteVector(signals, vectors, now);
    const candidates: Candidate[] = titles
      .filter((t) => !seen.has(t.id))
      .map((t) => ({
        externalId: t.id,
        vector: vectors.get(t.id) ?? [],
        rating: t.rating,
        votes: null,
        year: t.year,
        friends: 0,
        because: null,
      }));
    const ranked = candidates.map((c) => score(c, taste, now)).sort((a, b) => b.score - a.score);
    const top = mmr(ranked.slice(0, 60), k).map((s) => s.item.externalId);
    for (const id of top) shown.add(id);
    const rank = top.indexOf(heldOut);
    if (rank >= 0) {
      hits += 1;
      ndcg += 1 / Math.log2(rank + 2);
    }
  }
  const n = users.length;
  return { recall: hits / n, ndcg: ndcg / n, coverage: shown.size / titles.length };
}
