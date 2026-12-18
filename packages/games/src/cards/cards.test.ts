/* eslint-disable @typescript-eslint/no-non-null-assertion -- fixtures index known positions */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { playout, replay } from '../core/harness.js';
import type { Game } from '../core/game.js';
import { CLASH_DECK, colourClash, type ClashState } from '../colour-clash/rules.js';
import { cardId, face, fullDeck, rankLabel, rankOf, suitOf } from './deck.js';
import { analyse, meldKind } from '../rummy/melds.js';
import { rummy, type RummyState } from '../rummy/rules.js';
import { compareHands, handName, teenPatti, type TeenPattiState } from '../teen-patti/rules.js';
import { GAMES, gameById } from '../registry.js';

const P = ['ann', 'ben', 'cat', 'dev', 'eve', 'fay'];
const c = (label: string): number => {
  const r = label.slice(0, -1);
  const rank = { J: 11, Q: 12, K: 13, A: 14 }[r] ?? Number(r);
  return cardId(rank, label.slice(-1) as 'S' | 'H' | 'D' | 'C');
};
const cs = (s: string) => s.split(' ').map(c);
const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);

function randomPlay<S, M>(
  game: Game<S, M, unknown>,
  n: number,
  seed: string,
  salt: number,
  options?: object,
) {
  let x = salt;
  const rand = () => ((x = (Math.imul(x, 1103515245) + 12345) | 0) >>> 0) / 2 ** 32;
  return playout(
    game as Game<S, M, unknown, Record<string, unknown>>,
    P.slice(0, n),
    seed,
    (moves, state, player) =>
      rand() < 0.7
        ? (game.bot?.(state, player) ?? moves[0]!)
        : (moves[Math.floor(rand() * moves.length)] ?? moves[0]!),
    options as Record<string, unknown>,
    4000,
  );
}

describe('deck', () => {
  it('names cards', () => {
    expect(face(c('AS'))).toEqual({ id: c('AS'), rank: 14, suit: 'S' });
    expect(rankOf(cardId(10, 'H', 1))).toBe(10);
    expect(suitOf(cardId(10, 'H', 1))).toBe('H');
    expect(fullDeck(2)).toHaveLength(104);
    expect(rankLabel(12)).toBe('Q');
    expect(rankLabel(99)).toBe('?');
  });
});

