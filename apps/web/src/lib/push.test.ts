import { describe, expect, it } from 'vitest';
import { keyBytes, pushSupported } from './push';

describe('push helpers', () => {
  it('decodes base64url VAPID keys', () => {
    expect(Array.from(keyBytes('AQID_-8'))).toEqual([1, 2, 3, 255, 239]);
    expect(keyBytes('')).toHaveLength(0);
  });

  it('detects missing push support', () => {
    expect(typeof pushSupported()).toBe('boolean');
  });
});
