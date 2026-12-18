import { describe, expect, it } from 'vitest';
import { ConfigError, loadEnv, redactUrl } from './env.js';

const SECRET = 'S3cr3t-pa55word';
const minimal = {
  DATABASE_URL: `postgresql://owner:${SECRET}@db.example.com/neondb?sslmode=require`,
  REDIS_URL: `rediss://default:${SECRET}@cache.example.com:6379`,
};

const errorOf = (source: Record<string, string | undefined>): ConfigError => {
  try {
    loadEnv(source);
  } catch (error) {
    if (error instanceof ConfigError) return error;
    throw error;
  }
  throw new Error('expected loadEnv to throw');
};

describe('loadEnv', () => {
  it('applies development defaults', () => {
    const env = loadEnv(minimal);
    expect(env).toMatchObject({
      NODE_ENV: 'development',
      APP_URL: 'http://localhost:7645',
      API_PORT: 4000,
      REDIS_KEY_PREFIX: 'watchalong:',
      LIVEKIT_URL: 'ws://localhost:7880',
      LIVEKIT_API_KEY: 'devkey',
      LIVEKIT_API_SECRET: 'secret',
      SMTP_HOST: 'localhost',
      SMTP_PORT: 1025,
      STORAGE_DRIVER: 'fs',
      STORAGE_DIR: '.data/storage',
    });
  });

  it('falls back to DATABASE_URL for the direct (migration) connection', () => {
    expect(loadEnv(minimal).DIRECT_DATABASE_URL).toBe(minimal.DATABASE_URL);
    const direct = 'postgres://owner:x@direct.example.com/neondb';
    expect(loadEnv({ ...minimal, DIRECT_DATABASE_URL: direct }).DIRECT_DATABASE_URL).toBe(direct);
  });

  it('coerces numeric ports', () => {
    expect(loadEnv({ ...minimal, API_PORT: '8080', SMTP_PORT: '2525' })).toMatchObject({
      API_PORT: 8080,
      SMTP_PORT: 2525,
    });
  });

  it('treats empty and whitespace-only values as unset', () => {
    const env = loadEnv({ ...minimal, APP_URL: '', TMDB_API_KEY: '   ', REDIS_KEY_PREFIX: '' });
    expect(env.APP_URL).toBe('http://localhost:7645');
    expect(env.TMDB_API_KEY).toBeUndefined();
    expect(env.REDIS_KEY_PREFIX).toBe('watchalong:');
  });

  it('returns a frozen object', () => {
    expect(Object.isFrozen(loadEnv(minimal))).toBe(true);
  });

  it('reports every missing required variable at once', () => {
    const error = errorOf({});
    expect(error.issues).toEqual([
      { variable: 'DATABASE_URL', message: 'is required' },
      { variable: 'REDIS_URL', message: 'is required' },
    ]);
    expect(error.message).toContain('DATABASE_URL is required');
  });

  it.each([
    ['DATABASE_URL', 'mysql://u:p@host/db'],
    ['DATABASE_URL', 'not a url'],
    ['REDIS_URL', 'http://cache.example.com'],
    ['LIVEKIT_URL', 'http://localhost:7880'],
    ['APP_URL', 'ftp://example.com'],
    ['API_PORT', '70000'],
    ['API_PORT', 'abc'],
    ['REDIS_KEY_PREFIX', 'WatchAlong'],
    ['REDIS_KEY_PREFIX', 'watchalong'],
    ['NODE_ENV', 'staging'],
    ['STORAGE_DRIVER', 's3'],
  ])('rejects invalid %s=%s', (variable, value) => {
    expect(errorOf({ ...minimal, [variable]: value }).issues.map((i) => i.variable)).toContain(
      variable,
    );
  });

  it('never includes secret values in error messages', () => {
    const error = errorOf({
      ...minimal,
      REDIS_URL: `http://user:${SECRET}@host`,
      API_PORT: SECRET,
    });
    expect(error.message).not.toContain(SECRET);
    expect(JSON.stringify(error.issues)).not.toContain(SECRET);
  });

  describe('production', () => {
    const prod = {
      ...minimal,
      NODE_ENV: 'production',
      LIVEKIT_API_KEY: 'APIkey',
      LIVEKIT_API_SECRET: 'x'.repeat(32),
      JWT_PRIVATE_KEY: 'pem',
      IP_HASH_SALT: 's'.repeat(16),
      STORAGE_DRIVER: 'r2',
      R2_ACCOUNT_ID: 'acc',
      R2_ACCESS_KEY_ID: 'id',
      R2_SECRET_ACCESS_KEY: 'key',
      R2_BUCKET: 'bucket',
    };

    it('accepts a complete production config', () => {
      expect(loadEnv(prod).NODE_ENV).toBe('production');
    });

    it('requires real LiveKit credentials', () => {
      const error = errorOf({ ...prod, LIVEKIT_API_KEY: undefined, LIVEKIT_API_SECRET: 'short' });
      expect(error.issues.map((i) => i.variable)).toEqual([
        'LIVEKIT_API_KEY',
        'LIVEKIT_API_SECRET',
      ]);
    });

    it('refuses to switch rate limits off', () => {
      expect(errorOf({ ...prod, RATE_LIMITS: 'off' }).issues.map((i) => i.variable)).toEqual([
        'RATE_LIMITS',
      ]);
    });

    it('forbids filesystem storage', () => {
      expect(errorOf({ ...prod, STORAGE_DRIVER: 'fs' }).issues).toEqual([
        { variable: 'STORAGE_DRIVER', message: expect.stringContaining('must be "r2"') as string },
      ]);
    });
  });

  it('requires all R2 settings when the r2 driver is selected', () => {
    const error = errorOf({ ...minimal, STORAGE_DRIVER: 'r2', R2_BUCKET: 'b' });
    expect(error.issues.map((i) => i.variable)).toEqual([
      'R2_ACCOUNT_ID',
      'R2_ACCESS_KEY_ID',
      'R2_SECRET_ACCESS_KEY',
    ]);
  });
});

