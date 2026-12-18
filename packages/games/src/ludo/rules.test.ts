import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { playout, replay } from '../core/harness.js';
import {
  absolute,
  bestMove,
  HOME,
  ludo,
  movableTokens,
  rollFor,
  YARD,
  type LudoMove,
  type LudoState,
} from './rules.js';

const P = ['ann', 'ben', 'cat', 'dev'];

/** A state with chosen positions and dice, for rule-by-rule tests. */
function at(tokens: number[][], dice: number | null, turn = 0): LudoState {
  const s = ludo.setup(P.slice(0, tokens.length), 'unit', { tokens: 4 });
  return {
    ...s,
    turn,
    phase: dice === null ? 'roll' : 'move',
    dice,
    players: s.players.map((p, i) => ({ ...p, tokens: tokens[i] ?? p.tokens })),
  };
}
const move = (state: LudoState, token: number) =>
  ludo.apply(state, state.players[state.turn]?.id ?? '', { type: 'move', token });

describe('ludo rules', () => {
  it('sets up seats, colours and quick mode', () => {
    const two = ludo.setup(['a', 'b'], 's');
    expect(two.players.map((p) => p.colour)).toEqual(['red', 'yellow']);
    expect(two.players[0]?.tokens).toEqual([-1, -1, -1, -1]);
    expect(ludo.setup(['a', 'b', 'c'], 's', { tokens: 2 }).players[2]?.tokens).toEqual([-1, -1]);
    expect(() => ludo.setup(['a'], 's')).toThrow();
    expect(() => ludo.setup(['a', 'a'], 's')).toThrow();
    expect(ludo.setup(P, 's').players.map((p) => p.colour)).toEqual([
      'red',
      'green',
      'yellow',
      'blue',
    ]);
  });

  it('validates turn, phase and token', () => {
    const s = ludo.setup(['a', 'b'], 's');
    expect(ludo.validate(s, 'x', { type: 'roll' })?.code).toBe('NOT_A_PLAYER');
    expect(ludo.validate(s, 'b', { type: 'roll' })?.code).toBe('NOT_YOUR_TURN');
    expect(ludo.validate(s, 'a', { type: 'move', token: 0 })?.code).toBe('ILLEGAL_MOVE');
    expect(ludo.validate(s, 'a', { type: 'roll' })).toBeNull();
    expect(ludo.validate(s, 'b', { type: 'resign' })).toBeNull();
    const moving = at(
      [
        [5, YARD, YARD, YARD],
        [YARD, YARD, YARD, YARD],
      ],
      3,
    );
    expect(ludo.validate(moving, 'ann', { type: 'roll' })?.code).toBe('ILLEGAL_MOVE');
    expect(ludo.validate(moving, 'ann', { type: 'move', token: 1 })?.code).toBe('ILLEGAL_MOVE');
    expect(ludo.validate(moving, 'ann', { type: 'move', token: 0 })).toBeNull();
  });

  it('needs a six to leave the yard and an exact roll to get home', () => {
    expect(
      movableTokens({ id: 'a', colour: 'red', tokens: [YARD, 54, 50, HOME], active: true }, 2),
    ).toEqual([1, 2]);
    expect(movableTokens({ id: 'a', colour: 'red', tokens: [YARD, 54], active: true }, 6)).toEqual([
      0,
    ]);
    const out = move(
      at(
        [
          [YARD, YARD, YARD, YARD],
          [YARD, YARD, YARD, YARD],
        ],
        6,
      ),
      0,
    );
    expect(out.players[0]?.tokens[0]).toBe(0);
    // A six means another roll.
    expect(out).toMatchObject({ turn: 0, phase: 'roll', dice: null });
  });

  it('captures off safe squares, never on them, and grants a bonus roll', () => {
    // Red token at 10 rolls 4 → square 14; green's pos 1 is square 14.
    const s = at(
      [
        [10, YARD, YARD, YARD],
        [1, YARD, YARD, YARD],
        [YARD, YARD, YARD, YARD],
        [YARD, YARD, YARD, YARD],
      ],
      4,
    );
    const after = move(s, 0);
    expect(after.players[1]?.tokens[0]).toBe(YARD);
    expect(after.last).toMatchObject({ type: 'move', captured: [{ player: 'ben', token: 0 }] });
    expect(after).toMatchObject({ turn: 0, phase: 'roll' });
    // Green's start (square 13) is safe.
    const safe = move(
      at(
        [
          [9, YARD, YARD, YARD],
          [0, YARD, YARD, YARD],
          [YARD, YARD, YARD, YARD],
          [YARD, YARD, YARD, YARD],
        ],
        4,
      ),
      0,
    );
    expect(safe.players[1]?.tokens[0]).toBe(0);
    expect(safe.turn).toBe(1);
    expect(absolute('green', 0)).toBe(13);
    expect(absolute('red', 51)).toBeNull();
  });

  it('passes on no legal move and on a third six', () => {
    const s = ludo.setup(['a', 'b'], 'pass-seed');
    const first = ludo.apply(s, 'a', { type: 'roll' });
    if (rollFor(s) !== 6) {
      expect(first).toMatchObject({ turn: 1, phase: 'roll', last: { passed: true } });
    }
    // Force two sixes already, and a seed position whose next roll is a six.
    let seedRolls = 0;
    while (rollFor({ ...s, rolls: seedRolls }) !== 6) seedRolls++;
    const third = ludo.apply(
      {
        ...at(
          [
            [5, YARD],
            [YARD, YARD],
          ],
          null,
        ),
        rolls: seedRolls,
        sixes: 2,
        seed: s.seed,
      },
      'ann',
      { type: 'roll' },
    );
    expect(third).toMatchObject({ turn: 1, phase: 'roll', last: { value: 6, passed: true } });
  });

  it('wins when every token is home, and ranks the rest', () => {
    const s = at(
      [
        [HOME, HOME, HOME, 53],
        [10, 20, YARD, YARD],
        [5, YARD, YARD, YARD],
      ],
      3,
    );
    const won = move(s, 3);
    expect(won.phase).toBe('over');
    expect(ludo.isOver(won)).toEqual({ winners: ['ann'], ranking: ['ann', 'ben', 'cat'] });
    expect(ludo.waitingOn(won)).toEqual([]);
    expect(ludo.validate(won, 'ann', { type: 'roll' })?.code).toBe('GAME_OVER');
    expect(ludo.view(won, 'spectator').seed).toBe('unit');
    expect(ludo.isOver(s)).toBeNull();
  });

  it('handles resignations', () => {
    const s = ludo.setup(['a', 'b', 'c'], 's');
    const r1 = ludo.apply(s, 'a', { type: 'resign' });
    expect(r1).toMatchObject({ turn: 1, last: { type: 'resign', player: 'a' } });
    expect(ludo.validate(r1, 'a', { type: 'roll' })?.code).toBe('NOT_A_PLAYER');
    const r2 = ludo.apply(r1, 'c', { type: 'resign' });
    expect(r2.turn).toBe(1);
    expect(r2.phase).toBe('over');
    expect(ludo.isOver(r2)?.winners).toEqual(['b']);
  });

  it('hides the seed and shows movable tokens only to the mover', () => {
    const s = at(
      [
        [5, YARD, YARD, YARD],
        [YARD, YARD, YARD, YARD],
      ],
      6,
    );
    expect(ludo.view(s, 'ann')).toMatchObject({ seed: null, movable: [0, 1, 2, 3] });
    expect(ludo.view(s, 'ben').movable).toEqual([]);
    expect(ludo.view(s, 'spectator').seed).toBeNull();
  });

  it('moves for absent players and plays a sensible bot', () => {
    const s = ludo.setup(['a', 'b'], 's');
    expect(ludo.onTimeout(s, 'a')).toEqual({ type: 'roll' });
    expect(ludo.onTimeout(s, 'b')).toBeNull();
    expect(ludo.legalMoves(s, 'b')).toEqual([]);
    // Finishing beats everything; capturing beats leaving the yard.
    expect(
      bestMove(
        at(
          [
            [53, YARD, 20, 30],
            [YARD, YARD, YARD, YARD],
          ],
          3,
        ),
      ),
    ).toEqual({ type: 'move', token: 0 });
    expect(
      bestMove(
        at(
          [
            [10, YARD, 30, 40],
            [1, YARD, YARD, YARD],
            [YARD, YARD, YARD, YARD],
            [YARD, YARD, YARD, YARD],
          ],
          4,
        ),
      ),
    ).toEqual({ type: 'move', token: 0 });
    expect(
      bestMove(
        at(
          [
            [30, YARD, YARD, YARD],
            [YARD, YARD, YARD, YARD],
          ],
          6,
        ),
      ),
    ).toEqual({ type: 'move', token: 1 });
    expect(bestMove(s)).toBeNull();
    expect(
      ludo.onTimeout(
        at(
          [
            [30, YARD],
            [YARD, YARD],
          ],
          6,
        ),
        'ann',
      ),
    ).toEqual({ type: 'move', token: 1 });
  });
});

