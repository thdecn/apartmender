import { test, expect } from '@playwright/test';
import { serveSite } from './site.js';

let site, errors, requests;
test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });
test.beforeEach(async ({ page, context }) => {
  site = await serveSite(); errors = []; requests = [];
  page.on('pageerror', error => errors.push(error.message));
  context.on('request', request => {
    if (request.method() !== 'GET' || /supabase|\/login\/|\/auth\/|\/rpc\//.test(request.url())) requests.push(request.url());
  });
  await context.route(/https:\/\/fonts\./, route => route.abort());
  await page.clock.install({ time: new Date('2026-12-02T13:00:00Z') });
  await page.clock.pauseAt(new Date('2026-12-02T13:00:01Z'));
});
test.afterEach(async ({ page }) => {
  try { expect(errors).toEqual([]); expect(requests).toEqual([]); }
  finally { await page.close(); await site.close(); }
});
async function mount(page, branch = 'slow', origin = 'public', policy = 'granted') {
  await page.addInitScript(policy => {
    window.wakeTest = { requests: [], locks: [], pending: [] };
    if (policy === 'absent') {
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined });
      return;
    }
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async kind => {
      wakeTest.requests.push(kind);
      if (policy === 'denied') throw new DOMException('Battery policy', 'NotAllowedError');
      if (policy === 'deferred') await new Promise(resolve => wakeTest.pending.push(resolve));
      const lock = new EventTarget(); lock.released = false;
      lock.release = async () => { lock.released = true; lock.dispatchEvent(new Event('release')); };
      wakeTest.locks.push(lock); return lock;
    } } });
  }, policy);
  await page.route(site.origin + '/awake-test', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
    <meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css">
    <main><button id="launch">Launch activity</button></main><script type="module">
      import { createSlowPractice } from '/warm-up/slow-practice.js';
      import { createTechnicalExercises } from '/warm-up/technical-exercises.js';
      const root=document.querySelector('main');
      window.launch=()=>window.activity=${branch === 'slow' ? 'createSlowPractice' : 'createTechnicalExercises'}({
        root,origin:'${origin}',activityId:'${branch === 'slow' ? 'bach-bwv779-slow-1-11' : 'mozart-k545-trills-13-17'}',
        onHome(){root.textContent='${origin} home';}});
      document.querySelector('#launch').onclick=launch;
    </script>` }));
  await page.goto(site.origin + '/awake-test');
  expect(await page.evaluate(() => wakeTest.requests)).toEqual([]);
  await page.getByRole('button', { name: 'Launch activity' }).click();
  await expect(page.getByRole('timer')).toHaveText('5:00');
  if (branch === 'technical') await expect(page.locator('figure')).toHaveAttribute('data-measure', '13');
}
const active = page => page.evaluate(() => wakeTest.locks.filter(lock => !lock.released).length);
const count = page => page.evaluate(() => wakeTest.requests.length);
async function visibility(page, state) {
  await page.evaluate(state => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}
for (const origin of ['public', 'student']) for (const branch of ['slow', 'technical']) {
  test(`${origin} ${branch} holds a screen lock during activity and releases on completion`, async ({ page }) => {
    await mount(page, branch, origin);
    expect(await page.evaluate(() => wakeTest.requests)).toEqual(['screen']);
    await expect.poll(() => active(page)).toBe(1);
    await page.clock.runFor(299999);
    expect(await active(page)).toBe(1); expect(await count(page)).toBe(1);
    await page.clock.runFor(1);
    await expect(page.getByRole('heading', { name: 'Warm up complete', exact: true })).toBeVisible();
    await expect.poll(() => active(page)).toBe(0);
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(page.locator('main')).toHaveText(origin + ' home');
    expect(await count(page)).toBe(1);
  });
}

test('background, portrait and pagehide release; only eligible visibility resumes acquisition', async ({ page }) => {
  await mount(page, 'technical');
  await expect.poll(() => active(page)).toBe(1);
  await visibility(page, 'hidden'); await expect.poll(() => active(page)).toBe(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.rotate-hint')).toBeVisible();
  await visibility(page, 'visible');
  await page.clock.runFor(30000);
  expect(await count(page)).toBe(1); expect(await active(page)).toBe(0);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect.poll(() => active(page)).toBe(1); expect(await count(page)).toBe(2);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect.poll(() => active(page)).toBe(0);
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await expect.poll(() => active(page)).toBe(1); expect(await count(page)).toBe(3);
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect.poll(() => active(page)).toBe(0);
});

for (const branch of ['slow', 'technical']) {
  for (const policy of ['absent', 'denied']) test(`${branch} remains usable when screen wake lock is ${policy}`, async ({ page }) => {
    await mount(page, branch, 'public', policy);
    await page.clock.runFor(65000);
    await expect(page.getByRole('timer')).toHaveText('3:55');
    expect(await count(page)).toBe(policy === 'absent' ? 0 : 1);
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(page.locator('main')).toHaveText('public home');
  });
  test(`${branch} releases a late acquisition after Home and keeps a new activity's lock`, async ({ page }) => {
    await mount(page, branch, 'student', 'deferred');
    expect(await count(page)).toBe(1);
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    await page.evaluate(() => launch());
    expect(await count(page)).toBe(2);
    await page.evaluate(() => wakeTest.pending[1]());
    await expect.poll(() => active(page)).toBe(1);
    await page.evaluate(() => wakeTest.pending[0]());
    await expect.poll(() => page.evaluate(() => wakeTest.locks.length)).toBe(2);
    await expect.poll(() => active(page)).toBe(1);
    await page.evaluate(() => activity.dispose());
    await expect.poll(() => active(page)).toBe(0);
  });
}

test('hidden pending request cannot revive an old lock when activity becomes visible again', async ({ page }) => {
  await mount(page, 'slow', 'public', 'deferred');
  await visibility(page, 'hidden'); await visibility(page, 'visible');
  expect(await count(page)).toBe(1);
  await page.evaluate(() => wakeTest.pending[0]());
  await expect.poll(() => count(page)).toBe(2);
  expect(await active(page)).toBe(0);
  await page.evaluate(() => wakeTest.pending[1]());
  await expect.poll(() => active(page)).toBe(1);
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect.poll(() => active(page)).toBe(0);
});