describe('colour clash', () => {
  const count = (s: ClashState) =>
    sorted([...s.draw, ...s.discard, ...s.players.flatMap((p) => p.hand)]);
  const ALL = CLASH_DECK.map((x) => x.id);

  it('deals seven each, flips a number and keeps every card', () => {
    const s = colourClash.setup(P.slice(0, 4), 'deal');
    expect(s.players.every((p) => p.hand.length === 7)).toBe(true);
    expect(count(s)).toEqual(ALL);
    expect(CLASH_DECK[s.discard[0] ?? 0]?.kind).toMatch(/^\d$/);
    expect(() => colourClash.setup(['a'], 's')).toThrow();
    expect(() => colourClash.setup(['a', 'a'], 's')).toThrow();
  });

  it('conserves cards, hides hands and always ends', () => {
    void fc.assert(
      fc.property(
        fc.string({ maxLength: 8 }),
        fc.integer({ min: 2, max: 6 }),
        fc.integer(),
        (seed, n, salt) => {
          const { state, steps } = randomPlay(colourClash, n, seed, salt);
          expect(count(state)).toEqual(ALL);
          const v = colourClash.view(state, 'ann');
          expect(v.hand.map((x) => x.id)).toEqual(state.players[0]?.hand);
          expect(JSON.stringify(colourClash.view(state, 'spectator'))).not.toContain('"hand":[{');
          expect(replay(colourClash, P.slice(0, n), seed, steps)).toEqual(state);
        },
      ),
      { numRuns: 40 },
    );
  });

  it('applies action cards and validates', () => {
    const s = colourClash.setup(['a', 'b', 'c'], 'x');
    const find = (kind: string, colour = s.colour) =>
      CLASH_DECK.find((k) => k.kind === kind && k.colour === colour)!.id;
    const withHand = (hand: number[]): ClashState => ({
      ...s,
      players: s.players.map((p, i) => (i === 0 ? { ...p, hand } : p)),
    });
    const skip = colourClash.apply(withHand([find('skip'), 0]), 'a', {
      type: 'play',
      card: find('skip'),
    });
    expect(skip.turn).toBe(2);
    const rev = colourClash.apply(withHand([find('reverse'), 0]), 'a', {
      type: 'play',
      card: find('reverse'),
    });
    expect(rev).toMatchObject({ turn: 2, direction: -1 });
    const plus = colourClash.apply(withHand([find('draw2'), 0]), 'a', {
      type: 'play',
      card: find('draw2'),
    });
    expect(plus.players[1]?.hand).toHaveLength(9);
    expect(plus.turn).toBe(2);
    const wild = find('wild4', null as never);
    expect(colourClash.validate(withHand([wild]), 'a', { type: 'play', card: wild })?.code).toBe(
      'ILLEGAL_MOVE',
    );
    const won = colourClash.apply(withHand([wild]), 'a', {
      type: 'play',
      card: wild,
      colour: 'green',
    });
    expect(won).toMatchObject({ phase: 'over', winner: 'a', colour: 'green' });
    expect(colourClash.isOver(won)?.ranking[0]).toBe('a');
    expect(colourClash.validate(won, 'a', { type: 'draw' })?.code).toBe('GAME_OVER');
    expect(colourClash.validate(s, 'b', { type: 'draw' })?.code).toBe('NOT_YOUR_TURN');
    expect(colourClash.validate(s, 'z', { type: 'draw' })?.code).toBe('NOT_A_PLAYER');
    expect(colourClash.validate(s, 'a', { type: 'pass' })?.code).toBe('ILLEGAL_MOVE');
    expect(colourClash.validate(s, 'a', { type: 'play', card: 999 })?.code).toBe('ILLEGAL_MOVE');
    expect(colourClash.onTimeout(s, 'a')).toEqual({ type: 'draw' });
    expect(colourClash.onTimeout(s, 'b')).toBeNull();
    const r1 = colourClash.apply(s, 'a', { type: 'resign' });
    expect(r1.turn).toBe(1);
    expect(colourClash.apply(r1, 'b', { type: 'resign' })).toMatchObject({
      phase: 'over',
      winner: 'c',
    });
  });
});

