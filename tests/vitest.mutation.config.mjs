import { defineConfig } from 'vitest/config';

// Mutation covers the pure module only. Image tests are too slow to repeat per mutant.
export default defineConfig({
  test: { include: ['tests/functional/markup.test.mjs', 'tests/regression/gallery-golden.test.mjs'] },
});
