import { z } from 'zod';

/**
 * Environment configuration for every WatchAlong service (docs/13 §2).
 * Values come from process environment variables (loaded from `.env` locally).
 * Validation errors list variable names and problems, never values, so
 * secrets cannot leak into logs.
 */

const urlWithProtocols = (protocols: readonly string[], label: string) =>
  z.string().refine(
    (value) => {
      try {
        return protocols.includes(new URL(value).protocol);
      } catch {
        return false;
      }
    },
    { error: `must be a valid ${label} URL (${protocols.join(' or ')}//…)` },
  );

const postgresUrl = urlWithProtocols(['postgres:', 'postgresql:'], 'Postgres');

const port = z.coerce.number().int().min(1).max(65_535);

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_URL: urlWithProtocols(['http:', 'https:'], 'HTTP').default('http://localhost:7645'),
    API_PORT: port.default(4000),
    /** Public base URL of the API (OAuth callbacks are built from it). */
    API_URL: urlWithProtocols(['http:', 'https:'], 'HTTP').default('http://localhost:4000'),

    /** ES256 private key (PKCS#8 PEM, `\n` escapes allowed) that signs access tokens.
     * Optional in development (an ephemeral key is generated); required in production. */
    JWT_PRIVATE_KEY: z.string().min(1).optional(),
    /** Salt for hashing client IPs before storage. Required (≥16 chars) in production. */
    IP_HASH_SALT: z.string().min(1).optional(),
    GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
    GITHUB_CLIENT_ID: z.string().min(1).optional(),
    GITHUB_CLIENT_SECRET: z.string().min(1).optional(),

    /** Pooled connection string, used by the running app. */
    DATABASE_URL: postgresUrl,
    /** Postgres connections per API process (keep it under the server's or pooler's limit). */
    DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
    /** Direct (non-pooled) connection string, used for migrations. Falls back to DATABASE_URL. */
    DIRECT_DATABASE_URL: postgresUrl.optional(),

    REDIS_URL: urlWithProtocols(['redis:', 'rediss:'], 'Redis'),
    /** Every key this app writes starts with this prefix, so a Redis database can be shared safely. */
    REDIS_KEY_PREFIX: z
      .string()
      .regex(/^[a-z0-9-]+:$/, 'must be lowercase letters, digits or dashes, ending with ":"')
      .default('watchalong:'),

    LIVEKIT_URL: urlWithProtocols(['ws:', 'wss:'], 'WebSocket').default('ws://localhost:7880'),
    LIVEKIT_API_KEY: z.string().min(1).optional(),
    LIVEKIT_API_SECRET: z.string().min(1).optional(),

    /** `log` prints emails (magic links) to the API console: no mail server needed locally. Defaults to `smtp` in production, `log` otherwise. */
    MAIL_DRIVER: z.enum(['smtp', 'log']).optional(),
    SMTP_HOST: z.string().min(1).default('localhost'),
    SMTP_PORT: port.default(1025),
    /** Implicit TLS (port 465). Mailpit in development needs neither TLS nor auth. */
    SMTP_SECURE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    SMTP_USER: z.string().min(1).optional(),
    SMTP_PASS: z.string().min(1).optional(),
    MAIL_FROM: z.string().min(3).default('WatchAlong <no-reply@watchalong.local>'),
    /** Mailpit web UI/API, used in development and tests to read sent emails. */
    MAILPIT_URL: urlWithProtocols(['http:', 'https:'], 'HTTP').default('http://localhost:8025'),

    STORAGE_DRIVER: z.enum(['fs', 'r2']).default('fs'),
    STORAGE_DIR: z.string().min(1).default('.data/storage'),
    R2_ACCOUNT_ID: z.string().min(1).optional(),
    R2_ACCESS_KEY_ID: z.string().min(1).optional(),
    R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    R2_BUCKET: z.string().min(1).optional(),
    /** Public base URL of the bucket (custom domain on R2); files are served by the API otherwise. */
    STORAGE_PUBLIC_URL: z.url().optional(),
    /** Tenor GIF search (free key, Google Cloud console); GIFs are off without it. */
    TENOR_API_KEY: z.string().min(1).optional(),
    /** Google Safe Browsing (free key); link previews skip the check without it. */
    SAFE_BROWSING_API_KEY: z.string().min(1).optional(),

    TMDB_API_KEY: z.string().min(1).optional(),
    OMDB_API_KEY: z.string().min(1).optional(),
    /** Web Push (VAPID) keys for reminders; `npx web-push generate-vapid-keys`. Push is off without them. */
    VAPID_PUBLIC_KEY: z.string().min(1).optional(),
    VAPID_PRIVATE_KEY: z.string().min(1).optional(),
    /** Contact for push services, e.g. `mailto:ops@example.com`. */
    VAPID_SUBJECT: z.string().min(1).default('mailto:noreply@watchalong.app'),
    /** Recommendation embeddings: local MiniLM (default) or the hashing fallback. */
    /** Encrypts Go Live stream keys (any long random string); falls back to the LiveKit secret. */
    STREAM_KEY_SECRET: z.string().min(32).optional(),
    /** Bearer token Prometheus sends to scrape /metrics. */
    /** `off` only for load tests on a throwaway stack; production refuses it. */
    RATE_LIMITS: z.enum(['on', 'off']).default('on'),
    METRICS_TOKEN: z.string().min(16).optional(),
    SENTRY_DSN: z.url().optional(),
    OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
    RECS_EMBEDDER: z.enum(['minilm', 'hash']).optional(),
    /** Where the MiniLM model is cached after its first download. */
    RECS_MODEL_DIR: z.string().min(1).optional(),

    /** Remote kill switch: comma-separated extension adapters to turn off (e.g. `netflix,prime`). */
    EXTENSION_DISABLED_SITES: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean),
      ),
  })
  .superRefine((env, ctx) => {
    const production = env.NODE_ENV === 'production';
    if (production) {
      if (!env.LIVEKIT_API_KEY) {
        ctx.addIssue({
          code: 'custom',
          path: ['LIVEKIT_API_KEY'],
          message: 'is required in production',
        });
      }
      if (!env.LIVEKIT_API_SECRET || env.LIVEKIT_API_SECRET.length < 32) {
        ctx.addIssue({
          code: 'custom',
          path: ['LIVEKIT_API_SECRET'],
          message: 'must be at least 32 characters in production',
        });
      }
      if (env.RATE_LIMITS === 'off') {
        ctx.addIssue({
          code: 'custom',
          path: ['RATE_LIMITS'],
          message: 'cannot be off in production',
        });
      }
      if (!env.JWT_PRIVATE_KEY) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_PRIVATE_KEY'],
          message: 'is required in production',
        });
      }
      if (!env.IP_HASH_SALT || env.IP_HASH_SALT.length < 16) {
        ctx.addIssue({
          code: 'custom',
          path: ['IP_HASH_SALT'],
          message: 'must be at least 16 characters in production',
        });
      }
      if (env.STORAGE_DRIVER === 'fs') {
        ctx.addIssue({
          code: 'custom',
          path: ['STORAGE_DRIVER'],
          message: 'must be "r2" in production (filesystem storage is for development only)',
        });
      }
    }
    if (env.STORAGE_DRIVER === 'r2') {
      for (const key of [
        'R2_ACCOUNT_ID',
        'R2_ACCESS_KEY_ID',
        'R2_SECRET_ACCESS_KEY',
        'R2_BUCKET',
      ] as const) {
        if (!env[key]) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'is required when STORAGE_DRIVER is "r2"',
          });
        }
      }
    }
  })
  .transform((env) => ({
    ...env,
    DIRECT_DATABASE_URL: env.DIRECT_DATABASE_URL ?? env.DATABASE_URL,
    // The LiveKit dev server (`livekit-server --dev`) uses these fixed credentials.
    LIVEKIT_API_KEY: env.LIVEKIT_API_KEY ?? 'devkey',
    LIVEKIT_API_SECRET: env.LIVEKIT_API_SECRET ?? 'secret',
    IP_HASH_SALT: env.IP_HASH_SALT ?? 'dev-only-ip-salt',
  }));

