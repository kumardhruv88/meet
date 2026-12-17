import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // Each e2e file boots an in-memory Postgres (PGlite); allow for a loaded machine.
    hookTimeout: 60_000,
    testTimeout: 20_000,
  },
});
