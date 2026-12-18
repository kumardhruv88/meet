import { fullDeck, rankOf, suitOf, type CardId } from '../cards/deck.js';
import { gameError, type Game, type PlayerId } from '../core/game.js';
import { createRng } from '../core/rng.js';
import { analyse, cardPoints, MAX_POINTS } from './melds.js';

/**
 * 13-card points rummy. Draw from the stock or the discard pile, then
 * discard. Declare by discarding your 14th card when the other 13 form
 * groups with at least two sequences, one of them pure. A wrong declaration
 * costs 80 points; dropping before your first draw costs 20, later 40.
 * Lowest points wins; the declarer scores zero.
 */

export const HAND_SIZE = 13;
export const FIRST_DROP = 20;
export const MIDDLE_DROP = 40;

export type RummyStatus = 'playing' | 'dropped' | 'invalid' | 'won';

export interface RummyPlayer {
  id: PlayerId;
  hand: CardId[];
  status: RummyStatus;
  /** Draws so far (a drop before the first costs less). */
  draws: number;
  score: number | null;
}

export type RummyEvent =
  | { type: 'draw'; player: PlayerId; from: 'stock' | 'discard'; card: CardId | null }
  | { type: 'discard'; player: PlayerId; card: CardId }
  | { type: 'declare'; player: PlayerId; valid: boolean }
  | { type: 'drop'; player: PlayerId; points: number }
  | { type: 'resign'; player: PlayerId };

export interface RummyState {
  game: 'rummy';
  seed: string;
  shuffles: number;
  players: RummyPlayer[];
  stock: CardId[];
  discard: CardId[];
  /** The face-up card that names the wild rank; it stays out of play. */
  jokerCard: CardId;
  joker: number;
  turn: number;
  phase: 'draw' | 'discard' | 'over';
  last: RummyEvent | null;
  winner: PlayerId | null;
}

export type RummyMove =
  | { type: 'draw'; from: 'stock' | 'discard' }
  | { type: 'discard'; card: CardId }
  | { type: 'declare'; card: CardId }
  | { type: 'drop' }
  | { type: 'resign' };

export interface RummyView {
  game: 'rummy';
  seed: string | null;
  players: {
    id: PlayerId;
    cards: number;
    status: RummyStatus;
    score: number | null;
    hand: CardId[] | null;
  }[];
  hand: CardId[];
  /** Your hand's best grouping (melds, then loose cards) and points. */
  groups: CardId[][];
  points: number;
  top: CardId | null;
  stockCount: number;
  jokerCard: CardId;
  joker: number;
  turn: number;
  phase: RummyState['phase'];
  last: RummyEvent | null;
  winner: PlayerId | null;
}

const playing = (s: RummyState) => s.players.filter((p) => p.status === 'playing');

function nextTurn(s: RummyState): void {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) {
    const i = (s.turn + k) % n;
    if (s.players[i]?.status === 'playing') {
      s.turn = i;
      break;
    }
  }
  s.phase = 'draw';
}

/** Ends the deal: scores everyone and names the winner. */
function finish(s: RummyState, winner: RummyPlayer): void {
  winner.status = 'won';
  winner.score = 0;
  for (const p of s.players)
    if (p.status === 'playing') p.score = Math.min(MAX_POINTS, analyse(p.hand, s.joker).points);
  s.phase = 'over';
  s.winner = winner.id;
}

function afterLeaving(s: RummyState, seat: number): void {
  const left = playing(s);
  if (left.length === 1 && left[0] !== undefined) finish(s, left[0]);
  else if (seat === s.turn) nextTurn(s);
}

