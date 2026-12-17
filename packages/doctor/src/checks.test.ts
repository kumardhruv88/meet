import { describe, expect, it } from 'vitest';
import {
  httpCheck,
  livekitHttpUrl,
  postgresCheck,
  redisCheck,
  storageCheck,
  type FileSystem,
  type KeyValueClient,
  type SqlClient,
} from './checks.js';

const signal = new AbortController().signal;
const PG_URL = 'postgresql://owner:pw@db.example.com/neondb';
const REDIS_URL = 'rediss://default:tok@cache.example.com:6379';

function fakeSql(rows: Record<string, unknown>[], opts: { failConnect?: boolean } = {}) {
  const calls: string[] = [];
  const client: SqlClient = {
    connect: () => {
      calls.push('connect');
      return opts.failConnect
        ? Promise.reject(new Error('password authentication failed'))
        : Promise.resolve();
    },
    query: () => {
      calls.push('query');
      return Promise.resolve({ rows });
    },
    end: () => {
      calls.push('end');
      return Promise.resolve();
    },
  };
  return { client, calls };
}

describe('postgresCheck', () => {
  it('reports the server version when pgvector is available', async () => {
    const { client, calls } = fakeSql([{ version: '17.2', vector: true }]);
    await expect(postgresCheck(PG_URL, () => client).run(signal)).resolves.toBe(
      'PostgreSQL 17.2 at db.example.com (pgvector available)',
    );
    expect(calls).toEqual(['connect', 'query', 'end']);
  });

  it('fails when pgvector is missing', async () => {
    const { client } = fakeSql([{ version: '16.1', vector: false }]);
    await expect(postgresCheck(PG_URL, () => client).run(signal)).rejects.toThrow(/pgvector/);
  });

  it('fails on an unexpected row shape', async () => {
    const { client } = fakeSql([{ version: 17, vector: 'yes' }]);
    await expect(postgresCheck(PG_URL, () => client).run(signal)).rejects.toThrow(/row shape/);
  });

  it('fails on an empty result and still closes the connection', async () => {
    const { client, calls } = fakeSql([]);
    await expect(postgresCheck(PG_URL, () => client).run(signal)).rejects.toThrow(/no rows/);
    expect(calls.at(-1)).toBe('end');
  });

  it('closes the connection when connecting fails', async () => {
    const { client, calls } = fakeSql([], { failConnect: true });
    const check = postgresCheck(PG_URL, () => client);
    expect(check.required).toBe(true);
    await expect(check.run(signal)).rejects.toThrow(/authentication/);
    expect(calls).toEqual(['connect', 'end']);
  });
});

function fakeRedis(behaviour: { pong?: string; corrupt?: boolean; quitFails?: boolean } = {}) {
  const store = new Map<string, string>();
  const state = { disconnected: false, quit: false };
  const client: KeyValueClient = {
    connect: () => Promise.resolve(),
    ping: () => Promise.resolve(behaviour.pong ?? 'PONG'),
    set: (key, value) => {
      store.set(key, behaviour.corrupt ? 'other' : value);
      return Promise.resolve('OK');
    },
    get: (key) => Promise.resolve(store.get(key) ?? null),
    del: (key) => Promise.resolve(store.delete(key) ? 1 : 0),
    quit: () => {
      state.quit = true;
      return behaviour.quitFails ? Promise.reject(new Error('closed')) : Promise.resolve('OK');
    },
    disconnect: () => {
      state.disconnected = true;
    },
  };
  return { client, store, state };
}

