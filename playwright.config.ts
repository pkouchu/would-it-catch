import { defineConfig } from '@playwright/test';

// This project's own tests. The demo and the routing suite have their own
// configs, because they are run by the script under test.
export default defineConfig({
  testDir: './tests',
  testIgnore: '**/routing-suite/**',
  timeout: 300_000,
  fullyParallel: true,
  // Each end-to-end test starts several Playwright runs of its own.
  workers: 3,
  reporter: 'list',
  // Started once here and reused by every script run the tests start.
  webServer: [
    { command: 'node tests/routing-suite/server.mjs', url: 'http://localhost:4174', reuseExistingServer: true },
    { command: 'node demo/server.mjs', url: 'http://localhost:4173', reuseExistingServer: true },
  ],
});
