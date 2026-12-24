import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: new URL('..', import.meta.url).pathname,
  test: {
    include: ['tests/**/*.test.mjs'],
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['scripts/*.mjs'],
      // These run as separate programs: `make test-e2e` uses serve, `make psi` uses lighthouse.
      exclude: ['scripts/lighthouse.mjs', 'scripts/serve.mjs'],
      reportsDirectory: '.cache/coverage',
      thresholds: { statements: 90, branches: 85, functions: 90, lines: 90 },
    },
  },
});