describe('teen patti', () => {
  it('ranks hands', () => {
    const order = [
      'AS AH AD',
      'QH KH AH',
      '2H 3H AH',
      'QS KH AH',
      '2S 3D AH',
      '9H 4H 2H',
      'KS KD 2H',
      'AS 9D 2H',
    ];
    for (let i = 1; i < order.length; i++)
      expect(
        compareHands(cs(order[i - 1]!), cs(order[i]!)),
        `${order[i - 1]} > ${order[i]}`,
      ).toBeGreaterThan(0);
    expect(compareHands(cs('KS KD 3H'), cs('KH KC 2D'))).toBeGreaterThan(0);
    expect(compareHands(cs('5S 3D 2H'), cs('5H 3C 2D'))).toBe(0);
    expect(handName(cs('7S 7D 7H'))).toBe('Trail');
  });

  it('conserves chips, hides blind cards and always ends', () => {
    void fc.assert(
      fc.property(
        fc.string({ maxLength: 8 }),
        fc.integer({ min: 2, max: 6 }),
        fc.integer(),
        (seed, n, salt) => {
          const { state, steps } = randomPlay(teenPatti, n, seed, salt, { rounds: 4 });
          const chips = (s: TeenPattiState) =>
            s.players.reduce((sum, p) => sum + p.chips, 0) + s.pot;
          expect(chips(state)).toBe(n * 1000);
          expect(teenPatti.isOver(state)).not.toBeNull();
          expect(replay(teenPatti, P.slice(0, n), seed, steps, { rounds: 4 })).toEqual(state);
        },
      ),
      { numRuns: 40 },
    );
  });

  it('bets, sees, packs and shows', () => {
    const s = teenPatti.setup(['a', 'b', 'c'], 'tp', { boot: 10, chips: 100, rounds: 3 });
    expect(s.pot).toBe(30);
    expect(s.turn).toBe(1);
    expect(teenPatti.view(s, 'b')).toMatchObject({ hand: null, cost: 10, canShow: false });
    expect(teenPatti.validate(s, 'a', { type: 'chaal' })?.code).toBe('NOT_YOUR_TURN');
    // Seeing is allowed out of turn and doubles your stake.
    const seen = teenPatti.apply(s, 'a', { type: 'see' });
    expect(teenPatti.view(seen, 'a').hand).toHaveLength(3);
    expect(teenPatti.validate(seen, 'a', { type: 'see' })?.code).toBe('ILLEGAL_MOVE');
    const raised = teenPatti.apply(seen, 'b', { type: 'chaal', raise: true });
    expect(raised).toMatchObject({ stake: 20, pot: 50, turn: 2 });
    expect(teenPatti.validate(raised, 'c', { type: 'show' })?.code).toBe('ILLEGAL_MOVE');
    const packed = teenPatti.apply(raised, 'c', { type: 'pack' });
    expect(teenPatti.view(packed, 'a')).toMatchObject({ cost: 40, canShow: true });
    const shown = teenPatti.apply(packed, 'a', { type: 'show' });
    expect(shown.results[0]?.shown).toHaveLength(2);
    expect(shown.round).toBe(2);
    expect(teenPatti.validate(shown, 'z', { type: 'see' })?.code).toBe('NOT_A_PLAYER');
    expect(teenPatti.onTimeout(shown, shown.players[shown.turn]!.id)).toEqual({ type: 'pack' });
    const r = teenPatti.apply(teenPatti.apply(shown, 'a', { type: 'resign' }), 'b', {
      type: 'resign',
    });
    expect(r).toMatchObject({ phase: 'over', winner: 'c' });
    expect(teenPatti.validate(r, 'c', { type: 'see' })?.code).toBe('GAME_OVER');
    expect(r.players.reduce((sum, p) => sum + p.chips, 0)).toBe(300);
  });
});

describe('rummy melds', () => {
  it('recognises sequences, sets and jokers', () => {
    expect(meldKind(cs('5H 6H 7H'), 2)).toBe('pure');
    expect(meldKind(cs('QS KS AS'), 2)).toBe('pure');
    expect(meldKind(cs('AS 2S 3S'), 9)).toBe('pure');
    expect(meldKind(cs('5H 9C 7H'), 9)).toBe('sequence');
    expect(meldKind(cs('5H 5C 5D'), 9)).toBe('set');
    expect(meldKind(cs('5H 5H 5D'), 9)).toBeNull();
    expect(meldKind(cs('9H 9C 9D'), 9)).toBe('set');
    expect(meldKind(cs('5H 6H'), 9)).toBeNull();
    expect(meldKind(cs('5H 6C 7H'), 9)).toBeNull();
  });

  it('finds a winning hand and counts the rest', () => {
    expect(analyse(cs('5H 6H 7H 8H 2C 3C 9D 4C 10S 10H 10D KS QD'), 9)).toMatchObject({
      valid: false,
      points: 20,
    });
    const ok = analyse(cs('5H 6H 7H 8H 2C 3C 9D 4C 10S 10H 10D KS 9C'), 9);
    expect(ok).toMatchObject({ valid: true, points: 0 });
    expect(ok.groups.flat()).toHaveLength(13);
    // No pure sequence: every card counts, capped at 80.
    expect(analyse(cs('2S 5H 9C KD QH JS 3D 4C 7S 8H 10D AC 6S'), 14)).toMatchObject({
      valid: false,
      points: 80,
    });
    const near = analyse(cs('5H 6H 7H 2C 3C 4C 10S 10H 10D KS QD 8S 2D'), 14);
    expect(near).toMatchObject({ valid: false, points: 30 });
    expect(near.groups.at(-1)).toHaveLength(4);
  });
});

