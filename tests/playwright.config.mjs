import { defineConfig } from '@playwright/test';

const port = Number(process.env.E2E_PORT);
if (!port) throw new Error('Set E2E_PORT. Use make test-e2e.');

export default defineConfig({
  testDir: 'e2e',
  outputDir: '../.cache/playwright',
  reporter: 'line',
  use: { baseURL: `http://127.0.0.1:${port}`, browserName: 'chromium' },
  webServer: { command: `node ../scripts/serve.mjs ${port}`, port, reuseExistingServer: false },
});
