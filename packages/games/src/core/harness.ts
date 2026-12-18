import type { Game, PlayerId } from './game.js';

export interface Step<M> {
  player: PlayerId;
  move: M;
}

/** Replays moves from the start, throwing on the first invalid one (golden replays). */
export function replay<S, M, V, O>(
  game: Game<S, M, V, O>,
  players: PlayerId[],
  seed: string,
  steps: readonly Step<M>[],
  options?: Partial<O>,
): S {
  let state = game.setup(players, seed, options);
  steps.forEach((step, i) => {
    const error = game.validate(state, step.player, step.move);
    if (error !== null) throw new Error(`step ${String(i)}: ${error.code} ${error.message}`);
    state = game.apply(state, step.player, step.move);
  });
  return state;
}

/**
 * Plays a game to the end by letting `choose` pick among the legal moves of
 * whoever is awaited. Returns the final state and the moves made.
 */
export function playout<S, M, V, O>(
  game: Game<S, M, V, O>,
  players: PlayerId[],
  seed: string,
  choose: (moves: M[], state: S, player: PlayerId) => M,
  options?: Partial<O>,
  maxSteps = 10_000,
): { state: S; steps: Step<M>[] } {
  let state = game.setup(players, seed, options);
  const steps: Step<M>[] = [];
  while (game.isOver(state) === null && steps.length < maxSteps) {
    const player = game.waitingOn(state)[0];
    if (player === undefined) break;
    const moves = game.legalMoves(state, player);
    if (moves.length === 0) throw new Error(`no legal moves for ${player}`);
    const move = choose(moves, state, player);
    const error = game.validate(state, player, move);
    if (error !== null) throw new Error(`illegal generated move: ${error.message}`);
    state = game.apply(state, player, move);
    steps.push({ player, move });
  }
  return { state, steps };
}