describe('redactUrl', () => {
  it('hides credentials and query parameters', () => {
    const redacted = redactUrl(minimal.DATABASE_URL);
    expect(redacted).toBe('postgresql://***:***@db.example.com/neondb?…');
    expect(redacted).not.toContain(SECRET);
  });

  it('leaves URLs without credentials readable', () => {
    expect(redactUrl('ws://localhost:7880')).toBe('ws://localhost:7880/');
  });

  it('handles invalid input', () => {
    expect(redactUrl('nope')).toBe('[invalid url]');
  });
});

describe('auth settings', () => {
  const base = { DATABASE_URL: 'postgresql://u:p@h/db', REDIS_URL: 'redis://h:6379' };

  it('requires a signing key and IP salt in production', () => {
    expect(() =>
      loadEnv({
        ...base,
        NODE_ENV: 'production',
        LIVEKIT_API_KEY: 'k',
        LIVEKIT_API_SECRET: 'x'.repeat(32),
        STORAGE_DRIVER: 'r2',
        R2_ACCOUNT_ID: 'a',
        R2_ACCESS_KEY_ID: 'a',
        R2_SECRET_ACCESS_KEY: 'a',
        R2_BUCKET: 'a',
      }),
    ).toThrow(/JWT_PRIVATE_KEY[\s\S]*IP_HASH_SALT|IP_HASH_SALT[\s\S]*JWT_PRIVATE_KEY/);
  });

  it('parses SMTP_SECURE and defaults the dev salt', () => {
    const env = loadEnv({ ...base, SMTP_SECURE: 'true' });
    expect(env.SMTP_SECURE).toBe(true);
    expect(env.IP_HASH_SALT).toBe('dev-only-ip-salt');
    expect(loadEnv(base).SMTP_SECURE).toBe(false);
  });
});
