import { defineConfig } from '@playwright/test';

// This project's own tests. The demo and the routing suite have their own
// configs, because they are run by the script under test.
export default defineConfig({
  testDir: './tests',
  testIgnore: '**/routing-suite/**',
  timeout: 180_000,
  // The end-to-end tests start servers on fixed ports.
  workers: 1,
  reporter: 'list',
});