export const rummy: Game<RummyState, RummyMove, RummyView> = {
  id: 'rummy',
  name: 'Rummy',
  minPlayers: 2,
  maxPlayers: 6,
  turnMs: 45_000,

  setup(players, seed) {
    if (players.length < 2 || players.length > 6) throw new RangeError('Rummy needs 2–6 players');
    if (new Set(players).size !== players.length) throw new RangeError('duplicate players');
    const stock = createRng(`${seed}:shuffle:0`).shuffle(fullDeck(players.length <= 2 ? 1 : 2));
    const hands = players.map(() => [] as CardId[]);
    for (let r = 0; r < HAND_SIZE; r++) for (const hand of hands) hand.push(stock.pop() ?? 0);
    const jokerCard = stock.pop() ?? 0;
    const first = stock.pop() ?? 0;
    return {
      game: 'rummy',
      seed,
      shuffles: 0,
      players: players.map((id, i) => ({
        id,
        hand: hands[i] ?? [],
        status: 'playing',
        draws: 0,
        score: null,
      })),
      stock,
      discard: [first],
      jokerCard,
      joker: rankOf(jokerCard),
      turn: 0,
      phase: 'draw',
      last: null,
      winner: null,
    };
  },

  validate(state, player, move) {
    const seat = state.players.findIndex((p) => p.id === player);
    const me = state.players[seat];
    if (me === undefined) return gameError('NOT_A_PLAYER', 'You are not playing.');
    if (state.phase === 'over') return gameError('GAME_OVER', 'The game is over.');
    if (me.status !== 'playing') return gameError('NOT_A_PLAYER', 'You are out of this deal.');
    if (move.type === 'resign') return null;
    if (seat !== state.turn) return gameError('NOT_YOUR_TURN', 'Wait for your turn.');
    switch (move.type) {
      case 'drop':
        return state.phase === 'draw' ? null : gameError('ILLEGAL_MOVE', 'Discard first.');
      case 'draw':
        if (state.phase !== 'draw') return gameError('ILLEGAL_MOVE', 'You already drew.');
        if (move.from === 'discard' && state.discard.length === 0)
          return gameError('ILLEGAL_MOVE', 'The discard pile is empty.');
        return null;
      case 'discard':
      case 'declare':
        if (state.phase !== 'discard') return gameError('ILLEGAL_MOVE', 'Draw a card first.');
        return me.hand.includes(move.card)
          ? null
          : gameError('ILLEGAL_MOVE', 'That card is not in your hand.');
    }
  },

  apply(state, player, move) {
    const s = structuredClone(state);
    const seat = s.players.findIndex((p) => p.id === player);
    const me = s.players[seat];
    if (me === undefined) return state;
    switch (move.type) {
      case 'draw': {
        let card: CardId | undefined;
        if (move.from === 'discard') card = s.discard.pop();
        else {
          if (s.stock.length === 0 && s.discard.length > 1) {
            const top = s.discard.pop() ?? 0;
            s.shuffles++;
            s.stock = createRng(`${s.seed}:shuffle:${String(s.shuffles)}`).shuffle(s.discard);
            s.discard = [top];
          }
          card = s.stock.pop();
        }
        if (card !== undefined) me.hand.push(card);
        me.draws++;
        s.phase = 'discard';
        s.last = {
          type: 'draw',
          player,
          from: move.from,
          card: move.from === 'discard' ? (card ?? null) : null,
        };
        return s;
      }
      case 'discard':
        me.hand = me.hand.filter((c) => c !== move.card);
        s.discard.push(move.card);
        s.last = { type: 'discard', player, card: move.card };
        nextTurn(s);
        return s;
      case 'declare': {
        me.hand = me.hand.filter((c) => c !== move.card);
        s.discard.push(move.card);
        const valid = analyse(me.hand, s.joker).valid;
        s.last = { type: 'declare', player, valid };
        if (valid) finish(s, me);
        else {
          me.status = 'invalid';
          me.score = MAX_POINTS;
          afterLeaving(s, seat);
        }
        return s;
      }
      case 'drop': {
        const points = me.draws === 0 ? FIRST_DROP : MIDDLE_DROP;
        me.status = 'dropped';
        me.score = points;
        s.last = { type: 'drop', player, points };
        afterLeaving(s, seat);
        return s;
      }
      case 'resign':
        me.status = 'dropped';
        me.score = MAX_POINTS;
        s.last = { type: 'resign', player };
        afterLeaving(s, seat);
        return s;
    }
  },

  view(state, viewer) {
    const me = state.players.find((p) => p.id === viewer);
    const over = state.phase === 'over';
    const hand = me?.hand ?? [];
    // Grouping 14 cards is slow; the analysis is for a 13-card hand.
    const analysis =
      hand.length > 0 && hand.length <= HAND_SIZE ? analyse(hand, state.joker) : null;
    return {
      game: 'rummy',
      seed: over ? state.seed : null,
      players: state.players.map((p) => ({
        id: p.id,
        cards: p.hand.length,
        status: p.status,
        score: p.score,
        hand: over ? [...p.hand] : null,
      })),
      hand: [...hand],
      groups: analysis?.groups ?? [],
      points: analysis?.points ?? hand.reduce((sum, c) => sum + cardPoints(c, state.joker), 0),
      top: state.discard[state.discard.length - 1] ?? null,
      stockCount: state.stock.length,
      jokerCard: state.jokerCard,
      joker: state.joker,
      turn: state.turn,
      phase: state.phase,
      last: state.last,
      winner: state.winner,
    };
  },

  isOver(state) {
    if (state.phase !== 'over') return null;
    const ranking = [...state.players]
      .sort((a, b) => (a.score ?? MAX_POINTS) - (b.score ?? MAX_POINTS))
      .map((p) => p.id);
    return { winners: state.winner === null ? [] : [state.winner], ranking };
  },

  waitingOn(state) {
    const p = state.players[state.turn];
    return state.phase === 'over' || p === undefined ? [] : [p.id];
  },

  legalMoves(state, player) {
    const me = state.players[state.turn];
    if (me === undefined || rummy.waitingOn(state)[0] !== player) return [];
    if (state.phase === 'draw') {
      const moves: RummyMove[] = [{ type: 'draw', from: 'stock' }, { type: 'drop' }];
      if (state.discard.length > 0) moves.push({ type: 'draw', from: 'discard' });
      return moves;
    }
    return me.hand.flatMap((card): RummyMove[] => [
      { type: 'discard', card },
      { type: 'declare', card },
    ]);
  },

  onTimeout(state, player) {
    if (rummy.waitingOn(state)[0] !== player) return null;
    if (state.phase === 'draw') return { type: 'draw', from: 'stock' };
    const me = state.players[state.turn];
    const last = me?.hand[me.hand.length - 1];
    return last === undefined ? null : { type: 'discard', card: last };
  },

  bot(state, player) {
    if (rummy.waitingOn(state)[0] !== player) return null;
    const me = state.players[state.turn];
    if (me === undefined) return null;
    if (state.phase === 'draw') {
      const top = state.discard[state.discard.length - 1];
      return top !== undefined && usefulness(me.hand, top, state.joker) >= 2
        ? { type: 'draw', from: 'discard' }
        : { type: 'draw', from: 'stock' };
    }
    // Declare if some discard leaves a winning hand. Each loose card needs two
    // jokers, which rules most hands out before the (slower) full analysis.
    const jokers = me.hand.filter((c) => rankOf(c) === state.joker).length;
    for (const card of me.hand) {
      const rest = me.hand.filter((c) => c !== card);
      const loose = rest.filter((c) => usefulness(rest, c, state.joker) === 0).length;
      if (
        loose * 2 <= jokers - Number(rankOf(card) === state.joker) &&
        analyse(rest, state.joker).valid
      )
        return { type: 'declare', card };
    }
    // Otherwise throw the least useful card, highest points first.
    const worst = [...me.hand].sort(
      (a, b) =>
        usefulness(me.hand, a, state.joker) - usefulness(me.hand, b, state.joker) ||
        cardPoints(b, state.joker) - cardPoints(a, state.joker),
    )[0];
    return worst === undefined ? null : { type: 'discard', card: worst };
  },
};

/** How many cards in the hand this card could group with (cheap bot heuristic). */
function usefulness(hand: CardId[], card: CardId, joker: number): number {
  if (rankOf(card) === joker) return 10;
  let n = 0;
  for (const other of hand) {
    if (other === card) continue;
    if (rankOf(other) === joker) continue;
    if (rankOf(other) === rankOf(card) && suitOf(other) !== suitOf(card)) n++;
    else if (suitOf(other) === suitOf(card) && Math.abs(rankOf(other) - rankOf(card)) <= 2) n++;
  }
  return n;
}
