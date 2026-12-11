import { defineConfig } from '@playwright/test';
import { readFileSync } from 'node:fs';

// A rollback to the pre-Ear-Training baseline deliberately restores its unavailable entry.
const site = process.env.PAGES_SITE || 'tools/pages/.build/site';
const marker = JSON.parse(readFileSync(`${site}/pages-release.json`));
process.env.EAR_TRAINING_SITE = site;
export default defineConfig({
  testDir: './e2e', workers: 1,
  testMatch: [
    '**/pages-publication.spec.js',
    ...(marker.kind === 'full' ? ['**/ear-training-entry.spec.js'] : []),
  ],
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } }],
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
});
