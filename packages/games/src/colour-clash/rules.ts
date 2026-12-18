import { createRng } from '../core/rng.js';
import { gameError, type Game, type PlayerId } from '../core/game.js';

/**
 * Colour Clash: a shedding game. Match the top card's colour or symbol, or
 * play a wild; skip, reverse and +2 hit the next player, wild +4 too. First
 * to empty their hand wins. Drawing a playable card lets you play it at once.
 */

export const CLASH_COLOURS = ['red', 'blue', 'green', 'yellow'] as const;
export type ClashColour = (typeof CLASH_COLOURS)[number];
export type ClashKind =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | 'skip'
  | 'reverse'
  | 'draw2'
  | 'wild'
  | 'wild4';

export interface ClashCard {
  id: number;
  colour: ClashColour | null;
  kind: ClashKind;
}

/** 108 cards: per colour one 0, two of 1–9, skip, reverse, +2; four wilds and four wild +4s. */
export const CLASH_DECK: readonly ClashCard[] = (() => {
  const cards: ClashCard[] = [];
  const add = (colour: ClashColour | null, kind: ClashKind) =>
    cards.push({ id: cards.length, colour, kind });
  for (const colour of CLASH_COLOURS) {
    add(colour, '0');
    for (const kind of [
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      'skip',
      'reverse',
      'draw2',
    ] as const) {
      add(colour, kind);
      add(colour, kind);
    }
  }
  for (let i = 0; i < 4; i++) {
    add(null, 'wild');
    add(null, 'wild4');
  }
  return cards;
})();

const HAND = 7;
const cardOf = (id: number): ClashCard => CLASH_DECK[id] ?? { id, colour: null, kind: 'wild' };
const isNumber = (c: ClashCard) => /^\d$/.test(c.kind);

export interface ClashPlayer {
  id: PlayerId;
  hand: number[];
  active: boolean;
}

export type ClashEvent =
  | {
      type: 'play';
      player: PlayerId;
      card: number;
      colour: ClashColour;
      drew?: { player: PlayerId; count: number };
    }
  | { type: 'draw'; player: PlayerId; playable: boolean }
  | { type: 'pass'; player: PlayerId }
  | { type: 'resign'; player: PlayerId };

export interface ClashState {
  game: 'colour-clash';
  seed: string;
  shuffles: number;
  players: ClashPlayer[];
  draw: number[];
  discard: number[];
  colour: ClashColour;
  turn: number;
  direction: 1 | -1;
  /** `drawn`: the current player drew a playable card and may play it or pass. */
  phase: 'play' | 'drawn' | 'over';
  pending: number | null;
  last: ClashEvent | null;
  winner: PlayerId | null;
}

export type ClashMove =
  | { type: 'play'; card: number; colour?: ClashColour }
  | { type: 'draw' }
  | { type: 'pass' }
  | { type: 'resign' };

export interface ClashView {
  game: 'colour-clash';
  seed: string | null;
  players: { id: PlayerId; cards: number; active: boolean }[];
  hand: ClashCard[];
  top: ClashCard;
  colour: ClashColour;
  drawCount: number;
  turn: number;
  direction: 1 | -1;
  phase: ClashState['phase'];
  pending: number | null;
  playable: number[];
  last: ClashEvent | null;
  winner: PlayerId | null;
}

export function canPlay(state: ClashState, id: number): boolean {
  const card = cardOf(id);
  if (card.colour === null) return true;
  const top = cardOf(state.discard[state.discard.length - 1] ?? -1);
  return card.colour === state.colour || card.kind === top.kind;
}

/** Takes `n` cards from the pile, reshuffling the discards (bar the top) when it runs out. */
function take(s: ClashState, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (s.draw.length === 0 && s.discard.length > 1) {
      const top = s.discard.pop() ?? 0;
      s.shuffles++;
      s.draw = createRng(`${s.seed}:shuffle:${String(s.shuffles)}`).shuffle(s.discard);
      s.discard = [top];
    }
    const card = s.draw.pop();
    if (card === undefined) break;
    out.push(card);
  }
  return out;
}

function step(s: ClashState, from: number, times: number): number {
  const n = s.players.length;
  let i = from;
  for (let k = 0; k < times; k++) {
    for (let guard = 0; guard < n; guard++) {
      i = (i + s.direction + n) % n;
      if (s.players[i]?.active === true) break;
    }
  }
  return i;
}

