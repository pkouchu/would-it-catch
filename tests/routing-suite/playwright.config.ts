import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  fullyParallel: true,
  // On purpose: the script has to override this.
  retries: 2,
  use: { baseURL: 'http://localhost:4174' },
  webServer: { command: 'node server.mjs', url: 'http://localhost:4174', reuseExistingServer: true },
});