describe('rummy', () => {
  const count = (s: RummyState) =>
    sorted([...s.stock, ...s.discard, s.jokerCard, ...s.players.flatMap((p) => p.hand)]);

  it('conserves cards and always ends', () => {
    void fc.assert(
      fc.property(
        fc.string({ maxLength: 8 }),
        fc.integer({ min: 2, max: 4 }),
        fc.integer(),
        (seed, n, salt) => {
          const { state, steps } = randomPlay(rummy, n, seed, salt);
          expect(count(state)).toEqual(fullDeck(n <= 2 ? 1 : 2));
          expect(rummy.view(state, 'spectator').hand).toEqual([]);
          expect(replay(rummy, P.slice(0, n), seed, steps)).toEqual(state);
        },
      ),
      { numRuns: 8 },
    );
  }, 30_000);

  it('draws, discards, drops and declares', () => {
    const s = rummy.setup(['a', 'b', 'c'], 'rm');
    expect(s.players[0]?.hand).toHaveLength(13);
    expect(rummy.view(s, 'b').players[0]?.hand).toBeNull();
    expect(rummy.validate(s, 'a', { type: 'discard', card: s.players[0]!.hand[0]! })?.code).toBe(
      'ILLEGAL_MOVE',
    );
    const drew = rummy.apply(s, 'a', { type: 'draw', from: 'discard' });
    expect(drew.players[0]?.hand).toHaveLength(14);
    expect(rummy.validate(drew, 'a', { type: 'drop' })?.code).toBe('ILLEGAL_MOVE');
    expect(rummy.validate(drew, 'a', { type: 'discard', card: 999 })?.code).toBe('ILLEGAL_MOVE');
    const bad = rummy.apply(drew, 'a', { type: 'declare', card: drew.players[0]!.hand[0]! });
    expect(bad.players[0]).toMatchObject({ status: 'invalid', score: 80 });
    expect(bad.turn).toBe(1);
    const dropped = rummy.apply(bad, 'b', { type: 'drop' });
    expect(dropped).toMatchObject({ phase: 'over', winner: 'c' });
    expect(dropped.players[1]?.score).toBe(20);
    expect(rummy.isOver(dropped)?.ranking).toEqual(['c', 'b', 'a']);

    // A ready hand declares on the spot.
    const ready: RummyState = {
      ...s,
      joker: 9,
      phase: 'discard',
      players: s.players.map((p, i) =>
        i === 0
          ? { ...p, hand: cs('5H 6H 7H 8H 2C 3C 9D 4C 10S 10H 10D KS 9C').concat(c('AD')) }
          : p,
      ),
    };
    expect(rummy.bot?.(ready, 'a')).toMatchObject({ type: 'declare' });
    const won = rummy.apply(ready, 'a', { type: 'declare', card: c('AD') });
    expect(won).toMatchObject({ phase: 'over', winner: 'a' });
    expect(won.players[1]?.score).toBeGreaterThan(0);
    expect(rummy.view(won, 'b').seed).toBe('rm');
    expect(rummy.onTimeout(s, 'a')).toEqual({ type: 'draw', from: 'stock' });
    expect(rummy.onTimeout(s, 'b')).toBeNull();
  });
});

describe('registry', () => {
  it('looks games up by id', () => {
    expect(Object.keys(GAMES)).toEqual(['ludo', 'colour-clash', 'teen-patti', 'rummy']);
    expect(gameById('rummy')?.name).toBe('Rummy');
    expect(gameById('toString')).toBeNull();
  });
});