const randomChoice = (rand: () => number) => (moves: LudoMove[]) =>
  moves[Math.floor(rand() * moves.length)] ?? { type: 'roll' };

describe('ludo properties', () => {
  it('random legal games keep every invariant and always end', () => {
    void fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 12 }),
        fc.integer({ min: 2, max: 4 }),
        fc.boolean(),
        fc.integer(),
        (seed, n, quick, salt) => {
          let x = salt;
          const rand = () => ((x = (Math.imul(x, 1103515245) + 12345) | 0) >>> 0) / 2 ** 32;
          const tokens = quick ? 2 : 4;
          const { state, steps } = playout(ludo, P.slice(0, n), seed, randomChoice(rand), {
            tokens,
          });
          expect(ludo.isOver(state)).not.toBeNull();
          for (const p of state.players) {
            expect(p.tokens).toHaveLength(tokens);
            for (const pos of p.tokens)
              expect(pos === YARD || (pos >= 0 && pos <= HOME)).toBe(true);
          }
          // No two colours share a non-safe track square.
          const seen = new Map<number, string>();
          for (const p of state.players)
            for (const pos of p.tokens) {
              const sq = absolute(p.colour, pos);
              if (sq === null || [0, 8, 13, 21, 26, 34, 39, 47].includes(sq)) continue;
              const owner = seen.get(sq);
              expect(owner === undefined || owner === p.colour).toBe(true);
              seen.set(sq, p.colour);
            }
          // Replaying the same moves gives the same game.
          expect(replay(ludo, P.slice(0, n), seed, steps, { tokens })).toEqual(state);
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe('golden replay', () => {
  it('a recorded bot game reproduces exactly', () => {
    const bot = (moves: LudoMove[], s: LudoState): LudoMove =>
      s.phase === 'move' ? (bestMove(s) ?? moves[0] ?? { type: 'roll' }) : { type: 'roll' };
    const { state, steps } = playout(ludo, ['ann', 'ben', 'cat'], 'golden-ludo-1', bot);
    const again = replay(ludo, ['ann', 'ben', 'cat'], 'golden-ludo-1', steps);
    expect(again).toEqual(state);
    expect({ winner: state.winner, rolls: state.rolls, steps: steps.length }).toEqual(GOLDEN);
  });
});

const GOLDEN = { winner: 'ben', rolls: 303, steps: 569 };
