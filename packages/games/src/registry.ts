import type { Game } from './core/game.js';
import { colourClash } from './colour-clash/rules.js';
import { ludo } from './ludo/rules.js';
import { rummy } from './rummy/rules.js';
import { teenPatti } from './teen-patti/rules.js';

export type GameKind = 'ludo' | 'colour-clash' | 'teen-patti' | 'rummy';

/** A game with its types erased, for servers that host any of them. */
export type AnyGame = Game<unknown, unknown, unknown, Record<string, unknown>>;

export const GAMES: Record<GameKind, AnyGame> = {
  ludo: ludo,
  'colour-clash': colourClash,
  'teen-patti': teenPatti,
  rummy: rummy,
};

export const gameById = (kind: string): AnyGame | null =>
  Object.hasOwn(GAMES, kind) ? GAMES[kind as GameKind] : null;