describe('edge cases', () => {
  it('rummy reshuffles an empty stock, resigns and lets bots pick useful discards', () => {
    const s = rummy.setup(['a', 'b'], 'edge');
    const empty: RummyState = { ...s, stock: [], discard: [...s.stock.slice(0, 5), ...s.discard] };
    const drew = rummy.apply(empty, 'a', { type: 'draw', from: 'stock' });
    expect(drew.shuffles).toBe(1);
    expect(drew.discard).toHaveLength(1);
    expect(rummy.legalMoves(drew, 'a')).toHaveLength(28);
    expect(rummy.legalMoves(drew, 'b')).toEqual([]);
    expect(rummy.onTimeout(drew, 'a')?.type).toBe('discard');
    expect(rummy.bot?.(drew, 'b')).toBeNull();
    expect(rummy.validate(drew, 'a', { type: 'draw', from: 'stock' })?.code).toBe('ILLEGAL_MOVE');
    expect(rummy.validate(drew, 'b', { type: 'drop' })?.code).toBe('NOT_YOUR_TURN');
    expect(
      rummy.validate({ ...s, discard: [] }, 'a', { type: 'draw', from: 'discard' })?.code,
    ).toBe('ILLEGAL_MOVE');
    const useful: RummyState = {
      ...s,
      joker: 14,
      discard: [c('7H')],
      players: s.players.map((p, i) =>
        i === 0 ? { ...p, hand: cs('5H 6H 8H 2C 3C 4C 10S 10H 10D KS QD 8S 2D') } : p,
      ),
    };
    expect(rummy.bot?.(useful, 'a')).toEqual({ type: 'draw', from: 'discard' });
    expect(rummy.view(useful, 'a').groups.length).toBeGreaterThan(0);
    const gone = rummy.apply(s, 'b', { type: 'resign' });
    expect(gone).toMatchObject({ phase: 'over', winner: 'a' });
    expect(rummy.validate(gone, 'a', { type: 'drop' })?.code).toBe('GAME_OVER');
    expect(rummy.validate(gone, 'z', { type: 'drop' })?.code).toBe('NOT_A_PLAYER');
  });

  it('colour clash draws, passes and reshuffles', () => {
    const s = colourClash.setup(['a', 'b'], 'cc');
    const playableTop = s.players[0]!.hand.find(
      (x) => !colourClash.legalMoves(s, 'a').some((m) => m.type === 'play' && m.card === x),
    );
    const empty: ClashState = { ...s, draw: [], discard: [...s.draw, ...s.discard] };
    const drew = colourClash.apply(empty, 'a', { type: 'draw' });
    expect(drew.shuffles).toBe(1);
    if (drew.phase === 'drawn') {
      expect(colourClash.legalMoves(drew, 'a').at(-1)).toEqual({ type: 'pass' });
      expect(colourClash.onTimeout(drew, 'a')).toEqual({ type: 'pass' });
      expect(colourClash.validate(drew, 'a', { type: 'draw' })?.code).toBe('ILLEGAL_MOVE');
      if (playableTop !== undefined && playableTop !== drew.pending)
        expect(colourClash.validate(drew, 'a', { type: 'play', card: playableTop })?.code).toBe(
          'ILLEGAL_MOVE',
        );
      expect(colourClash.apply(drew, 'a', { type: 'pass' }).turn).toBe(1);
    } else expect(drew.turn).toBe(1);
    expect(colourClash.bot?.(s, 'b')).toBeNull();
    expect(colourClash.legalMoves(s, 'b')).toEqual([]);
    const wild = CLASH_DECK.find((k) => k.kind === 'wild')!.id;
    const wildHand: ClashState = {
      ...s,
      players: s.players.map((p, i) =>
        i === 0 ? { ...p, hand: [wild, ...p.hand.slice(0, 2)] } : p,
      ),
    };
    expect(colourClash.bot?.(wildHand, 'a')).toBeDefined();
    expect(
      colourClash.legalMoves(wildHand, 'a').filter((m) => m.type === 'play' && m.card === wild),
    ).toHaveLength(4);
  });

  it('teen patti bots, all-ins and running out of chips', () => {
    const s = teenPatti.setup(['a', 'b'], 'allin', { boot: 50, chips: 100, rounds: 5 });
    expect(teenPatti.legalMoves(s, 'a')).toEqual([]);
    expect(teenPatti.bot?.(s, 'a')).toBeNull();
    expect(teenPatti.bot?.(s, 'b')).toBeDefined();
    expect(teenPatti.validate(s, 'b', { type: 'chaal', raise: true })?.code).toBe('ILLEGAL_MOVE');
    const allIn = teenPatti.apply(s, 'b', { type: 'chaal' });
    // b is all-in, so the round goes straight to a showdown.
    expect(allIn.results).toHaveLength(1);
    expect(allIn.players.reduce((sum, p) => sum + p.chips, 0) + allIn.pot).toBe(200);
  });
});
