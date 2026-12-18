import { fullDeck, rankOf, suitOf, type CardId } from '../cards/deck.js';
import { gameError, type Game, type PlayerId } from '../core/game.js';
import { createRng } from '../core/rng.js';

/**
 * Teen Patti with play chips (no real money): three cards each, a boot into
 * the pot, then blind or seen betting. Seen players stake double. When two
 * remain either may ask for a show; the best hand takes the pot. A game is a
 * fixed number of rounds; most chips wins.
 */

export interface TeenPattiOptions {
  boot: number;
  chips: number;
  rounds: number;
}

export interface TpPlayer {
  id: PlayerId;
  chips: number;
  cards: CardId[];
  seen: boolean;
  folded: boolean;
  allIn: boolean;
  /** Out of the game: resigned, or could not pay the boot. */
  out: boolean;
}

export const HAND_NAMES = [
  'High card',
  'Pair',
  'Colour',
  'Sequence',
  'Pure sequence',
  'Trail',
] as const;

export interface RoundResult {
  round: number;
  pot: number;
  winners: PlayerId[];
  /** Cards shown at a showdown; empty when everyone else packed. */
  shown: { player: PlayerId; cards: CardId[]; hand: string }[];
}

export type TpEvent =
  | { type: 'see'; player: PlayerId }
  | { type: 'chaal'; player: PlayerId; amount: number; raise: boolean }
  | { type: 'pack'; player: PlayerId }
  | { type: 'show'; player: PlayerId; amount: number }
  | { type: 'resign'; player: PlayerId };

export interface TeenPattiState {
  game: 'teen-patti';
  seed: string;
  options: TeenPattiOptions;
  round: number;
  dealer: number;
  turn: number;
  pot: number;
  /** The current blind stake; seen players pay twice this. */
  stake: number;
  players: TpPlayer[];
  phase: 'bet' | 'over';
  last: TpEvent | null;
  results: RoundResult[];
  winner: PlayerId | null;
}

export type TeenPattiMove =
  | { type: 'see' }
  | { type: 'chaal'; raise?: boolean }
  | { type: 'pack' }
  | { type: 'show' }
  | { type: 'resign' };

export interface TeenPattiView extends Omit<TeenPattiState, 'seed' | 'players'> {
  seed: string | null;
  players: Omit<TpPlayer, 'cards'>[];
  /** Your cards once you have seen them. */
  hand: CardId[] | null;
  /** What a chaal costs you now, and what a show costs. */
  cost: number | null;
  canShow: boolean;
}

/** Comparable strength: category first, then tie-breaking ranks. */
export function handStrength(cards: CardId[]): number[] {
  const ranks = cards.map(rankOf).sort((a, b) => b - a);
  const [a = 0, b = 0, c = 0] = ranks;
  const flush = new Set(cards.map(suitOf)).size === 1;
  const lowAce = a === 14 && b === 3 && c === 2;
  const run = (a - b === 1 && b - c === 1) || lowAce;
  // A-K-Q is the top sequence and A-2-3 the next.
  const seqKey = lowAce ? 15 : a === 14 && b === 13 ? 16 : a;
  if (a === c) return [5, a];
  if (run && flush) return [4, seqKey];
  if (run) return [3, seqKey];
  if (flush) return [2, a, b, c];
  if (a === b || b === c) {
    const pair = b;
    return [1, pair, a === b ? c : a];
  }
  return [0, a, b, c];
}

export function compareHands(x: CardId[], y: CardId[]): number {
  const a = handStrength(x);
  const b = handStrength(y);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export const handName = (cards: CardId[]): string => HAND_NAMES[handStrength(cards)[0] ?? 0] ?? '';

const contenders = (s: TeenPattiState) => s.players.filter((p) => !p.out && !p.folded);
const bettors = (s: TeenPattiState) => contenders(s).filter((p) => !p.allIn);
const costFor = (s: TeenPattiState, p: TpPlayer, raise = false) =>
  s.stake * (p.seen ? 2 : 1) * (raise ? 2 : 1);

function nextSeat(s: TeenPattiState, from: number, ok: (p: TpPlayer) => boolean): number {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n;
    const p = s.players[i];
    if (p !== undefined && ok(p)) return i;
  }
  return from;
}
const canAct = (p: TpPlayer) => !p.out && !p.folded && !p.allIn;

