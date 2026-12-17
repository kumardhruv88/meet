import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { USERNAME_PATTERN, normalizeEmail, usernameBase, withSuffix } from './usernames.js';

const fixed = (value: number) => (bytes: Uint8Array<ArrayBuffer>) => bytes.fill(value);

describe('normalizeEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeEmail('  Priya.Sharma@Example.COM ')).toBe('priya.sharma@example.com');
  });
});

describe('usernameBase', () => {
  it.each([
    ['Priya Sharma', 'priya_sharma'],
    ['José Álvarez', 'jose_alvarez'],
    ['__dev__', 'dev'],
    ['a.b-c', 'a_b_c'],
    ['ab', 'userab'],
    ['', 'user'],
    ['日本語', 'user'],
    ['averyveryverylongdisplayname', 'averyveryverylo'],
    ['abcdefghijklmn_x', 'abcdefghijklmn'],
  ])('%j → %j', (input, expected) => {
    expect(usernameBase(input)).toBe(expected);
  });

  it('always yields 3–15 chars of [a-z0-9_] for any input', async () => {
    await fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (input) => {
        expect(usernameBase(input)).toMatch(/^[a-z0-9_]{3,15}$/);
      }),
    );
  });
});

describe('withSuffix', () => {
  it('appends an underscore and random characters', () => {
    expect(withSuffix('priya', fixed(0))).toBe('priya_aaaa');
    expect(withSuffix('guest', fixed(31), 8)).toBe('guest_99999999');
  });

  it('always matches the database username rule', async () => {
    await fc.assert(
      fc.property(
        fc.string({ maxLength: 40 }),
        fc.uint8Array({ minLength: 8, maxLength: 8 }),
        fc.integer({ min: 2, max: 8 }),
        (input, bytes, length) => {
          const random = (target: Uint8Array<ArrayBuffer>) => {
            target.set(bytes.subarray(0, target.length));
            return target;
          };
          expect(withSuffix(usernameBase(input), random, length)).toMatch(USERNAME_PATTERN);
        },
      ),
    );
  });
});
