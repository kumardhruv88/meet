/** A player's stable id (the user id). */
export type PlayerId = string;

export type GameErrorCode = 'NOT_A_PLAYER' | 'NOT_YOUR_TURN' | 'ILLEGAL_MOVE' | 'GAME_OVER';

export interface GameError {
  code: GameErrorCode;
  message: string;
}

export interface Outcome {
  winners: PlayerId[];
  /** Everyone, best first. */
  ranking: PlayerId[];
}

/**
 * A server-authoritative rule engine (docs/10 §2). Everything is pure and
 * deterministic: randomness comes from the seed kept inside the state, so a
 * game survives a restart and replays exactly from (seed, moves).
 */
export interface Game<S, M, V, O = Record<string, never>> {
  id: string;
  name: string;
  minPlayers: number;
  maxPlayers: number;
  /** How long a player may take before `onTimeout` acts for them. */
  turnMs: number;
  setup(players: PlayerId[], seed: string, options?: Partial<O>): S;
  /** Null when the move is allowed. */
  validate(state: S, player: PlayerId, move: M): GameError | null;
  /** Applies a validated move. */
  apply(state: S, player: PlayerId, move: M): S;
  /** What one player (or a spectator) may see. Hides secrets, including the seed until the end. */
  /** `viewer` is a player id, or `'spectator'` for watchers. */
  view(state: S, viewer: string): V;
  isOver(state: S): Outcome | null;
  /** Players whose move the game is waiting for. */
  waitingOn(state: S): PlayerId[];
  /** Every legal move for a player right now (bots, timeouts, property tests). */
  legalMoves(state: S, player: PlayerId): M[];
  /** The move made for a player who ran out of time. */
  onTimeout(state: S, player: PlayerId): M | null;
  /** A computer player's move; defaults to `onTimeout` when absent. */
  bot?(state: S, player: PlayerId): M | null;
}

export const gameError = (code: GameErrorCode, message: string): GameError => ({ code, message });
