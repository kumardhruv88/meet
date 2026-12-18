import { defineConfig } from 'vitest/config';

// Root config: runs every workspace project together (used for combined coverage).
export default defineConfig({
  test: {
    projects: ['packages/*', 'services/*', 'apps/*'],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**', 'services/*/src/**', 'apps/*/src/**'],
      exclude: [
        '**/*.test.ts',
        '**/*.spec.ts',
        '**/index.ts',
        '**/cli.ts',
        '**/main.ts',
        '**/src/test/**',
        '**/*.stories.tsx',
        '**/src/generated/**',
        '**/seed.ts',
        'packages/*/src/testing.ts',
        // Adapters to real services (Redis, SMTP, Postgres pool): smoke-tested against
        // the live services; their logic is covered through the in-memory versions.
        '**/redis-*.ts',
        '**/livekit-admin.ts',
        '**/mailer.ts',
        'packages/db/src/client.ts',
        // Boot-time preload that only switches on SDKs when their env vars are set.
        'services/api/src/observability/instrument.ts',
        'services/api/src/observability/tracing.ts',
        // CI-only fixture generator for the k6 load tests.
        'services/api/src/load-seed.ts',
        // Thin wrappers over <video> and the YouTube iframe: only a real browser plays
        // media, so the watch journeys cover them, not jsdom.
        'apps/web/src/lib/players.ts',
        // The extension's own code: Chrome APIs on live streaming sites (its sync logic
        // is unit-tested; the rest is checked by hand per release, docs/14).
        'apps/extension/src/**',
      ],
      reporter: ['text', 'html', 'lcov'],
      // Per area (docs/14 §1). Packages and services hold the original bar; web logic
      // (api client, session, stores, realtime) has the component-layer bar. Web UI
      // components (media, layout) are proven by the Playwright journeys instead.
      thresholds: {
        'packages/*/src/**': { lines: 90, functions: 90, branches: 85, statements: 90 },
        'services/*/src/**': { lines: 90, functions: 90, branches: 85, statements: 90 },
        'apps/web/src/{lib,realtime}/**': {
          lines: 75,
          functions: 75,
          branches: 75,
          statements: 75,
        },
      },
    },
  },
});
