import { test, expect } from '@playwright/test';
let errors, privateRequests, sampleRequests;
function wav() {
  const length = 8000, data = Buffer.alloc(44 + length * 2);
  data.write('RIFF'); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(16000, 24); data.writeUInt32LE(32000, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(length * 2, 40);
  for (let i = 0; i < length; i++) data.writeInt16LE(Math.round(4000 * Math.sin(i * 2 * Math.PI * 440 / 16000)), 44 + i * 2);
  return data;
}
test.beforeEach(async ({ page, context }) => {
  errors = []; privateRequests = []; sampleRequests = [];
  page.on('pageerror', e => errors.push(e.message));
  context.on('request', r => { if (r.method() !== 'GET' || /supabase|\/auth\/|\/login\/|\/rest\/v1/.test(r.url())) privateRequests.push(r.url()); });
  await page.route('https://raw.githubusercontent.com/smpldsnds/**', route => { sampleRequests.push(route.request().url()); return route.fulfill({ contentType: 'audio/wav', body: wav(), headers: { 'Access-Control-Allow-Origin': '*' } }); });
  await page.goto('/ear-training-spike/');
  await expect(page.locator('#score > svg')).toBeVisible();
});
test.afterEach(async ({ page }) => {
  try { expect(errors).toEqual([]); expect(privateRequests).toEqual([]); expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]); }
  finally { await page.close(); }
});
async function report(page) { await page.getByRole('button', { name: 'Show safe playback report' }).click(); return JSON.parse(await page.locator('#report-output').textContent()); }
for (const kind of ['transcription', 'correction']) test(`${kind}: native audio loads only after tap, Check alone plays answer and every revision stays silent`, async ({ page }) => {
  expect(sampleRequests).toEqual([]);
  await page.locator('#kind').selectOption(kind);
  await page.getByRole('button', { name: 'Replay original + I–V–I' }).click();
  await expect(page.locator('#status')).toHaveText('scheduled');
  expect(sampleRequests.length).toBeGreaterThan(0);
  const loaded = sampleRequests.length;
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await page.locator('#slot').selectOption('3'); await page.locator('#pitch').fill('66'); await page.locator('#pitch').blur();
  await expect(page.locator('#status')).toHaveText('stopped');
  await page.getByRole('button', { name: 'Check answer' }).click();
  await expect(page.locator('#status')).toHaveText('scheduled');
  expect((await report(page)).observations.at(-1)).toMatchObject({ cadence: false, count: 8 });
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await page.locator('#pitch').fill('67'); await page.locator('#pitch').blur();
  await expect(page.locator('#grade')).toBeEmpty(); await expect(page.locator('#status')).toHaveText('stopped');
  await page.locator('#tempo').fill('160'); await page.locator('#tempo').dispatchEvent('input');
  await page.getByRole('button', { name: 'Replay original + I–V–I' }).click();
  await expect(page.locator('#status')).toHaveText('scheduled');
  expect((await report(page)).observations.at(-1)).toMatchObject({ cadence: true, count: 17, bpm: 160 });
  expect(sampleRequests.length).toBe(loaded);
});
test('rapid replay and Stop during sample loading fence stale audio', async ({ page }) => {
  let release, started; const gate = new Promise(r => { release = r; }), blocked = new Promise(r => { started = r; });
  await page.route('https://raw.githubusercontent.com/smpldsnds/**', async route => { started(); await gate; await route.fallback(); });
  await page.getByRole('button', { name: 'Replay original + I–V–I' }).click(); await blocked;
  await page.getByRole('button', { name: 'Replay original + I–V–I' }).click();
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  release(); await expect(page.locator('#loading')).toHaveText(/Samples checked (\d+)\/\1/);
  await expect(page.locator('#status')).toHaveText('stopped');
  expect((await report(page)).observations.filter(s => s.phase === 'scheduled')).toEqual([]);
  await page.getByRole('button', { name: 'Replay original + I–V–I' }).click();
  await expect(page.locator('#status')).toHaveText('scheduled');
  expect((await report(page)).observations.filter(s => s.phase === 'scheduled')).toHaveLength(1);
});
test('Check snapshots before asynchronous loading; new example and background stop transport', async ({ page }) => {
  let release, started; const gate = new Promise(r => { release = r; }), blocked = new Promise(r => { started = r; });
  await page.route('https://raw.githubusercontent.com/smpldsnds/**', async route => { started(); await gate; await route.fallback(); });
  await page.getByRole('button', { name: 'Check answer' }).click(); await blocked;
  await page.locator('#pitch').fill('72'); await page.locator('#pitch').blur();
  release(); await expect(page.locator('#status')).toHaveText('scheduled');
  expect((await report(page)).observations.at(-1)).toMatchObject({ count: 8, cadence: false });
  await page.getByRole('button', { name: 'New example' }).click(); await expect(page.locator('#status')).toHaveText('stopped');
  await page.getByRole('button', { name: 'Replay original + I–V–I' }).click(); await expect(page.locator('#status')).toHaveText('scheduled');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide'))); await expect(page.locator('#status')).toHaveText('stopped');
});
test('failed samples show error and first retry loads a fresh instrument', async ({ page }) => {
  let fail = true;
  await page.route('https://raw.githubusercontent.com/smpldsnds/**', route => fail ? route.fulfill({ status: 503, body: 'unavailable', headers: { 'Access-Control-Allow-Origin': '*' } }) : route.fallback());
  await page.getByRole('button', { name: 'Replay original + I–V–I' }).click();
  await expect(page.locator('#status')).not.toHaveText(/loading|scheduled|stopped/);
  fail = false; await page.getByRole('button', { name: 'Replay original + I–V–I' }).click();
  await expect(page.locator('#status')).toHaveText('scheduled');
});
