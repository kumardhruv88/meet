import { describe, expect, it } from 'vitest';
import { extractRoomSlug } from './room-code';
import { formatClock } from '../components/use-shared-clock';

describe('extractRoomSlug', () => {
  it('accepts a code, spaced or upper-case input, and invite links', () => {
    expect(extractRoomSlug('mvn-ight-wat')).toBe('mvn-ight-wat');
    expect(extractRoomSlug('  MVN IGHT WAT ')).toBe('mvn-ight-wat');
    expect(extractRoomSlug('https://watchalong.app/r/mvn-ight-wat?x=1')).toBe('mvn-ight-wat');
  });

  it('rejects anything that is not a room code', () => {
    expect(extractRoomSlug('')).toBeNull();
    expect(extractRoomSlug('hello')).toBeNull();
    expect(extractRoomSlug('abc-def0-ghi')).toBeNull();
  });
});

describe('formatClock', () => {
  it('pads hours, minutes and seconds and clamps negatives', () => {
    expect(formatClock(4328.9)).toBe('01:12:08');
    expect(formatClock(-5)).toBe('00:00:00');
  });
});

describe('safeNext', () => {
  it('keeps same-site paths and rejects other origins', async () => {
    const { safeNext } = await import('./api');
    expect(safeNext('/r/mvn-ight-wat')).toBe('/r/mvn-ight-wat');
    expect(safeNext('//evil.example')).toBe('/home');
    expect(safeNext('/\\evil.example')).toBe('/home');
    expect(safeNext('https://evil.example')).toBe('/home');
    expect(safeNext(null)).toBe('/home');
  });
});
