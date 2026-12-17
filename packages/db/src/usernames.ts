/** Username rules shared with the users_username_format CHECK constraint. */
export const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

const SUFFIX_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/** Lowercases and trims an email; the users_email_lowercase CHECK requires it. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Turns a display name or email local part into a valid username base:
 * ASCII letters/digits/underscore only, 3–15 chars (room for a suffix).
 */
export function usernameBase(source: string): string {
  const cleaned = source
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 15)
    .replace(/_+$/, '');
  return cleaned.length >= 3 ? cleaned : `user${cleaned}`.slice(0, 15).padEnd(4, '0');
}

/** `base` plus `_` and `length` random chars, always matching USERNAME_PATTERN. */
export function withSuffix(
  base: string,
  random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array,
  length = 4,
): string {
  const bytes = random(new Uint8Array(length));
  let suffix = '';
  for (const byte of bytes) suffix += SUFFIX_ALPHABET.charAt(byte & 31);
  return `${base.slice(0, 20 - length - 1)}_${suffix}`;
}
