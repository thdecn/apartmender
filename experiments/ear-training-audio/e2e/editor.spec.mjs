import { test, expect } from '@playwright/test';
import { wav } from './samples.mjs';
let errors, privateRequests, sampleRequests;
const hit = (page, index) => page.locator(`.score-viewport [data-note-id="e${index}"]`);
const button = (page, name) => page.getByRole('button', { name, exact: true });
const report = async page => { await button(page, 'Show safe editor report').click(); return JSON.parse(await page.locator('#report-output').textContent()); };
async function open(page) {
  await page.goto('/ear-training-spike/editor/');
  await expect(page.locator('.score-viewport > svg')).toBeVisible();
  await expect(page.locator('#score')).toHaveAttribute('aria-busy', 'false');
}
test.beforeEach(async ({ page, context }) => {
  errors = []; privateRequests = []; sampleRequests = [];
  page.on('pageerror', e => errors.push(e.message));
  context.on('request', r => { if (r.method() !== 'GET' || /supabase|\/auth\/|\/login\/|\/rest\/v1/.test(r.url())) privateRequests.push(r.url()); });
  await page.route('https://raw.githubusercontent.com/smpldsnds/**', route => {
    sampleRequests.push(route.request().url());
    return route.fulfill({ contentType: 'audio/wav', body: wav(), headers: { 'Access-Control-Allow-Origin': '*' } });
  });
});
test.afterEach(async ({ page }) => {
  expect(errors).toEqual([]); expect(privateRequests).toEqual([]);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});