function pay(s: TeenPattiState, p: TpPlayer, amount: number): number {
  const paid = Math.min(amount, p.chips);
  p.chips -= paid;
  s.pot += paid;
  if (p.chips === 0) p.allIn = true;
  return paid;
}

/** Deals the next round, or ends the game when it cannot go on. */
function deal(s: TeenPattiState): void {
  for (const p of s.players) {
    p.cards = [];
    p.seen = false;
    p.folded = false;
    p.allIn = false;
    if (p.chips < s.options.boot) p.out = true;
  }
  const seated = s.players.filter((p) => !p.out);
  if (seated.length < 2 || s.round >= s.options.rounds) {
    s.phase = 'over';
    const top = Math.max(...s.players.map((p) => p.chips));
    s.winner = s.players.find((p) => p.chips === top)?.id ?? null;
    return;
  }
  s.round++;
  s.dealer = nextSeat(s, s.dealer, (p) => !p.out);
  const deck = createRng(`${s.seed}:deal:${String(s.round)}`).shuffle(fullDeck());
  for (let r = 0; r < 3; r++) for (const p of seated) p.cards.push(deck.pop() ?? 0);
  s.pot = 0;
  s.stake = s.options.boot;
  for (const p of seated) pay(s, p, s.options.boot);
  s.turn = nextSeat(s, s.dealer, canAct);
}

function settle(s: TeenPattiState, showdown: boolean): void {
  const live = contenders(s);
  let best: TpPlayer[] = [];
  for (const p of live) {
    const d = best[0] === undefined ? 1 : compareHands(p.cards, best[0].cards);
    if (d > 0) best = [p];
    else if (d === 0) best.push(p);
  }
  const share = Math.floor(s.pot / Math.max(1, best.length));
  best.forEach((p, i) => (p.chips += share + (i === 0 ? s.pot - share * best.length : 0)));
  s.results.push({
    round: s.round,
    pot: s.pot,
    winners: best.map((p) => p.id),
    shown: showdown
      ? live.map((p) => ({ player: p.id, cards: [...p.cards], hand: handName(p.cards) }))
      : [],
  });
  s.pot = 0;
  deal(s);
}

/** After a bet or a fold: end the round, or pass the turn. */
function advance(s: TeenPattiState, seat: number): void {
  if (contenders(s).length <= 1) settle(s, false);
  // Everyone else is all-in: nobody is left to bet against.
  else if (bettors(s).length <= 1) settle(s, true);
  else s.turn = nextSeat(s, seat, canAct);
}

