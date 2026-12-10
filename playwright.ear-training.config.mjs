import { defineConfig } from '@playwright/test';

// Local synthetic entry integration; physical-device and hosted gates stay manual.
export default defineConfig({
  testDir: './e2e', testMatch: '**/ear-training-entry.spec.js', workers: 1,
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } }],
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
});
