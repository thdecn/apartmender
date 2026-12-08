import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { serveSite } from './site.js';
import { wav } from '../experiments/ear-training-audio/e2e/samples.mjs';

let site;
test.beforeEach(async ({ page }) => {
  site = await serveSite();
  const bundle = await readFile('tools/ear-training/.build/site/ear-training/player.js');
  await page.route(`${site.origin}/player.js`, route => route.fulfill({ contentType: 'text/javascript', body: bundle }));
  await page.route(`${site.origin}/player-test`, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
    <button id="original">Original</button><button id="answer">Check snapshot</button><button id="stop">Stop</button>
    <output id="state"></output><script type="module">
    import {createPianoTransport} from './player.js';
    window.states=[]; window.events=Array.from({length:8},(_,i)=>({midi:60+i,beat:i/2,beats:.5}));
    window.player=createPianoTransport({onState:state=>{states.push(state);document.querySelector('#state').textContent=state.phase}});
    document.querySelector('#original').onclick=()=>player.play(events,{cadence:{key:{fifths:0,mode:'minor'},clef:'treble'}});
    document.querySelector('#answer').onclick=()=>player.play(events);
    document.querySelector('#stop').onclick=()=>player.stop();
    </script>` }));
  await page.route('https://raw.githubusercontent.com/smpldsnds/**', route => route.fulfill({
    contentType: 'audio/wav', body: wav(), headers: { 'Access-Control-Allow-Origin': '*' } }));
});
test.afterEach(async ({ page }) => { await page.close(); await site.close(); });

test('real adapter is gesture-lazy, reuses loaded samples and distinguishes cadence from submitted playback', async ({ page }) => {
  const errors = [], privateCalls = [], samples = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => {
    if (/supabase|\/auth\/|\/rest\/v1/.test(r.url()) || r.method() !== 'GET') privateCalls.push(r.url());
    if (r.url().includes('raw.githubusercontent.com')) samples.push(r.url());
  });
  await page.goto(`${site.origin}/player-test`); await page.waitForFunction(() => window.player);
  expect(samples).toEqual([]);
  await page.locator('#original').click(); await expect(page.locator('#state')).toHaveText('scheduled');
  expect(await page.evaluate(() => states.at(-1).count)).toBe(17);
  expect(samples.length).toBeGreaterThan(0);
  expect(samples.every(url => url.includes('/009793ebf849aee57f9a213aeaf8f2d1e2178f4f/'))).toBe(true);
  const loaded = samples.length;
  await page.locator('#answer').click(); await expect(page.locator('#state')).toHaveText('scheduled');
  expect(await page.evaluate(() => states.at(-1).count)).toBe(8); expect(samples.length).toBe(loaded);
  await page.locator('#stop').click(); await expect(page.locator('#state')).toHaveText('stopped');
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  expect(errors).toEqual([]); expect(privateCalls).toEqual([]);
});

test('Stop during real sample loading prevents late schedules; next gesture reuses readiness', async ({ page }) => {
  let release, started;
  const gate = new Promise(r => { release = r; }), loading = new Promise(r => { started = r; });
  await page.route('https://raw.githubusercontent.com/smpldsnds/**', async route => { started(); await gate; await route.fallback(); });
  await page.goto(`${site.origin}/player-test`);
  await page.locator('#original').click(); await loading;
  await page.locator('#stop').click(); release();
  await expect(page.locator('#state')).toHaveText('stopped');
  await page.locator('#answer').click(); await expect(page.locator('#state')).toHaveText('scheduled');
  expect(await page.evaluate(() => states.filter(s => s.phase === 'scheduled').map(s => s.count))).toEqual([8]);
});

test('failed real sample requests report an error and first explicit retry succeeds', async ({ page }) => {
  let fail = true;
  await page.route('https://raw.githubusercontent.com/smpldsnds/**', route => fail
    ? route.fulfill({ status: 503, body: 'unavailable', headers: { 'Access-Control-Allow-Origin': '*' } })
    : route.fallback());
  await page.goto(`${site.origin}/player-test`);
  await page.locator('#original').click(); await expect(page.locator('#state')).toHaveText('error');
  fail = false;
  await page.locator('#original').click(); await expect(page.locator('#state')).toHaveText('scheduled');
});

test('background/navigation stop audio, and disposal removes listeners and prevents future play', async ({ page }) => {
  await page.goto(`${site.origin}/player-test`);
  await page.locator('#original').click(); await expect(page.locator('#state')).toHaveText('scheduled');
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect(page.locator('#state')).toHaveText('stopped');
  await page.evaluate(() => Object.defineProperty(document, 'hidden', { value: false, configurable: true }));
  await page.locator('#answer').click(); await expect(page.locator('#state')).toHaveText('scheduled');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide'))); await expect(page.locator('#state')).toHaveText('stopped');
  await page.evaluate(() => { player.dispose(); window.dispatchEvent(new Event('pagehide')); });
  await expect(page.locator('#state')).toHaveText('disposed');
  expect(await page.evaluate(() => player.play(events))).toBe(false);
});
