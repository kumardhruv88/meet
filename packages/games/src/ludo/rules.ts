import { gameError, type Game, type GameError, type Outcome, type PlayerId } from '../core/game.js';
import { createRng } from '../core/rng.js';

/**
 * Ludo (docs/10 §1): classic rules with a 2-token quick mode.
 *
 * Positions are relative to each colour's start: -1 = yard, 0..50 = the shared
 * track (absolute square = (start + pos) % 52), 51..55 = the colour's home
 * column, 56 = home. Six to leave the yard, exact roll to get home, capture by
 * landing on an opponent outside safe squares, extra roll on a six, a capture
 * or reaching home, and the turn ends on a third six in a row.
 */

export const COLOURS = ['red', 'green', 'yellow', 'blue'] as const;
export type Colour = (typeof COLOURS)[number];

export const TRACK = 52;
export const LAST_TRACK = 50;
export const HOME = 56;
export const YARD = -1;
/** Each colour's start square on the shared track. */
export const START: Record<Colour, number> = { red: 0, green: 13, yellow: 26, blue: 39 };
/** Start squares and star squares: nobody is captured here. */
export const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

export interface LudoOptions {
  /** 4 classic, 2 quick. */
  tokens: 2 | 4;
}

export interface LudoPlayer {
  id: PlayerId;
  colour: Colour;
  tokens: number[];
  /** False once they resign or leave. */
  active: boolean;
}

export type LudoEvent =
  | { type: 'roll'; player: PlayerId; value: number; passed: boolean }
  | {
      type: 'move';
      player: PlayerId;
      token: number;
      from: number;
      to: number;
      captured: { player: PlayerId; token: number }[];
    }
  | { type: 'resign'; player: PlayerId };

export interface LudoState {
  game: 'ludo';
  seed: string;
  /** Dice rolled so far: the next roll is derived from (seed, rolls). */
  rolls: number;
  options: LudoOptions;
  players: LudoPlayer[];
  turn: number;
  phase: 'roll' | 'move' | 'over';
  dice: number | null;
  /** Sixes in a row this turn. */
  sixes: number;
  last: LudoEvent | null;
  winner: PlayerId | null;
}

export type LudoMove = { type: 'roll' } | { type: 'move'; token: number } | { type: 'resign' };

export type LudoView = Omit<LudoState, 'seed'> & {
  /** Revealed only when the game is over (commit-reveal). */
  seed: string | null;
  /** Tokens the viewer may move now. */
  movable: number[];
};

/** Seat colours: two players sit opposite each other. */
const SEATS: Record<number, Colour[]> = {
  2: ['red', 'yellow'],
  3: ['red', 'green', 'yellow'],
  4: ['red', 'green', 'yellow', 'blue'],
};

export const absolute = (colour: Colour, pos: number): number | null =>
  pos < 0 || pos > LAST_TRACK ? null : (START[colour] + pos) % TRACK;

export function rollFor(state: LudoState): number {
  return createRng(`${state.seed}:${String(state.rolls)}`).int(1, 6);
}

/** Token indexes the current player can move with this die. */
export function movableTokens(player: LudoPlayer, dice: number): number[] {
  const out: number[] = [];
  player.tokens.forEach((pos, i) => {
    if (pos === YARD ? dice === 6 : pos < HOME && pos + dice <= HOME) out.push(i);
  });
  return out;
}

function progress(p: LudoPlayer): number {
  return p.tokens.reduce((sum, pos) => sum + (pos === YARD ? 0 : pos + 1), 0);
}

function nextTurn(state: LudoState, from: number): number {
  const n = state.players.length;
  for (let step = 1; step <= n; step++) {
    const i = (from + step) % n;
    if (state.players[i]?.active === true) return i;
  }
  return from;
}

function endTurn(state: LudoState): LudoState {
  return { ...state, turn: nextTurn(state, state.turn), phase: 'roll', dice: null, sixes: 0 };
}

function finish(state: LudoState, winner: PlayerId): LudoState {
  return { ...state, phase: 'over', dice: null, winner };
}

