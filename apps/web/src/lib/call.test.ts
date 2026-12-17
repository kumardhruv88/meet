import { describe, expect, it } from 'vitest';
import {
  canModerate,
  canSetRoles,
  formatDuration,
  gridColumns,
  outranks,
  roleFromMetadata,
} from './call';

describe('call rules', () => {
  it('reads roles from participant metadata', () => {
    expect(roleFromMetadata('{"role":"host"}')).toBe('host');
    expect(roleFromMetadata('{"role":"admin"}')).toBe('guest');
    expect(roleFromMetadata('not json')).toBe('guest');
    expect(roleFromMetadata(undefined)).toBe('guest');
  });

  it('mirrors the moderation matrix', () => {
    expect(canModerate('cohost')).toBe(true);
    expect(canModerate('member')).toBe(false);
    expect(canSetRoles('cohost')).toBe(false);
    expect(outranks('cohost', 'member')).toBe(true);
    expect(outranks('cohost', 'cohost')).toBe(false);
    expect(outranks('cohost', 'host')).toBe(false);
    expect(outranks(null, 'guest')).toBe(false);
  });

  it('sizes the grid and formats duration', () => {
    expect([1, 2, 4, 5, 9, 12].map((n) => gridColumns(n, false))).toEqual([1, 2, 2, 3, 3, 4]);
    expect([2, 5].map((n) => gridColumns(n, true))).toEqual([1, 2]);
    expect(formatDuration(65_000)).toBe('1:05');
    expect(formatDuration(3_725_000)).toBe('1:02:05');
    expect(formatDuration(-5)).toBe('0:00');
  });
});