const activeCount = (s: ClashState) => s.players.filter((p) => p.active).length;
const clone = (s: ClashState): ClashState => structuredClone(s);

export const colourClash: Game<ClashState, ClashMove, ClashView> = {
  id: 'colour-clash',
  name: 'Colour Clash',
  minPlayers: 2,
  maxPlayers: 6,
  turnMs: 25_000,

  setup(players, seed) {
    if (players.length < 2 || players.length > 6)
      throw new RangeError('Colour Clash needs 2–6 players');
    if (new Set(players).size !== players.length) throw new RangeError('duplicate players');
    const draw = createRng(`${seed}:shuffle:0`).shuffle(CLASH_DECK.map((c) => c.id));
    const hands = players.map(() => [] as number[]);
    for (let r = 0; r < HAND; r++) for (const hand of hands) hand.push(draw.pop() ?? 0);
    // Flip the first number card from the top to start the discard pile.
    let at = draw.length - 1;
    while (at > 0 && !isNumber(cardOf(draw[at] ?? 0))) at--;
    const first = draw.splice(at, 1)[0] ?? 0;
    return {
      game: 'colour-clash',
      seed,
      shuffles: 0,
      players: players.map((id, i) => ({ id, hand: hands[i] ?? [], active: true })),
      draw,
      discard: [first],
      colour: cardOf(first).colour ?? 'red',
      turn: 0,
      direction: 1,
      phase: 'play',
      pending: null,
      last: null,
      winner: null,
    };
  },

  validate(state, player, move) {
    const seat = state.players.findIndex((p) => p.id === player);
    const me = state.players[seat];
    if (!me?.active) return gameError('NOT_A_PLAYER', 'You are not playing.');
    if (state.phase === 'over') return gameError('GAME_OVER', 'The game is over.');
    if (move.type === 'resign') return null;
    if (seat !== state.turn) return gameError('NOT_YOUR_TURN', 'Wait for your turn.');
    switch (move.type) {
      case 'draw':
        return state.phase === 'play' ? null : gameError('ILLEGAL_MOVE', 'You already drew.');
      case 'pass':
        return state.phase === 'drawn' ? null : gameError('ILLEGAL_MOVE', 'Draw before passing.');
      case 'play': {
        if (!me.hand.includes(move.card))
          return gameError('ILLEGAL_MOVE', 'That card is not in your hand.');
        if (state.phase === 'drawn' && move.card !== state.pending)
          return gameError('ILLEGAL_MOVE', 'You can only play the card you drew.');
        if (!canPlay(state, move.card))
          return gameError('ILLEGAL_MOVE', 'That card does not match.');
        if (cardOf(move.card).colour === null && move.colour === undefined)
          return gameError('ILLEGAL_MOVE', 'Choose a colour.');
        return null;
      }
    }
  },

  apply(state, player, move) {
    const s = clone(state);
    const seat = s.players.findIndex((p) => p.id === player);
    const me = s.players[seat];
    if (me === undefined) return state;

    if (move.type === 'resign') {
      me.active = false;
      s.draw.unshift(...me.hand);
      me.hand = [];
      s.last = { type: 'resign', player };
      if (activeCount(s) <= 1) {
        s.phase = 'over';
        s.winner = s.players.find((p) => p.active)?.id ?? null;
      } else if (seat === s.turn) {
        s.turn = step(s, seat, 1);
        s.phase = 'play';
        s.pending = null;
      }
      return s;
    }

    if (move.type === 'draw') {
      const [card] = take(s, 1);
      const playable = card !== undefined && canPlay(s, card);
      if (card !== undefined) me.hand.push(card);
      s.last = { type: 'draw', player, playable };
      if (playable) {
        s.phase = 'drawn';
        s.pending = card;
      } else s.turn = step(s, seat, 1);
      return s;
    }

    if (move.type === 'pass') {
      s.last = { type: 'pass', player };
      s.phase = 'play';
      s.pending = null;
      s.turn = step(s, seat, 1);
      return s;
    }

    const card = cardOf(move.card);
    me.hand = me.hand.filter((c) => c !== move.card);
    s.discard.push(move.card);
    s.colour = card.colour ?? move.colour ?? s.colour;
    s.phase = 'play';
    s.pending = null;
    const event: ClashEvent = { type: 'play', player, card: move.card, colour: s.colour };
    s.last = event;
    if (me.hand.length === 0) {
      s.phase = 'over';
      s.winner = player;
      return s;
    }
    let skip = 1;
    if (card.kind === 'reverse') {
      s.direction = s.direction === 1 ? -1 : 1;
      if (activeCount(s) === 2) skip = 2;
    } else if (card.kind === 'skip') skip = 2;
    else if (card.kind === 'draw2' || card.kind === 'wild4') {
      const victim = s.players[step(s, seat, 1)];
      const count = card.kind === 'draw2' ? 2 : 4;
      if (victim !== undefined) {
        victim.hand.push(...take(s, count));
        event.drew = { player: victim.id, count };
      }
      skip = 2;
    }
    s.turn = step(s, seat, skip);
    return s;
  },

  view(state, viewer) {
    const me = state.players.find((p) => p.id === viewer);
    const mine =
      me !== undefined && state.players[state.turn]?.id === viewer && state.phase !== 'over';
    return {
      game: 'colour-clash',
      seed: state.phase === 'over' ? state.seed : null,
      players: state.players.map((p) => ({ id: p.id, cards: p.hand.length, active: p.active })),
      hand: (me?.hand ?? []).map(cardOf),
      top: cardOf(state.discard[state.discard.length - 1] ?? 0),
      colour: state.colour,
      drawCount: state.draw.length,
      turn: state.turn,
      direction: state.direction,
      phase: state.phase,
      pending: mine ? state.pending : null,
      playable: mine
        ? me.hand.filter(
            (c) => (state.phase === 'drawn' ? c === state.pending : true) && canPlay(state, c),
          )
        : [],
      last: state.last,
      winner: state.winner,
    };
  },

  isOver(state) {
    if (state.phase !== 'over') return null;
    const ranking = [...state.players]
      .sort(
        (a, b) =>
          Number(b.id === state.winner) - Number(a.id === state.winner) ||
          Number(b.active) - Number(a.active) ||
          a.hand.length - b.hand.length,
      )
      .map((p) => p.id);
    return { winners: state.winner === null ? [] : [state.winner], ranking };
  },

  waitingOn(state) {
    const p = state.players[state.turn];
    return state.phase === 'over' || p === undefined ? [] : [p.id];
  },

  legalMoves(state, player) {
    if (colourClash.waitingOn(state)[0] !== player) return [];
    const me = state.players[state.turn];
    if (me === undefined) return [];
    const plays: ClashMove[] = [];
    for (const c of me.hand) {
      if (state.phase === 'drawn' && c !== state.pending) continue;
      if (!canPlay(state, c)) continue;
      if (cardOf(c).colour === null)
        for (const colour of CLASH_COLOURS) plays.push({ type: 'play', card: c, colour });
      else plays.push({ type: 'play', card: c });
    }
    return [...plays, state.phase === 'drawn' ? { type: 'pass' } : { type: 'draw' }];
  },

  onTimeout(state, player) {
    if (colourClash.waitingOn(state)[0] !== player) return null;
    return state.phase === 'drawn' ? { type: 'pass' } : { type: 'draw' };
  },

  bot(state, player) {
    if (colourClash.waitingOn(state)[0] !== player) return null;
    const me = state.players[state.turn];
    const playable = (me?.hand ?? []).filter(
      (c) => (state.phase !== 'drawn' || c === state.pending) && canPlay(state, c),
    );
    // Keep wilds for later; prefer action cards, then the colour we hold most of.
    const score = (c: number) => {
      const card = cardOf(c);
      return card.colour === null ? 0 : isNumber(card) ? 2 : 3;
    };
    const best = [...playable].sort((a, b) => score(b) - score(a))[0];
    if (best === undefined) return state.phase === 'drawn' ? { type: 'pass' } : { type: 'draw' };
    if (cardOf(best).colour !== null) return { type: 'play', card: best };
    const counts = new Map<ClashColour, number>();
    for (const c of me?.hand ?? []) {
      const colour = cardOf(c).colour;
      if (colour !== null) counts.set(colour, (counts.get(colour) ?? 0) + 1);
    }
    const colour =
      [...CLASH_COLOURS].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))[0] ?? 'red';
    return { type: 'play', card: best, colour };
  },
};
