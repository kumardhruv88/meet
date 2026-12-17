import { z } from 'zod';

/** Entity ids are UUIDs (v7 in practice: time-sortable), see docs/07 §2. */
export const Id = z.uuid();
export type Id = z.infer<typeof Id>;

/**
 * Room slugs look like `abc-defg-hij`: 10 characters from a 32-symbol alphabet
 * (≈50 bits, docs/12 §1). Look-alike characters (l, o, 0, 1) are excluded so
 * slugs are easy to read aloud and type.
 */
export const SLUG_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const SLUG_GROUPS = [3, 4, 3] as const;
const slugChar = `[${SLUG_ALPHABET}]`;
const SLUG_PATTERN = new RegExp(`^${SLUG_GROUPS.map((n) => `${slugChar}{${n}}`).join('-')}$`);

export const RoomSlug = z.string().regex(SLUG_PATTERN, 'must look like abc-defg-hij');
export type RoomSlug = z.infer<typeof RoomSlug>;

export type RandomSource = (bytes: Uint8Array<ArrayBuffer>) => Uint8Array;

const defaultRandom: RandomSource = (bytes) => globalThis.crypto.getRandomValues(bytes);

/**
 * Generates a room slug from a cryptographically secure random source.
 * The alphabet has exactly 32 symbols, so `byte & 31` is unbiased.
 */
export function generateRoomSlug(random: RandomSource = defaultRandom): RoomSlug {
  const length = SLUG_GROUPS.reduce((sum, n) => sum + n, 0);
  const bytes = random(new Uint8Array(length));
  if (bytes.length < length) throw new Error('random source returned too few bytes');
  const chars = Array.from(bytes.subarray(0, length), (b) => SLUG_ALPHABET.charAt(b & 31));
  const parts: string[] = [];
  let offset = 0;
  for (const n of SLUG_GROUPS) {
    parts.push(chars.slice(offset, offset + n).join(''));
    offset += n;
  }
  return parts.join('-');
}

/**
 * Canonical media id: `<source>:<id>`, e.g. `yt:dQw4w9WgXcQ`, `netflix:81234567`,
 * `file:<sha256>` (docs/05 §6.2).
 */
export const MediaId = z
  .string()
  .max(160)
  .regex(/^[a-z][a-z0-9]{0,15}:[A-Za-z0-9._~-]{1,128}$/, 'must look like source:id');
export type MediaId = z.infer<typeof MediaId>;
