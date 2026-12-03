import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Each test file runs in its own worker, so each gets its own in-memory
    // database (test/create-test-app.ts also forces this).
    env: { DB_PATH: ':memory:' },
  },
});
