import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { wav } from './samples.mjs';
const pack = JSON.parse(await readFile(new URL('../melody/review-pack.json', import.meta.url)));
let errors, privateRequests;
const button = (page, name) => page.getByRole('button', { name, exact: true });
const report = async page => { await button(page, 'Show safe editor report').click(); return JSON.parse(await page.locator('#report-output').textContent()); };
async function open(page) {
  await page.goto('/ear-training-spike/editor/?review=melodies');
  await expect(page.locator('.score-viewport > svg')).toBeVisible();
}
async function choose(page, c) {
  await page.locator('#review-sample').selectOption(c.id);
  await expect(page.locator('#review-context')).toContainText(c.id);
  await expect(page.locator('#score')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('.score-viewport [data-note-id]')).toHaveCount(8);
}
test.beforeEach(async ({ page, context }) => {
  errors = []; privateRequests = [];
  page.on('pageerror', e => errors.push(e.message));
  context.on('request', r => { if (r.method() !== 'GET' || /supabase|\/auth\/|\/login\/|\/rest\/v1/.test(r.url())) privateRequests.push(r.url()); });
  await page.route('https://raw.githubusercontent.com/smpldsnds/**', route => route.fulfill({ contentType: 'audio/wav', body: wav(), headers: { 'Access-Control-Allow-Origin': '*' } }));
});
test.afterEach(async ({ page }) => {
  expect(errors).toEqual([]); expect(privateRequests).toEqual([]);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});
test('all60 retained initial specimens and canonical author scores actually engrave with stable eight-note identities', async ({ page }) => {
  await open(page);
  await expect(page.locator('main > p').first()).toContainText('Generated single-measure');
  await expect(page.locator('#review-sample option')).toHaveCount(60);
  for (const c of pack.examples) {
    await choose(page, c); await expect(page.locator('#kind')).toHaveValue(c.kind);
    if (c.kind === 'correction') await expect(page.locator('#pitch-controls')).toBeHidden();
    else await expect(page.locator('#pitch-controls')).toBeVisible();
  }
  const results = await page.evaluate(async cases => {
    const { createGeneratedMeasureRenderer } = await import('/notation/score-renderer.js');
    const { musicXML, resolve } = await import('/ear-training-spike/editor/model.mjs');
    const host = document.createElement('div'); host.style.width = '600px'; document.body.append(host);
    const renderer = createGeneratedMeasureRenderer(host), results = [];
    try { for (const c of cases) {
      const x = { fifths: c.fifths, mode: c.mode, clef: c.clef, answer: c.canonicalNotes };
      const r = await renderer.render({ xml: musicXML(x), notes: resolve(x.answer, x.fifths), context: c.id, selectedNoteId: 'e0' });
      results.push({ id: c.id, outcome: r.outcome, heads: host.querySelectorAll('.score-viewport [data-note-id]').length });
    } } finally { renderer.destroy(); host.remove(); }
    return results;
  }, pack.examples);
  expect(results).toHaveLength(60); expect(results.every(r => r.outcome === 'rendered' && r.heads === 8)).toBe(true);
});
test('raised-minor bass correction repairs through real accidental controls; silent edits and key-specific cadence remain distinct', async ({ page }) => {
  await open(page);
  const c = pack.examples.find(x => x.mode === 'minor' && x.clef === 'bass' && x.kind === 'correction' && x.minorForm === 'raised');
  await choose(page, c); await expect(page.locator('#pitch-controls')).toBeHidden();
  await button(page, 'Replay original + I–V–I').click(); await expect(page.locator('#status')).toHaveText('scheduled');
  expect((await report(page)).observations.at(-1)).toMatchObject({ cadence: true, count: 17 });
  const before = (await report(page)).observations;
  for (const fix of c.changes) {
    await button(page, `Select note ${fix.index + 1}`).click();
    await button(page, ['Flat ♭', 'Natural ♮', 'Sharp ♯'][fix.alter + 1]).click();
  }
  expect((await report(page)).observations).toEqual(before);
  await button(page, 'Check answer').click(); await expect(page.locator('#grade')).toHaveText('All notes correct.');
  expect((await report(page)).observations.at(-1)).toMatchObject({ cadence: false, count: 8 });
  await button(page, 'Follow key signature').click(); await expect(page.locator('#grade')).toBeEmpty();
  const state = await report(page); expect(state.review).toMatchObject({ id: c.id, seed: c.seed, keyId: c.keyId });
  expect(JSON.stringify(state)).not.toMatch(/canonicalNotes|initialNotes|mismatches/);
});
test('new sample invalidates pending sample loading; replay/reset do not regenerate or store the reviewed context', async ({ page }) => {
  await open(page);
  let release, entered; const gate = new Promise(r => { release = r; }), blocked = new Promise(r => { entered = r; });
  await page.route('https://raw.githubusercontent.com/smpldsnds/**', async route => { entered(); await gate; await route.fallback(); });
  await button(page, 'Replay original + I–V–I').click(); await blocked;
  await button(page, 'Next review sample').click(); const c = pack.examples[1];
  release(); await expect(page.locator('#loading')).toHaveText(/Samples checked (\d+)\/\1/);
  await expect(page.locator('#status')).toHaveText('stopped');
  expect((await report(page)).observations.filter(s => s.phase === 'scheduled')).toEqual([]);
  await button(page, 'Replay original + I–V–I').click(); await expect(page.locator('#status')).toHaveText('scheduled');
  await button(page, 'Reset selected sample').click(); await expect(page.locator('#status')).toHaveText('stopped');
  expect((await report(page)).review).toMatchObject({ id: c.id, seed: c.seed });
});
test('minor bass and major treble remain editable and fit narrow/landscape viewports without a learner key chooser', async ({ page }) => {
  await open(page);
  for (const c of [pack.examples[0], pack.examples.find(x => x.clef === 'bass' && x.kind === 'transcription' && x.mode === 'minor')]) {
    await choose(page, c);
    for (const [width, height] of [[320, 740], [390, 844], [844, 390]]) {
      await page.setViewportSize({ width, height });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.locator('.score-viewport [data-note-id="e2"]').tap();
      await expect(page.locator('#selection')).toHaveText(/^Note 3:/);
    }
    await button(page, 'F').click(); await button(page, 'Natural ♮').click(); await button(page, 'Follow key signature').click();
    await expect(page.locator('#score')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('.score-viewport [data-note-id="e2"]')).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(page.locator('#kind')).toBeDisabled();
});