test('real engraved touch/keyboard selection, reference lock, all pitch controls and silent revisions', async ({ page }) => {
  await open(page); expect(sampleRequests).toEqual([]);
  await hit(page, 0).tap(); await expect(page.locator('#selection')).toHaveText(/locked reference/);
  await expect(button(page, 'F')).toBeDisabled(); await expect(button(page, 'Natural ♮')).toBeDisabled();
  await hit(page, 2).tap(); await expect(hit(page, 2)).toHaveAttribute('aria-pressed', 'true');
  for (const letter of 'CDEFGAB') {
    await button(page, letter).click(); await expect(button(page, letter)).toHaveAttribute('aria-pressed', 'true');
    await expect(hit(page, 2)).toHaveAttribute('aria-pressed', 'true');
  }
  await button(page, 'F').click(); await button(page, 'Natural ♮').click();
  await expect(page.locator('#selection')).toHaveText(/F4; natural/);
  await button(page, 'Follow key signature').click(); await expect(page.locator('#selection')).toHaveText(/F4; following key signature/);
  await button(page, 'Octave down').click(); await expect(page.locator('#selection')).toHaveText(/F3/);
  await expect(button(page, 'Octave down')).toBeDisabled();
  await button(page, 'Octave up').click(); await button(page, 'Octave up').click();
  await expect(page.locator('#selection')).toHaveText(/F5/); await expect(button(page, 'Octave up')).toBeDisabled();
  await button(page, 'Flat ♭').click(); await button(page, 'Sharp ♯').click();
  await hit(page, 3).focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#selection')).toHaveText(/^Note 4:/); await expect(hit(page, 3)).toBeFocused();
  expect(sampleRequests).toEqual([]); expect((await report(page)).observations.filter(s => s.phase === 'scheduled')).toEqual([]);
});
test('correction hides pitch controls, honors carry/key reset and gives positions without revealing fixes', async ({ page }) => {
  await open(page); await page.locator('#kind').selectOption('correction');
  await expect(page.locator('#pitch-controls')).toBeHidden(); await hit(page, 2).tap();
  await button(page, 'Natural ♮').click();
  await button(page, 'Check answer').click(); await expect(page.locator('#status')).toHaveText('scheduled');
  await expect(page.locator('#grade')).toHaveText('All notes correct.');
  let state = await report(page); expect(state.observations.at(-1)).toMatchObject({ cadence: false, count: 8 });
  const scheduled = state.observations.filter(s => s.phase === 'scheduled').length;
  await button(page, 'Follow key signature').click(); await expect(page.locator('#grade')).toBeEmpty();
  state = await report(page); expect(state.observations.filter(s => s.phase === 'scheduled')).toHaveLength(scheduled);
  await button(page, 'Check answer').click(); await expect(page.locator('#grade')).toHaveText('Check again: notes 3, 4.');
  await expect(page.locator('#positions .wrong')).toHaveCount(2);
  await button(page, 'Replay original + I–V–I').click();
  await expect.poll(async () => (await report(page)).observations.at(-1)).toMatchObject({ cadence: true, count: 17 });
});
test('Check-only audio, immutable submission and edits stay silent before and after the first check', async ({ page }) => {
  await open(page); await button(page, 'Replay original + I–V–I').click();
  await expect(page.locator('#status')).toHaveText('scheduled');
  const count = sampleRequests.length;
  await button(page, 'Check answer').click(); await expect(page.locator('#grade')).toContainText('Check again:');
  const submitted = (await report(page)).observations;
  await button(page, 'C').click(); await button(page, 'Octave up').click();
  expect((await report(page)).observations).toEqual(submitted);
  expect(sampleRequests.length).toBe(count);
  await page.locator('#tempo').fill('160'); await page.locator('#tempo').dispatchEvent('input');
  await expect(page.locator('#status')).toHaveText('stopped');
  await button(page, 'Replay original + I–V–I').click();
  await expect.poll(async () => (await report(page)).observations.at(-1)).toMatchObject({ bpm: 160, cadence: true, count: 17 });
  await button(page, 'New example').click(); await expect(page.locator('#status')).toHaveText('stopped');
  await expect(page.locator('#grade')).toBeEmpty();
});
test('newer SVG selection wins while a pitch edit waits for fonts, without stale toolbar or focus', async ({ page }) => {
  await open(page); await hit(page, 2).tap();
  await page.evaluate(() => {
    let release, waiting; const ready = new Promise(done => { release = done; });
    window.fontWait = new Promise(done => { waiting = done; }); window.releaseFonts = release;
    Object.defineProperty(document.fonts, 'ready', { configurable: true, get() { waiting(); return ready; } });
  });
  await button(page, 'F').click(); await page.evaluate(() => fontWait);
  await hit(page, 4).tap(); await expect(page.locator('#selection')).toHaveText(/^Note 5:/);
  await page.evaluate(() => releaseFonts()); await expect(page.locator('#score')).toHaveAttribute('aria-busy', 'false');
  await expect(hit(page, 4)).toHaveAttribute('aria-pressed', 'true'); await expect(hit(page, 4)).toBeFocused();
  await expect(page.locator('#positions [aria-pressed=true]')).toHaveAttribute('data-index', '4');
  await button(page, 'B').click(); await expect(page.locator('#selection')).toHaveText(/^Note 5: B4/);
});
test('cold selection before renderer readiness and rapid edits commit only the current answer/selection', async ({ page }) => {
  let release, entered; const gate = new Promise(r => { release = r; }), blocked = new Promise(r => { entered = r; });
  await page.route('**/vendor/verovio/verovio-module.mjs', async route => { entered(); await gate; await route.continue(); });
  await page.goto('/ear-training-spike/editor/', { waitUntil: 'domcontentloaded' }); await blocked;
  await button(page, 'Select note 6').click(); await button(page, 'F').click();
  await button(page, 'Natural ♮').click(); await button(page, 'Sharp ♯').click();
  release(); await expect(page.locator('.score-viewport > svg')).toBeVisible();
  await expect(page.locator('#score')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('#selection')).toHaveText(/^Note 6: F4; sharp/);
  await expect(hit(page, 5)).toHaveAttribute('aria-pressed', 'true');
  await page.reload(); await expect(page.locator('#selection')).toHaveText(/^Note 2: G4/);
});
test('portrait/landscape fit, large fallback/control targets and actual SVG taps survive reflow', async ({ page }) => {
  await open(page);
  for (const [width, height] of [[320, 740], [390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const sizes = await page.locator('button:visible').evaluateAll(nodes => nodes.map(n => [n.getBoundingClientRect().width, n.getBoundingClientRect().height]));
    expect(sizes.every(([w, h]) => w >= 44 && h >= 44)).toBe(true);
    await hit(page, 3).tap(); await expect(hit(page, 3)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#selection')).toHaveText(/^Note 4:/);
  }
});
