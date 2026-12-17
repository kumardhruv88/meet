import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { Env } from '@watchalong/config';

/**
 * File storage for chat attachments (docs/13): the local filesystem in
 * development, Cloudflare R2 (S3 API) in production. Keys look like
 * `rooms/<roomId>/<attachmentId>.webp`; nothing user-controlled goes into them.
 */
export interface Storage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** The object, or null when it does not exist. */
  get(key: string): Promise<{ body: Buffer; contentType: string } | null>;
  delete(keys: string[]): Promise<void>;
  /** Where browsers load the object from. */
  url(key: string): string;
}

const SAFE_KEY = /^[a-z0-9][a-z0-9/_.-]{0,200}$/;

export function assertKey(key: string): void {
  if (!SAFE_KEY.test(key) || key.includes('..') || key.includes('//'))
    throw new Error(`Invalid storage key: ${key}`);
}

const TYPES: Record<string, string> = {
  webp: 'image/webp',
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
};

/** Objects in memory: tests and throwaway runs. */
export function memoryStorage(publicBase: string): Storage & { keys(): string[] } {
  const objects = new Map<string, { body: Buffer; contentType: string }>();
  return {
    put(key, body, contentType) {
      assertKey(key);
      objects.set(key, { body, contentType });
      return Promise.resolve();
    },
    get: (key) => Promise.resolve(objects.get(key) ?? null),
    delete(keys) {
      for (const k of keys) objects.delete(k);
      return Promise.resolve();
    },
    url: (key) => `${publicBase}/${key}`,
    keys: () => [...objects.keys()],
  };
}

/** Files under a directory; served by the API at `<apiUrl>/v1/files/<key>`. */
export function fsStorage(dir: string, publicBase: string): Storage {
  const root = resolve(dir);
  const path = (key: string) => {
    assertKey(key);
    const full = resolve(root, key);
    if (!full.startsWith(root + sep)) throw new Error(`Invalid storage key: ${key}`);
    return full;
  };
  return {
    async put(key, body) {
      const full = path(key);
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, body);
    },
    async get(key) {
      try {
        const body = await readFile(path(key));
        const ext = key.slice(key.lastIndexOf('.') + 1);
        return { body, contentType: TYPES[ext] ?? 'application/octet-stream' };
      } catch {
        return null;
      }
    },
    async delete(keys) {
      await Promise.all(keys.map((k) => rm(path(k), { force: true })));
    },
    url: (key) => `${publicBase}/${key}`,
  };
}

/** Cloudflare R2 through its S3-compatible API. */
export function r2Storage(
  config: { accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string },
  publicBase: string,
  /** For tests: a stand-in for the S3 client. */
  client: Pick<S3Client, 'send'> = new S3Client({
    region: 'auto',
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  }),
): Storage {
  const Bucket = config.bucket;
  return {
    async put(key, body, contentType) {
      assertKey(key);
      await client.send(
        new PutObjectCommand({
          Bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          CacheControl: 'public, max-age=31536000, immutable',
        }),
      );
    },
    async get(key) {
      assertKey(key);
      try {
        const res = await client.send(new GetObjectCommand({ Bucket, Key: key }));
        if (res.Body === undefined) return null;
        return {
          body: Buffer.from(await res.Body.transformToByteArray()),
          contentType: res.ContentType ?? 'application/octet-stream',
        };
      } catch (error) {
        if (error instanceof NoSuchKey) return null;
        throw error;
      }
    },
    async delete(keys) {
      if (keys.length === 0) return;
      keys.forEach(assertKey);
      await client.send(
        new DeleteObjectsCommand({ Bucket, Delete: { Objects: keys.map((Key) => ({ Key })) } }),
      );
    },
    url: (key) => `${publicBase}/${key}`,
  };
}

/** The storage the environment asks for. */
export function storageFromEnv(env: Env): Storage {
  const servedByApi = `${env.API_URL.replace(/\/$/, '')}/v1/files`;
  const publicBase = (env.STORAGE_PUBLIC_URL ?? servedByApi).replace(/\/$/, '');
  if (
    env.STORAGE_DRIVER === 'r2' &&
    env.R2_ACCOUNT_ID !== undefined &&
    env.R2_ACCESS_KEY_ID !== undefined &&
    env.R2_SECRET_ACCESS_KEY !== undefined &&
    env.R2_BUCKET !== undefined
  ) {
    return r2Storage(
      {
        accountId: env.R2_ACCOUNT_ID,
        accessKeyId: env.R2_ACCESS_KEY_ID,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        bucket: env.R2_BUCKET,
      },
      publicBase,
    );
  }
  return fsStorage(env.STORAGE_DIR, publicBase);
}
