import { test, expect } from '@playwright/test';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { serveSite } from './site.js';

const directory = process.env.EAR_TRAINING_SITE || 'tools/pages/.build/site';
const metadata = JSON.parse(await readFile(`${directory}/pages-release.json`));
let site;
test.beforeEach(async ({ context }) => {
  site = await serveSite({ basePath: '/apartmender', directory, cacheControl: 'public, max-age=600' });
  await context.route(/https:\/\/fonts\./, route => route.abort());
});
test.afterEach(async ({ page }) => { await page.close(); await site.close(); });

test('complete publication serves existing public/Auth/Teacher routes under the original prefix', async ({ request, page }) => {
  for (const path of ['/', '/login/', '/login/practice/', '/login/teacher/', '/rec-demo/',
    '/ear-training/entry.js', '/notation/score-renderer.js', '/vendor/verovio/NOTICES.md']) {
    const response = await request.get(site.origin + '/apartmender' + path);
    expect(response.status(), path).toBe(200);
  }
  // The same check runs against archived rollbacks without the supplement.
  const entry = await readFile(directory + '/login/practice/index.html','utf8');
  if (entry.includes('catalog=3')) {
    const material = await request.get(site.origin + '/apartmender/new-material-v1.json');
    expect((await material.json()).map(piece => piece.id)).toEqual(['mozart-k545-1-new-material']);
  }
  if (/catalog=[23]/.test(entry)) {
    const supplement = await request.get(site.origin + '/apartmender/coordination-v1.json');
    expect((await supplement.json()).map(piece => piece.id)).toEqual(['mozart-k545-1-orange']);
    expect((await request.get(site.origin + '/apartmender/login/assigned-catalog.js')).ok()).toBe(true);
  }
  await page.goto(site.origin + '/apartmender/');
  await expect(page.getByRole('button', { name: 'Warm Up', exact: true })).toBeVisible();
  const pieces = JSON.parse(await readFile(`${directory}/pieces.json`));
  const collection = JSON.parse(await readFile(`${directory}/general-practice-collection.json`));
  const labels = collection.slugs.map(slug => pieces.find(piece => piece.id === slug).label);
  await expect(page.locator('#piece-list button:not([data-warm-up])')).toHaveText(labels);
  await page.getByRole('button', { name: 'Ear Training', exact: true }).click();
  if (metadata.kind === 'full') {
    await expect(page.getByRole('button', { name: 'Melodic transcription', exact: true })).toBeVisible();
  } else {
    await expect(page.getByRole('status')).toContainText('Ear Training is unavailable');
  }
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.locator('#home')).toBeVisible();
});

test('promoted demo serves the take controls and its matching MIDI laboratory', async ({ page }) => {
  test.skip(process.env.EXPECT_FULL_RECORDING_DEMO !== 'true', 'Only a full recording-demo promotion selects this build.');
  const pointer = JSON.parse(await readFile(`${directory}/rec-demo/release.json`));
  await page.goto(site.origin + '/apartmender/rec-demo/');
  await expect(page.locator('#take-downloads')).toBeAttached();
  const lab = page.getByRole('link', { name: 'Open MIDI laboratory' });
  await expect(lab).toHaveAttribute('href', './' + pointer.basePath + 'midi-lab.html');
  await lab.click();
  await expect(page.getByRole('heading', { name: 'MIDI laboratory' })).toBeVisible();
  await expect(page.getByLabel('MIDI performance')).toBeVisible();
});

test('retained immutable cohort, vendor and legacy URLs serve the exact staged bytes', async ({ request }) => {
  const base = `${site.origin}/apartmender/`;
  const pointer = await (await request.get(base + 'rec-demo/release.json')).json();
  const manifest = await (await request.get(base + 'rec-demo/' + pointer.manifest)).json();
  for (const asset of manifest.assets) {
    const url = new URL(asset.path, base + 'rec-demo/' + pointer.manifest).href;
    const response = await request.get(url);
    expect(response.status(), asset.path).toBe(200);
    const bytes = await response.body();
    expect(bytes.length).toBe(asset.bytes);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(asset.sha256);
  }
  const html = await (await request.get(base + 'rec-demo/')).text();
  expect(html).toContain(pointer.basePath);
  for (const path of ['rec-demo/legacy-index.html', 'rec-demo/runtime.mjs', 'vendor/verovio/COPYING.LESSER']) {
    expect((await request.get(base + path)).status()).toBe(200);
  }
});

test('cached legacy graph, current pointer and retained cohort each prepare independently', async ({ page }) => {
  test.setTimeout(60000);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const base = site.origin + '/apartmender/rec-demo/';
  const response = await page.goto(base + 'legacy-index.html');
  expect(response.headers()['cache-control']).toContain('max-age=600');
  await page.getByRole('button', { name: 'Prepare local engines' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'ready', { timeout: 15000 });
  expect(await page.evaluate(async () => Object.keys(await import('./runtime.mjs')))).not.toContain('createScoreToolkit');
  await page.getByRole('button', { name: 'Cancel check' }).click();
  let oldRequests = 0;
  await page.route('**/rec-demo/runtime.mjs', async route => {
    oldRequests++; await route.fulfill({ contentType: 'text/javascript', body: await readFile(`${directory}/rec-demo/runtime.mjs`) });
  });
  await page.goto(base);
  await page.getByRole('button', { name: 'Prepare local engines' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'ready', { timeout: 15000 });
  expect(oldRequests).toBe(0);
  await page.getByRole('button', { name: 'Cancel check' }).click();
  const pointer = JSON.parse(await readFile(`${directory}/rec-demo/release.json`));
  const previous = (await readdir(`${directory}/rec-demo/releases`)).find(id => id !== pointer.buildId);
  expect(previous).toBeTruthy(); await page.goto(base + `releases/${previous}/`);
  await page.getByRole('button', { name: 'Prepare local engines' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'ready', { timeout: 15000 });
  const manifests = await page.evaluate(() => performance.getEntriesByType('resource').filter(entry => entry.name.endsWith('/asset-manifest.json')).map(entry => entry.name));
  expect(manifests).toHaveLength(1); expect(manifests[0]).toContain(`/releases/${previous}/asset-manifest.json`);
  expect(errors).toEqual([]);
});
