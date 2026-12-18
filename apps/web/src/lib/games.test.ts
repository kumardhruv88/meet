import { describe, expect, it } from 'vitest';
import { cardFace, ludoSpot, nameOf, TRACK_CELLS, turnLeft } from './games';

describe('ludo geometry', () => {
  it('lays a closed 52-square loop of neighbouring cells', () => {
    expect(TRACK_CELLS).toHaveLength(52);
    expect(new Set(TRACK_CELLS.map(([x, y]) => `${String(x)},${String(y)}`)).size).toBe(52);
    for (let i = 0; i < 52; i++) {
      const [ax, ay] = TRACK_CELLS[i] ?? [0, 0];
      const [bx, by] = TRACK_CELLS[(i + 1) % 52] ?? [0, 0];
      expect(Math.abs(ax - bx) + Math.abs(ay - by)).toBeLessThanOrEqual(2);
    }
  });

  it('places tokens in yards, on the track, up the home column and home', () => {
    expect(ludoSpot('red', -1, 3)).toEqual([4, 4]);
    expect(ludoSpot('green', 0, 0)).toEqual([8.5, 1.5]);
    expect(ludoSpot('yellow', 0, 0)).toEqual([13.5, 8.5]);
    expect(ludoSpot('blue', 0, 0)).toEqual([6.5, 13.5]);
    expect(ludoSpot('red', 50, 0)).toEqual([0.5, 7.5]);
    expect(ludoSpot('red', 51, 0)).toEqual([1.5, 7.5]);
    expect(ludoSpot('blue', 55, 0)).toEqual([7.5, 9.5]);
    expect(ludoSpot('green', 56, 0)[1]).toBeLessThan(7.5);
  });
});

describe('game helpers', () => {
  it('labels cards, timers and seats', () => {
    expect(cardFace(12)).toEqual({ rank: 'A', suit: '♠', red: false });
    expect(cardFace(13).red).toBe(true);
    expect(turnLeft(null, 1000, 0)).toBe(0);
    expect(turnLeft(1500, 1000, 1000)).toBe(0.5);
    expect(turnLeft(5000, 1000, 0)).toBe(1);
    expect(nameOf([{ id: 'a', name: 'Ann', bot: false }], 'a')).toBe('Ann');
    expect(nameOf([], null)).toBe('—');
  });
});
