export default {
  testRunner: 'vitest',
  vitest: { configFile: 'tests/vitest.mutation.config.mjs' },
  mutate: ['scripts/markup.mjs'],
  incremental: true,
  incrementalFile: '.cache/stryker.json',
  tempDirName: '.cache/stryker-tmp',
  reporters: ['clear-text'],
  ignorePatterns: ['_site', '_posts', 'assets', '.cache'],
  thresholds: { high: 90, low: 80, break: 75 },
};
