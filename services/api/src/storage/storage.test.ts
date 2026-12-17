import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testEnv } from '../test/app.js';
import { assertKey, fsStorage, memoryStorage, r2Storage, storageFromEnv } from './storage.js';

describe('assertKey', () => {
  it.each(['../etc/passwd', '/abs', 'a//b', 'rooms/../../x', 'UPPER', 'a b', ''])(
    'refuses %j',
    (key) => {
      expect(() => {
        assertKey(key);
      }).toThrow('Invalid storage key');
    },
  );
});

describe('fsStorage', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'wa-storage-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('stores, reads and deletes files under its directory only', async () => {
    const storage = fsStorage(dir, 'http://api/v1/files');
    await storage.put('rooms/r1/a.webp', Buffer.from('img'), 'image/webp');
    expect(await storage.get('rooms/r1/a.webp')).toEqual({
      body: Buffer.from('img'),
      contentType: 'image/webp',
    });
    await storage.put('rooms/r1/b.bin', Buffer.from('x'), 'application/octet-stream');
    expect((await storage.get('rooms/r1/b.bin'))?.contentType).toBe('application/octet-stream');
    expect(await storage.get('rooms/r1/missing.webp')).toBeNull();
    await storage.delete(['rooms/r1/a.webp', 'rooms/r1/missing.webp']);
    expect(await storage.get('rooms/r1/a.webp')).toBeNull();
    await expect(storage.put('../escape.webp', Buffer.from(''), 'image/webp')).rejects.toThrow();
    expect(storage.url('rooms/r1/a.webp')).toBe('http://api/v1/files/rooms/r1/a.webp');
  });
});

describe('r2Storage', () => {
  it('maps the storage interface onto S3 commands', async () => {
    const sent: unknown[] = [];
    const client = {
      send(command: unknown) {
        sent.push(command);
        if (command instanceof GetObjectCommand) {
          if (command.input.Key === 'gone.webp')
            return Promise.reject(new NoSuchKey({ message: 'gone', $metadata: {} }));
          if (command.input.Key === 'empty.webp') return Promise.resolve({});
          return Promise.resolve({
            ContentType: 'image/webp',
            Body: { transformToByteArray: () => Promise.resolve(new Uint8Array([1, 2])) },
          });
        }
        return Promise.resolve({});
      },
    };
    const storage = r2Storage(
      { accountId: 'a', accessKeyId: 'k', secretAccessKey: 's', bucket: 'b' },
      'https://cdn.example',
      client,
    );
    await storage.put('rooms/r/a.webp', Buffer.from('x'), 'image/webp');
    expect(sent[0]).toBeInstanceOf(PutObjectCommand);
    expect(await storage.get('rooms/r/a.webp')).toEqual({
      body: Buffer.from([1, 2]),
      contentType: 'image/webp',
    });
    expect(await storage.get('gone.webp')).toBeNull();
    expect(await storage.get('empty.webp')).toBeNull();
    await storage.delete([]);
    await storage.delete(['rooms/r/a.webp']);
    expect(sent.at(-1)).toBeInstanceOf(DeleteObjectsCommand);
    expect(storage.url('k.webp')).toBe('https://cdn.example/k.webp');
  });
});

describe('storageFromEnv', () => {
  it('uses the filesystem by default and R2 when configured', () => {
    expect(storageFromEnv(testEnv).url('a.webp')).toBe(`${testEnv.API_URL}/v1/files/a.webp`);
    const r2 = storageFromEnv({
      ...testEnv,
      STORAGE_DRIVER: 'r2',
      R2_ACCOUNT_ID: 'a',
      R2_ACCESS_KEY_ID: 'k',
      R2_SECRET_ACCESS_KEY: 's',
      R2_BUCKET: 'b',
      STORAGE_PUBLIC_URL: 'https://cdn.example/',
    });
    expect(r2.url('a.webp')).toBe('https://cdn.example/a.webp');
  });

  it('memoryStorage lists what it holds', async () => {
    const storage = memoryStorage('http://x');
    await storage.put('a.webp', Buffer.from(''), 'image/webp');
    expect(storage.keys()).toEqual(['a.webp']);
    expect(await storage.get('b.webp')).toBeNull();
  });
});
