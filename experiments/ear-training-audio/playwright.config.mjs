import { defineConfig } from '@playwright/test';
const port = Number(process.env.EAR_SPIKE_PORT || 8780);
export default defineConfig({ testDir: './e2e', workers: 1, use: { baseURL: `http://127.0.0.1:${port}`, viewport: { width: 390, height: 844 }, hasTouch: true, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: { command: 'node tools/serve.mjs', url: `http://127.0.0.1:${port}/ear-training-spike/`, reuseExistingServer: false } });
