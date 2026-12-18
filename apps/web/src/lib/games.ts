/**
 * Room games (mirroring `/v1/rooms/:slug/game`) and board geometry.
 */
import {
  rankLabel,
  rankOf,
  suitOf,
  type Colour,
  type GameKind,
  type Outcome,
} from '@watchalong/games';

export interface Seat {
  id: string;
  name: string;
  bot: boolean;
}

export interface GameSnapshot<V = unknown> {
  id: string;
  kind: GameKind;
  name: string;
  status: 'lobby' | 'playing' | 'over';
  hostId: string;
  options: Record<string, unknown>;
  seats: Seat[];
  minPlayers: number;
  maxPlayers: number;
  version: number;
  commitment: string | null;
  seed: string | null;
  deadline: number | null;
  turnMs: number;
  waitingOn: string[];
  outcome: Outcome | null;
  you: number | null;
  view: V | null;
}

export const GAME_KINDS: readonly { kind: GameKind; players: string; emoji: string }[] = [
  { kind: 'ludo', players: '2–4', emoji: '🎲' },
  { kind: 'colour-clash', players: '2–6', emoji: '🃏' },
  { kind: 'teen-patti', players: '2–6', emoji: '♠️' },
  { kind: 'rummy', players: '2–6', emoji: '🂡' },
];

export const LUDO_COLOURS: Record<Colour, string> = {
  red: '#ef4444',
  green: '#22c55e',
  yellow: '#eab308',
  blue: '#3b82f6',
};

/** The 52 track squares of a 15×15 board, clockwise from red's start. */
export const TRACK_CELLS: readonly (readonly [number, number])[] = (() => {
  const cells: [number, number][] = [];
  const run = (fromX: number, fromY: number, dx: number, dy: number, n: number) => {
    for (let i = 0; i < n; i++) cells.push([fromX + dx * i, fromY + dy * i]);
  };
  run(1, 6, 1, 0, 5);
  run(6, 5, 0, -1, 6);
  run(7, 0, 1, 0, 1);
  run(8, 0, 0, 1, 6);
  run(9, 6, 1, 0, 6);
  run(14, 7, 0, 1, 1);
  run(14, 8, -1, 0, 6);
  run(8, 9, 0, 1, 6);
  run(7, 14, -1, 0, 1);
  run(6, 14, 0, -1, 6);
  run(5, 8, -1, 0, 6);
  run(0, 7, 0, -1, 1);
  run(0, 6, 1, 0, 1);
  return cells.slice(0, 52);
})();

const START: Record<Colour, number> = { red: 0, green: 13, yellow: 26, blue: 39 };
/** Each colour's home column, outermost square first. */
const HOME_COLUMN: Record<Colour, (n: number) => [number, number]> = {
  red: (n) => [1 + n, 7],
  green: (n) => [7, 1 + n],
  yellow: (n) => [13 - n, 7],
  blue: (n) => [7, 13 - n],
};
const YARD_ORIGIN: Record<Colour, [number, number]> = {
  red: [0, 0],
  green: [9, 0],
  yellow: [9, 9],
  blue: [0, 9],
};
const HOME_SPOT: Record<Colour, [number, number]> = {
  red: [6.35, 7.5],
  green: [7.5, 6.35],
  yellow: [8.65, 7.5],
  blue: [7.5, 8.65],
};

/** Centre of a token on the board, in cell units. */
export function ludoSpot(colour: Colour, pos: number, token: number): [number, number] {
  if (pos < 0) {
    const [ox, oy] = YARD_ORIGIN[colour];
    return [ox + 2 + (token % 2) * 2, oy + 2 + Math.floor(token / 2) * 2];
  }
  if (pos >= 56) {
    const [x, y] = HOME_SPOT[colour];
    return [x + ((token % 2) - 0.5) * 0.3, y + (Math.floor(token / 2) - 0.5) * 0.3];
  }
  const [x, y] =
    pos <= 50 ? (TRACK_CELLS[(START[colour] + pos) % 52] ?? [7, 7]) : HOME_COLUMN[colour](pos - 51);
  return [x + 0.5, y + 0.5];
}

export const SUIT_SYMBOLS = { S: '♠', H: '♥', D: '♦', C: '♣' } as const;

export function cardFace(id: number): { rank: string; suit: string; red: boolean } {
  const suit = suitOf(id);
  return {
    rank: rankLabel(rankOf(id)),
    suit: SUIT_SYMBOLS[suit],
    red: suit === 'H' || suit === 'D',
  };
}

/** Share of the turn left, 0–1, for the timer bar. */
export function turnLeft(deadline: number | null, turnMs: number, now: number): number {
  if (deadline === null || turnMs <= 0) return 0;
  return Math.min(1, Math.max(0, (deadline - now) / turnMs));
}

export const nameOf = (seats: readonly Seat[], id: string | null | undefined): string =>
  seats.find((s) => s.id === id)?.name ?? '—';
