import { describe, expect, it } from 'vitest';
import { ingestUrl, keyHint, Sealer } from './seal.js';

describe('Sealer', () => {
  it('round-trips, randomises and rejects tampering or the wrong key', () => {
    const sealer = new Sealer('a'.repeat(32));
    const a = sealer.seal('live_123_secret');
    expect(a).not.toContain('secret');
    expect(sealer.seal('live_123_secret')).not.toBe(a);
    expect(sealer.open(a)).toBe('live_123_secret');
    const bytes = Buffer.from(a, 'base64');
    bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 1;
    expect(() => sealer.open(bytes.toString('base64'))).toThrow();
    expect(() => new Sealer('b'.repeat(32)).open(a)).toThrow();
  });

  it('hints and joins keys', () => {
    expect(keyHint('live_abcd1234')).toBe('••••1234');
    expect(ingestUrl('rtmp://live.twitch.tv/app/', 'k')).toBe('rtmp://live.twitch.tv/app/k');
  });
});
