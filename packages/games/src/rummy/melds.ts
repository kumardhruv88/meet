import { rankOf, suitOf, type CardId } from '../cards/deck.js';

/**
 * Meld analysis for 13-card rummy. Cards of the joker rank are wild, but
 * still count as themselves inside a pure sequence. The solver tries every
 * grouping (a subset DP, fine for 13–14 cards) and reports the least
 * ungrouped points for each pure/sequence count.
 */

export type MeldKind = 'pure' | 'sequence' | 'set';
export const MAX_POINTS = 80;

export const cardPoints = (card: CardId, joker: number): number => {
  const r = rankOf(card);
  if (r === joker) return 0;
  return r >= 10 ? 10 : r;
};

function isRun(ranks: number[], wilds: number): boolean {
  const tryWith = (rs: number[]) => {
    const sorted = [...rs].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) if (sorted[i] === sorted[i - 1]) return false;
    const first = sorted[0] ?? 0;
    const lastRank = sorted[sorted.length - 1] ?? 0;
    return lastRank - first + 1 - sorted.length <= wilds;
  };
  return tryWith(ranks) || (ranks.includes(14) && tryWith(ranks.map((r) => (r === 14 ? 1 : r))));
}

/** The kind of meld these cards make, or null. */
export function meldKind(cards: CardId[], joker: number): MeldKind | null {
  if (cards.length < 3) return null;
  const suits = new Set(cards.map(suitOf));
  if (suits.size === 1 && isRun(cards.map(rankOf), 0)) return 'pure';
  const naturals = cards.filter((c) => rankOf(c) !== joker);
  const wilds = cards.length - naturals.length;
  if (naturals.length === 0) return 'set';
  if (new Set(naturals.map(suitOf)).size === 1 && isRun(naturals.map(rankOf), wilds))
    return 'sequence';
  if (
    cards.length <= 4 &&
    new Set(naturals.map(rankOf)).size === 1 &&
    new Set(naturals.map(suitOf)).size === naturals.length
  )
    return 'set';
  return null;
}

export interface Analysis {
  /** Points against this hand: ungrouped cards, or all of them without the needed sequences (max 80). */
  points: number;
  /** All 13 cards grouped, with the sequences the rules need. */
  valid: boolean;
  groups: CardId[][];
}

/** flag index: pure (0/1) × sequences (0, 1, 2+). */
const flag = (pure: number, seqs: number) => pure * 3 + Math.min(seqs, 2);
const GOAL = flag(1, 2);
/** A loose joker is worth nothing but still spoils a declaration. */
const LOOSE_JOKER = 1e-3;

interface Node {
  cost: number[];
  /** The group taken out of the mask, and the flag state of what is left. */
  take: number[];
  from: number[];
}

export function analyse(hand: CardId[], joker: number): Analysis {
  const n = hand.length;
  const full = (1 << n) - 1;
  const kinds = new Int8Array(1 << n).fill(-1);
  for (let m = 1; m <= full; m++) {
    if (popcount(m) < 3) continue;
    const kind = meldKind(cardsOf(hand, m), joker);
    kinds[m] = kind === null ? -1 : kind === 'pure' ? 0 : kind === 'sequence' ? 1 : 2;
  }
  const memo = new Map<number, Node>();
  const solve = (mask: number): Node => {
    const cached = memo.get(mask);
    if (cached !== undefined) return cached;
    const node: Node = {
      cost: Array<number>(6).fill(Infinity),
      take: Array<number>(6).fill(0),
      from: Array<number>(6).fill(0),
    };
    memo.set(mask, node);
    if (mask === 0) {
      node.cost[0] = 0;
      return node;
    }
    const relax = (to: number, cost: number, take: number, from: number) => {
      if (cost < (node.cost[to] ?? Infinity)) {
        node.cost[to] = cost;
        node.take[to] = take;
        node.from[to] = from;
      }
    };
    const low = mask & -mask;
    const card = hand[31 - Math.clz32(low)] ?? 0;
    const pts = rankOf(card) === joker ? LOOSE_JOKER : cardPoints(card, joker);
    // Leave the lowest card ungrouped�
    const rest = solve(mask ^ low).cost;
    for (let f = 0; f < 6; f++) relax(f, (rest[f] ?? Infinity) + pts, low, f);
    // �or group it with any meld drawn from the remaining cards.
    const others = mask ^ low;
    for (let sub = others; ; sub = (sub - 1) & others) {
      const meld = sub | low;
      const kind = kinds[meld] ?? -1;
      if (kind >= 0) {
        const after = solve(mask ^ meld).cost;
        for (let f = 0; f < 6; f++) {
          const base = after[f] ?? Infinity;
          if (base === Infinity) continue;
          const to = kind === 2 ? f : flag(kind === 0 ? 1 : Math.floor(f / 3), (f % 3) + 1);
          relax(to, base, meld, f);
        }
      }
      if (sub === 0) break;
    }
    return node;
  };

  const top = solve(full).cost;
  const best = top[GOAL] ?? Infinity;
  const total = hand.reduce((sum, c) => sum + cardPoints(c, joker), 0);
  // Without the sequences a declaration needs, every card counts, but the
  // closest grouping is still worth showing.
  let shown = GOAL;
  if (best === Infinity)
    for (let f = 0; f < 6; f++) if ((top[f] ?? Infinity) < (top[shown] ?? Infinity)) shown = f;

  const melds: CardId[][] = [];
  const loose: CardId[] = [];
  for (let mask = full, f = shown; mask !== 0;) {
    const node = solve(mask);
    const take = node.take[f] ?? 0;
    if (popcount(take) === 1) loose.push(...cardsOf(hand, take));
    else melds.push(cardsOf(hand, take));
    f = node.from[f] ?? 0;
    mask ^= take;
  }
  return {
    points: Math.min(MAX_POINTS, best === Infinity ? total : Math.floor(best)),
    valid: best === 0,
    groups: loose.length > 0 ? [...melds, loose] : melds,
  };
}

function cardsOf(hand: CardId[], mask: number): CardId[] {
  const out: CardId[] = [];
  for (let i = 0; i < hand.length; i++) if (mask & (1 << i)) out.push(hand[i] ?? 0);
  return out;
}

function popcount(m: number): number {
  let c = 0;
  for (let x = m; x !== 0; x &= x - 1) c++;
  return c;
}
