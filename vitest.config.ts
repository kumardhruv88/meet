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
        'packages/db/src/testing.ts',
      ],
      reporter: ['text', 'html', 'lcov'],
      thresholds: { lines: 90, functions: 90, branches: 85, statements: 90 },
    },
  },
});