export const teenPatti: Game<TeenPattiState, TeenPattiMove, TeenPattiView, TeenPattiOptions> = {
  id: 'teen-patti',
  name: 'Teen Patti',
  minPlayers: 2,
  maxPlayers: 6,
  turnMs: 25_000,

  setup(players, seed, options) {
    if (players.length < 2 || players.length > 6)
      throw new RangeError('Teen Patti needs 2–6 players');
    if (new Set(players).size !== players.length) throw new RangeError('duplicate players');
    const opts: TeenPattiOptions = { boot: 10, chips: 1000, rounds: 10, ...options };
    const s: TeenPattiState = {
      game: 'teen-patti',
      seed,
      options: opts,
      round: 0,
      dealer: players.length - 1,
      turn: 0,
      pot: 0,
      stake: opts.boot,
      players: players.map((id) => ({
        id,
        chips: opts.chips,
        cards: [],
        seen: false,
        folded: false,
        allIn: false,
        out: false,
      })),
      phase: 'bet',
      last: null,
      results: [],
      winner: null,
    };
    // `deal` moves the dealer on first, so seat 0 deals the first round.
    deal(s);
    return s;
  },

  validate(state, player, move) {
    const seat = state.players.findIndex((p) => p.id === player);
    const me = state.players[seat];
    if (me === undefined || me.out) return gameError('NOT_A_PLAYER', 'You are not playing.');
    if (state.phase === 'over') return gameError('GAME_OVER', 'The game is over.');
    if (move.type === 'resign') return null;
    if (me.folded) return gameError('ILLEGAL_MOVE', 'You packed this round.');
    if (move.type === 'see')
      return me.seen ? gameError('ILLEGAL_MOVE', 'You have already seen your cards.') : null;
    if (seat !== state.turn) return gameError('NOT_YOUR_TURN', 'Wait for your turn.');
    if (move.type === 'chaal' && move.raise === true && me.chips < costFor(state, me, true))
      return gameError('ILLEGAL_MOVE', 'Not enough chips to raise.');
    if (move.type === 'show' && contenders(state).length !== 2)
      return gameError('ILLEGAL_MOVE', 'A show needs exactly two players left.');
    return null;
  },

  apply(state, player, move) {
    const s = structuredClone(state);
    const seat = s.players.findIndex((p) => p.id === player);
    const me = s.players[seat];
    if (me === undefined) return state;
    switch (move.type) {
      case 'see':
        me.seen = true;
        s.last = { type: 'see', player };
        return s;
      case 'chaal': {
        const raise = move.raise === true;
        const amount = pay(s, me, costFor(s, me, raise));
        if (raise) s.stake *= 2;
        s.last = { type: 'chaal', player, amount, raise };
        advance(s, seat);
        return s;
      }
      case 'pack':
        me.folded = true;
        s.last = { type: 'pack', player };
        advance(s, seat);
        return s;
      case 'show': {
        const amount = pay(s, me, costFor(s, me));
        s.last = { type: 'show', player, amount };
        settle(s, true);
        return s;
      }
      case 'resign': {
        const wasTurn = seat === s.turn;
        me.folded = true;
        me.out = true;
        s.last = { type: 'resign', player };
        if (s.players.filter((p) => !p.out).length <= 1) {
          // Whatever is in the pot goes to the last player sitting.
          const last = s.players.find((p) => !p.out);
          if (last !== undefined) last.chips += s.pot;
          s.pot = 0;
          s.phase = 'over';
          s.winner = last?.id ?? null;
        } else if (wasTurn || contenders(s).length <= 1) advance(s, seat);
        return s;
      }
    }
  },

  view(state, viewer) {
    const me = state.players.find((p) => p.id === viewer);
    const myTurn = state.phase === 'bet' && state.players[state.turn]?.id === viewer;
    const { seed: _seed, players, ...rest } = state;
    return {
      ...rest,
      seed: state.phase === 'over' ? state.seed : null,
      players: players.map(({ cards: _cards, ...p }) => p),
      hand: me !== undefined && me.seen && me.cards.length > 0 ? [...me.cards] : null,
      cost: myTurn && me !== undefined ? costFor(state, me) : null,
      canShow: myTurn && contenders(state).length === 2,
    };
  },

  isOver(state) {
    if (state.phase !== 'over') return null;
    const ranking = [...state.players].sort((a, b) => b.chips - a.chips).map((p) => p.id);
    return { winners: state.winner === null ? [] : [state.winner], ranking };
  },

  waitingOn(state) {
    const p = state.players[state.turn];
    return state.phase === 'over' || p === undefined ? [] : [p.id];
  },

  legalMoves(state, player) {
    const me = state.players.find((p) => p.id === player);
    if (me === undefined || teenPatti.waitingOn(state)[0] !== player) return [];
    const moves: TeenPattiMove[] = [{ type: 'chaal' }, { type: 'pack' }];
    if (!me.seen) moves.push({ type: 'see' });
    if (me.chips >= costFor(state, me, true)) moves.push({ type: 'chaal', raise: true });
    if (contenders(state).length === 2) moves.push({ type: 'show' });
    return moves;
  },

  onTimeout(state, player) {
    return teenPatti.waitingOn(state)[0] === player ? { type: 'pack' } : null;
  },

  bot(state, player) {
    const me = state.players.find((p) => p.id === player);
    if (me === undefined || teenPatti.waitingOn(state)[0] !== player) return null;
    if (!me.seen && state.stake > state.options.boot * 2) return { type: 'see' };
    const [kind = 0, top = 0] = handStrength(me.cards);
    const strong = kind >= 2 || (kind === 1 && top >= 10);
    if (contenders(state).length === 2 && (strong || state.stake >= state.options.boot * 8))
      return { type: 'show' };
    if (me.seen && kind === 0 && top < 12) return { type: 'pack' };
    if (strong && kind >= 3 && me.chips >= costFor(state, me, true) * 4)
      return { type: 'chaal', raise: true };
    return { type: 'chaal' };
  },
};