describe('redisCheck', () => {
  it('pings, writes and reads only under the key prefix, then cleans up', async () => {
    const { client, store, state } = fakeRedis();
    const keys: string[] = [];
    const spying: KeyValueClient = {
      ...client,
      set: (key, ...rest) => {
        keys.push(key);
        return client.set(key, ...rest);
      },
    };
    await expect(redisCheck(REDIS_URL, 'watchalong:', () => spying).run(signal)).resolves.toBe(
      'PING ok, read/write ok at cache.example.com (prefix "watchalong:")',
    );
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^watchalong:doctor:[0-9a-f-]{36}$/);
    expect(store.size).toBe(0);
    expect(state.quit).toBe(true);
  });

  it('fails on an unexpected PING reply', async () => {
    const { client } = fakeRedis({ pong: 'LOADING' });
    await expect(redisCheck(REDIS_URL, 'wa:', () => client).run(signal)).rejects.toThrow(/LOADING/);
  });

  it('fails when the value read back differs', async () => {
    const { client } = fakeRedis({ corrupt: true });
    await expect(redisCheck(REDIS_URL, 'wa:', () => client).run(signal)).rejects.toThrow(
      /did not match/,
    );
  });

  it('force-disconnects when a graceful quit fails', async () => {
    const { client, state } = fakeRedis({ quitFails: true });
    await redisCheck(REDIS_URL, 'wa:', () => client).run(signal);
    expect(state.disconnected).toBe(true);
  });
});

describe('httpCheck', () => {
  it('passes on a 2xx response', async () => {
    const check = httpCheck({
      name: 'Mailpit',
      url: 'http://localhost:8025/api/v1/info',
      required: false,
      hint: 'run mailpit',
      fetch: () => Promise.resolve({ ok: true, status: 200 }),
    });
    await expect(check.run(signal)).resolves.toBe('reachable at http://localhost:8025/api/v1/info');
    expect(check.required).toBe(false);
  });

  it('fails on an error status', async () => {
    const check = httpCheck({
      name: 'LiveKit',
      url: 'http://localhost:7880/',
      required: false,
      hint: '',
      fetch: () => Promise.resolve({ ok: false, status: 503 }),
    });
    await expect(check.run(signal)).rejects.toThrow('http://localhost:7880/ answered HTTP 503');
  });

  it('passes the abort signal to fetch', async () => {
    let received: AbortSignal | undefined;
    await httpCheck({
      name: 'x',
      url: 'http://x/',
      required: false,
      hint: '',
      fetch: (_url, init) => {
        received = init.signal;
        return Promise.resolve({ ok: true, status: 200 });
      },
    }).run(signal);
    expect(received).toBe(signal);
  });
});

describe('livekitHttpUrl', () => {
  it.each([
    ['ws://localhost:7880', 'http://localhost:7880/'],
    ['wss://lk.example.com', 'https://lk.example.com/'],
  ])('%s → %s', (input, expected) => {
    expect(livekitHttpUrl(input)).toBe(expected);
  });
});

describe('storageCheck', () => {
  function memoryFs(opts: { corrupt?: boolean } = {}) {
    const files = new Map<string, string>();
    const dirs: string[] = [];
    const fs: FileSystem = {
      mkdir: (path) => {
        dirs.push(path);
        return Promise.resolve(undefined);
      },
      writeFile: (path, data) => {
        files.set(path, opts.corrupt ? 'x' : data);
        return Promise.resolve();
      },
      readFile: (path) => Promise.resolve(files.get(path) ?? ''),
      rm: (path) => {
        files.delete(path);
        return Promise.resolve();
      },
    };
    return { fs, files, dirs };
  }

  it('creates the folder, round-trips a file and removes it', async () => {
    const { fs, files, dirs } = memoryFs();
    await expect(storageCheck('.data/storage/', fs).run(signal)).resolves.toBe(
      'writable at .data/storage/',
    );
    expect(dirs).toEqual(['.data/storage/']);
    expect(files.size).toBe(0);
  });

  it('fails on a read-back mismatch and still cleans up', async () => {
    const { fs, files } = memoryFs({ corrupt: true });
    await expect(storageCheck('dir', fs).run(signal)).rejects.toThrow(/mismatch/);
    expect(files.size).toBe(0);
  });
});