export type Env = Readonly<z.output<typeof envSchema>>;

export interface ConfigIssue {
  readonly variable: string;
  readonly message: string;
}

export class ConfigError extends Error {
  readonly issues: readonly ConfigIssue[];

  constructor(issues: readonly ConfigIssue[]) {
    super(
      `Invalid environment configuration:\n${issues.map((i) => `  - ${i.variable} ${i.message}`).join('\n')}`,
    );
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

/**
 * Validates environment variables and returns a frozen, typed config.
 * Empty strings are treated as unset, so blank lines copied from
 * `.env.example` fall back to defaults instead of failing.
 */
export function loadEnv(source: Readonly<Record<string, string | undefined>> = process.env): Env {
  const cleaned: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined && value.trim() !== '') cleaned[key] = value.trim();
  }

  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => ({
      variable: issue.path.map(String).join('.') || '(root)',
      message:
        issue.code === 'invalid_type' && issue.input === undefined ? 'is required' : issue.message,
    }));
    throw new ConfigError(issues);
  }
  return Object.freeze(result.data);
}

/** Hides the password (and user name) in a connection URL for safe display. */
export function redactUrl(value: string): string {
  try {
    const url = new URL(value);
    if (url.username) url.username = '***';
    if (url.password) url.password = '***';
    const hadQuery = url.search !== '';
    url.search = '';
    return hadQuery ? `${url.toString()}?…` : url.toString();
  } catch {
    return '[invalid url]';
  }
}
