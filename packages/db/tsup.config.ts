import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/testing.ts', 'src/seed.ts'],
  format: ['esm'],
  dts: { entry: ['src/index.ts', 'src/testing.ts'] },
  sourcemap: true,
  clean: true,
  target: 'es2023',
  // Test-only dependencies stay external so their WASM files load from node_modules.
  external: ['@electric-sql/pglite', 'pglite-prisma-adapter'],
});
