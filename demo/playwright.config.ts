import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  workers: 2,
  // The page loads in milliseconds, so there is no need to wait the default 5s.
  expect: { timeout: 2_000 },
  use: { baseURL: 'http://localhost:4173' },
  webServer: { command: 'node server.mjs', url: 'http://localhost:4173', reuseExistingServer: true },
});
