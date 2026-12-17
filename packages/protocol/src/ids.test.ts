import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Id, MediaId, RoomSlug, SLUG_ALPHABET, generateRoomSlug } from './ids.js';

describe('RoomSlug', () => {
  it('accepts the abc-defg-hij format', () => {
    expect(RoomSlug.safeParse('abc-defg-hij').success).toBe(true);
    expect(RoomSlug.safeParse('x9k-m2pq-7zt').success).toBe(true);
  });

  it.each([
    'abcdefghij',
    'abc-defg-hi',
    'ABC-DEFG-HIJ',
    'abl-defg-hij',
    'ab0-defg-hij',
    'abc_defg_hij',
    '',
  ])('rejects %j', (slug) => {
    expect(RoomSlug.safeParse(slug).success).toBe(false);
  });
});

describe('generateRoomSlug', () => {
  it('has exactly 32 unique, unambiguous symbols', () => {
    expect(new Set(SLUG_ALPHABET).size).toBe(32);
    expect(SLUG_ALPHABET).not.toMatch(/[lo01]/);
  });

  it('always produces a valid slug (property)', async () => {
    await fc.assert(
      fc.property(fc.uint8Array({ minLength: 10, maxLength: 10 }), (bytes) => {
        const slug = generateRoomSlug((target) => {
          target.set(bytes);
          return target;
        });
        expect(RoomSlug.safeParse(slug).success).toBe(true);
      }),
    );
  });

  it('maps bytes to symbols without bias (byte & 31)', () => {
    const slug = generateRoomSlug((target) => {
      target.set([0, 31, 32, 63, 255, 1, 2, 3, 4, 5]);
      return target;
    });
    // 0→a, 31→9, 32→a, 63→9, 255→9
    expect(slug).toBe('a9a-99bc-def');
  });

  it('uses a secure random source by default and does not repeat', () => {
    const slugs = new Set(Array.from({ length: 2_000 }, () => generateRoomSlug()));
    expect(slugs.size).toBe(2_000);
    for (const s of slugs) expect(RoomSlug.safeParse(s).success).toBe(true);
  });

  it('rejects a random source that returns too few bytes', () => {
    expect(() => generateRoomSlug(() => new Uint8Array(3))).toThrow(/too few bytes/);
  });
});

describe('MediaId', () => {
  it.each([
    'yt:dQw4w9WgXcQ',
    'netflix:81234567',
    'file:9f86d081884c7d65',
    'prime:amzn1.dv.gti-abc',
  ])('accepts %s', (id) => {
    expect(MediaId.safeParse(id).success).toBe(true);
  });

  it.each(['', 'yt', ':abc', 'YT:abc', 'yt:', 'yt:has space', `yt:${'a'.repeat(129)}`, '1yt:abc'])(
    'rejects %j',
    (id) => {
      expect(MediaId.safeParse(id).success).toBe(false);
    },
  );
});

describe('Id', () => {
  it('accepts UUIDs (incl. v7) and rejects other strings', () => {
    expect(Id.safeParse('01936f8e-7c1a-7d3e-9b2f-4a5c6d7e8f90').success).toBe(true);
    expect(Id.safeParse('not-a-uuid').success).toBe(false);
  });
});
