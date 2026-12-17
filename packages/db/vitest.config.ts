import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // PGlite boots a WASM Postgres per file; real Postgres in CI can be slower.
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
