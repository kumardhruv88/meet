import { describe, expect, it } from 'vitest';
import { duration, fileName, pickMimeType } from './clips';
import { dbfs, gainFor, meterFill, rms } from './mixer';
import { camRect, fit, layout, sceneForKey } from './scenes';

describe('scenes', () => {
  it('letterboxes the game and corners the cam', () => {
    expect(fit(1280, 720, { x: 0, y: 0, w: 1920, h: 1080 })).toEqual({
      x: 0,
      y: 0,
      w: 1920,
      h: 1080,
    });
    expect(fit(1000, 1000, { x: 0, y: 0, w: 1920, h: 1080 })).toEqual({
      x: 420,
      y: 0,
      w: 1080,
      h: 1080,
    });
    expect(fit(0, 0, { x: 1, y: 2, w: 3, h: 4 })).toEqual({ x: 1, y: 2, w: 3, h: 4 });
    expect(camRect(1920, 1080)).toEqual({ x: 1460, y: 805, w: 422, h: 237 });
  });

  it('lays out each scene', () => {
    const src = { gameW: 1920, gameH: 1080, hasCam: true };
    expect(layout('main', 1920, 1080, src).cam).not.toBeNull();
    expect(layout('game', 1920, 1080, src)).toMatchObject({ cam: null, card: null });
    expect(layout('brb', 1920, 1080, src)).toMatchObject({ game: null, card: 'brb' });
    expect(layout('starting', 1920, 1080, { ...src, hasCam: false })).toEqual({
      game: null,
      cam: null,
      card: 'starting',
    });
    expect(sceneForKey('2')).toBe('game');
    expect(sceneForKey('9')).toBeNull();
  });
});

describe('mixer', () => {
  it('maps faders and levels', () => {
    expect(gainFor({ volume: 1, muted: false })).toBe(1);
    expect(gainFor({ volume: 0.5, muted: false })).toBe(0.125);
    expect(gainFor({ volume: 2, muted: false })).toBe(1);
    expect(gainFor({ volume: 1, muted: true })).toBe(0);
    expect(rms([])).toBe(0);
    expect(rms([1, -1, 1, -1])).toBe(1);
    expect(dbfs(1)).toBe(0);
    expect(dbfs(0)).toBe(-60);
    expect(Math.round(dbfs(0.1))).toBe(-20);
    expect(meterFill(-30)).toBe(0.5);
    expect(meterFill(6)).toBe(1);
  });
});

describe('clips', () => {
  it('picks a codec and names files', () => {
    expect(pickMimeType((t) => t === 'video/webm;codecs=vp8,opus')).toBe(
      'video/webm;codecs=vp8,opus',
    );
    expect(pickMimeType(() => false)).toBeNull();
    expect(fileName('clip', new Date(2026, 11, 18, 21, 4, 5), 'mp4')).toBe(
      'clip-2026-12-18-21-04-05.mp4',
    );
    expect(duration(65_000)).toBe('01:05');
    expect(duration(3_723_000)).toBe('1:02:03');
    expect(duration(-5)).toBe('00:00');
  });
});
