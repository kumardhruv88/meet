import { describe, expect, it } from 'vitest';
import { encryptedLink, newRoomKey, roomKeyFrom, supportsE2ee } from './e2ee';

describe('e2ee room keys', () => {
  it('makes url-safe 256-bit keys', () => {
    const key = newRoomKey();
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newRoomKey()).not.toBe(key);
    expect(newRoomKey((b) => b.fill(255))).toBe('_'.repeat(42) + '8');
  });

  it('reads the key from the fragment and ignores anything else', () => {
    const key = newRoomKey();
    expect(roomKeyFrom(`#k=${key}`)).toBe(key);
    expect(roomKeyFrom(`k=${key}&x=1`)).toBe(key);
    expect(roomKeyFrom('')).toBeNull();
    expect(roomKeyFrom('#k=short')).toBeNull();
    expect(roomKeyFrom('#other=1')).toBeNull();
  });

  it('builds links that keep the key out of the path and query', () => {
    const link = encryptedLink('https://watchalong.app', 'abc-defg-hij', 'K'.repeat(43));
    const url = new URL(link);
    expect(url.pathname).toBe('/r/abc-defg-hij');
    expect(url.search).toBe('');
    expect(roomKeyFrom(url.hash)).toBe('K'.repeat(43));
  });

  it('reports support from the browser APIs', () => {
    expect(typeof supportsE2ee()).toBe('boolean');
  });
});
