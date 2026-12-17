import { randomUUID } from 'node:crypto';
import type { Check } from './runner.js';

/** The subset of a SQL client the Postgres check needs (satisfied by `pg.Client`). */
export interface SqlClient {
  connect(): Promise<unknown>;
  query(sql: string): Promise<{ rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
}

/** The subset of a Redis client the Redis check needs (satisfied by ioredis). */
export interface KeyValueClient {
  connect(): Promise<unknown>;
  ping(): Promise<string>;
  set(key: string, value: string, mode: 'EX', seconds: number): Promise<unknown>;
  get(key: string): Promise<string | null>;
  del(key: string): Promise<number>;
  quit(): Promise<unknown>;
  disconnect(): void;
}

export interface FileSystem {
  mkdir(path: string, options: { recursive: true }): Promise<unknown>;
  writeFile(path: string, data: string): Promise<void>;
  readFile(path: string, encoding: 'utf8'): Promise<string>;
  rm(path: string, options: { force: true }): Promise<void>;
}

export type FetchLike = (
  url: string,
  init: { signal: AbortSignal },
) => Promise<{ ok: boolean; status: number }>;

export function postgresCheck(url: string, createClient: (url: string) => SqlClient): Check {
  return {
    name: 'Postgres',
    required: true,
    hint: 'Set DATABASE_URL in .env to your Neon connection string (see docs/13 §2).',
    async run() {
      const client = createClient(url);
      try {
        await client.connect();
        const { rows } = await client.query(
          "select current_setting('server_version') as version, " +
            "exists(select 1 from pg_available_extensions where name = 'vector') as vector",
        );
        const row = rows[0];
        if (!row) throw new Error('version query returned no rows');
        const { version, vector } = row;
        if (typeof version !== 'string' || typeof vector !== 'boolean') {
          throw new Error('version query returned an unexpected row shape');
        }
        if (!vector) throw new Error(`PostgreSQL ${version} is missing the pgvector extension`);
        return `PostgreSQL ${version} at ${new URL(url).hostname} (pgvector available)`;
      } finally {
        await client.end().catch(() => undefined);
      }
    },
  };
}

export function redisCheck(
  url: string,
  keyPrefix: string,
  createClient: (url: string) => KeyValueClient,
): Check {
  return {
    name: 'Redis',
    required: true,
    hint: 'Set REDIS_URL in .env (Upstash: rediss://default:<token>@<endpoint>:6379).',
    async run() {
      const client = createClient(url);
      // Only ever touches a key under our prefix, so a shared database is safe.
      const key = `${keyPrefix}doctor:${randomUUID()}`;
      const value = randomUUID();
      try {
        await client.connect();
        const pong = await client.ping();
        if (pong !== 'PONG') throw new Error(`unexpected PING reply: ${pong}`);
        await client.set(key, value, 'EX', 30);
        const read = await client.get(key);
        if (read !== value) throw new Error('value read back did not match value written');
        await client.del(key);
        return `PING ok, read/write ok at ${new URL(url).hostname} (prefix "${keyPrefix}")`;
      } finally {
        await client.quit().catch(() => {
          client.disconnect();
        });
      }
    },
  };
}

export function httpCheck(options: {
  name: string;
  url: string;
  required: boolean;
  hint: string;
  fetch: FetchLike;
}): Check {
  return {
    name: options.name,
    required: options.required,
    hint: options.hint,
    async run(signal) {
      const response = await options.fetch(options.url, { signal });
      if (!response.ok) throw new Error(`${options.url} answered HTTP ${response.status}`);
      return `reachable at ${options.url}`;
    },
  };
}

/** LiveKit serves plain HTTP on the same port as its WebSocket endpoint. */
export function livekitHttpUrl(wsUrl: string): string {
  const url = new URL(wsUrl);
  url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
  return url.toString();
}

export function storageCheck(dir: string, fs: FileSystem): Check {
  return {
    name: 'Storage',
    required: true,
    hint: 'STORAGE_DIR must be a writable folder.',
    async run() {
      await fs.mkdir(dir, { recursive: true });
      const file = `${dir.replace(/[\\/]+$/, '')}/.doctor-${randomUUID()}`;
      try {
        await fs.writeFile(file, 'ok');
        if ((await fs.readFile(file, 'utf8')) !== 'ok') throw new Error('read-back mismatch');
      } finally {
        await fs.rm(file, { force: true });
      }
      return `writable at ${dir}`;
    },
  };
}
