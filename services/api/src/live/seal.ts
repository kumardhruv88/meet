import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * AES-256-GCM for secrets at rest (stream keys, docs/17 §4). Output is
 * base64(iv | tag | ciphertext); a wrong key or a changed byte fails to open.
 */
export class Sealer {
  private readonly key: Buffer;

  constructor(secret: string) {
    this.key = createHash('sha256').update(`watchalong:stream-keys:${secret}`).digest();
  }

  seal(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
  }

  open(sealed: string): string {
    const raw = Buffer.from(sealed, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', this.key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  }
}

/** What the UI may show of a key: its last four characters. */
export const keyHint = (key: string): string => `••••${key.slice(-4)}`;

/** The RTMP URL an ingest expects: base URL and key joined by one slash. */
export const ingestUrl = (base: string, key: string): string =>
  `${base.replace(/\/+$/, '')}/${key}`;