export const ludo: Game<LudoState, LudoMove, LudoView, LudoOptions> = {
  id: 'ludo',
  name: 'Ludo',
  minPlayers: 2,
  maxPlayers: 4,
  turnMs: 20_000,

  setup(players, seed, options) {
    if (players.length < 2 || players.length > 4) throw new RangeError('Ludo needs 2–4 players');
    if (new Set(players).size !== players.length) throw new RangeError('duplicate players');
    const tokens = options?.tokens ?? 4;
    const seats = SEATS[players.length] ?? [];
    return {
      game: 'ludo',
      seed,
      rolls: 0,
      options: { tokens },
      players: players.map((id, i) => ({
        id,
        colour: seats[i] ?? 'red',
        tokens: new Array<number>(tokens).fill(YARD),
        active: true,
      })),
      turn: 0,
      phase: 'roll',
      dice: null,
      sixes: 0,
      last: null,
      winner: null,
    };
  },

  validate(state, player, move): GameError | null {
    const seat = state.players.findIndex((p) => p.id === player);
    if (seat < 0) return gameError('NOT_A_PLAYER', 'You are not in this game.');
    if (state.phase === 'over') return gameError('GAME_OVER', 'The game is over.');
    if (!(state.players[seat]?.active ?? false))
      return gameError('NOT_A_PLAYER', 'You left this game.');
    if (move.type === 'resign') return null;
    if (seat !== state.turn) return gameError('NOT_YOUR_TURN', 'Wait for your turn.');
    if (move.type === 'roll')
      return state.phase === 'roll' ? null : gameError('ILLEGAL_MOVE', 'Move a token first.');
    if (state.phase !== 'move' || state.dice === null)
      return gameError('ILLEGAL_MOVE', 'Roll the dice first.');
    const me = state.players[seat];
    if (me === undefined || !movableTokens(me, state.dice).includes(move.token))
      return gameError('ILLEGAL_MOVE', 'That token can’t move.');
    return null;
  },

  apply(state, player, move) {
    const seat = state.players.findIndex((p) => p.id === player);
    if (move.type === 'resign') {
      const players = state.players.map((p, i) => (i === seat ? { ...p, active: false } : p));
      const resigned: LudoState = { ...state, players, last: { type: 'resign', player } };
      const left = players.filter((p) => p.active);
      if (left.length === 1 && left[0] !== undefined) return finish(resigned, left[0].id);
      return seat === state.turn ? endTurn(resigned) : resigned;
    }

    if (move.type === 'roll') {
      const value = rollFor(state);
      const rolled: LudoState = { ...state, rolls: state.rolls + 1, dice: value };
      const sixes = value === 6 ? state.sixes + 1 : 0;
      const me = state.players[seat];
      const options = me === undefined ? [] : movableTokens(me, value);
      // A third six in a row, or nothing to move: the turn passes.
      if (sixes === 3 || options.length === 0)
        return endTurn({ ...rolled, last: { type: 'roll', player, value, passed: true } });
      return {
        ...rolled,
        sixes,
        phase: 'move',
        last: { type: 'roll', player, value, passed: false },
      };
    }

    const dice = state.dice ?? 0;
    const me = state.players[seat];
    if (me === undefined) return state;
    const from = me.tokens[move.token] ?? YARD;
    const to = from === YARD ? 0 : from + dice;
    const square = absolute(me.colour, to);
    const captured: { player: PlayerId; token: number }[] = [];
    const players = state.players.map((p, i) => {
      if (i === seat)
        return { ...p, tokens: p.tokens.map((pos, t) => (t === move.token ? to : pos)) };
      if (square === null || SAFE.has(square)) return p;
      const tokens = p.tokens.map((pos, t) => {
        if (absolute(p.colour, pos) !== square) return pos;
        captured.push({ player: p.id, token: t });
        return YARD;
      });
      return { ...p, tokens };
    });
    const moved: LudoState = {
      ...state,
      players,
      last: { type: 'move', player, token: move.token, from, to, captured },
    };
    const mine = players[seat];
    if (mine?.tokens.every((pos) => pos === HOME) === true) return finish(moved, player);
    const again = dice === 6 || captured.length > 0 || to === HOME;
    return again ? { ...moved, phase: 'roll', dice: null } : endTurn(moved);
  },

  view(state, viewer) {
    const current = state.players[state.turn];
    const movable =
      state.phase === 'move' && current?.id === viewer && state.dice !== null
        ? movableTokens(current, state.dice)
        : [];
    return { ...state, seed: state.phase === 'over' ? state.seed : null, movable };
  },

  isOver(state): Outcome | null {
    if (state.phase !== 'over' || state.winner === null) return null;
    const winner = state.winner;
    const rest = state.players
      .filter((p) => p.id !== winner)
      .sort((a, b) => Number(b.active) - Number(a.active) || progress(b) - progress(a))
      .map((p) => p.id);
    return { winners: [winner], ranking: [winner, ...rest] };
  },

  waitingOn(state) {
    const p = state.players[state.turn];
    return state.phase === 'over' || p === undefined ? [] : [p.id];
  },

  legalMoves(state, player) {
    if (ludo.waitingOn(state)[0] !== player) return [];
    if (state.phase === 'roll') return [{ type: 'roll' }];
    const me = state.players[state.turn];
    return me === undefined || state.dice === null
      ? []
      : movableTokens(me, state.dice).map((token) => ({ type: 'move', token }));
  },

  onTimeout(state, player) {
    if (ludo.waitingOn(state)[0] !== player) return null;
    if (state.phase === 'roll') return { type: 'roll' };
    return bestMove(state);
  },
};

/**
 * A simple, decent bot (docs/10: takes over after a disconnect): finish a
 * token, capture, leave the yard, reach safety, then advance the leader.
 */
export function bestMove(state: LudoState): LudoMove | null {
  const me = state.players[state.turn];
  if (me === undefined || state.dice === null || state.phase !== 'move') return null;
  const dice = state.dice;
  let best: { token: number; score: number } | null = null;
  for (const token of movableTokens(me, dice)) {
    const from = me.tokens[token] ?? YARD;
    const to = from === YARD ? 0 : from + dice;
    const square = absolute(me.colour, to);
    let score = to;
    if (to === HOME) score += 1000;
    if (
      square !== null &&
      !SAFE.has(square) &&
      state.players.some(
        (p) => p.id !== me.id && p.tokens.some((pos) => absolute(p.colour, pos) === square),
      )
    )
      score += 800;
    if (from === YARD) score += 500;
    if (square !== null && SAFE.has(square)) score += 100;
    if (to > LAST_TRACK) score += 50;
    if (best === null || score > best.score) best = { token, score };
  }
  return best === null ? null : { type: 'move', token: best.token };
}
