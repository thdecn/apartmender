import { test, expect } from "@playwright/test";
import { serveSite } from "./site.js";
import { warmUpStorage } from "./warm-up-storage.js";
import { WARM_UP_ACTIVITIES, TECHNICAL_CATEGORIES } from "../docs/warm-up/library.js";
const actor = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
let site, errors, calls, settingValue, settingStatus, holdSetting, releaseSetting, denyOnlyMain, unexpectedWrites;
test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });
test.beforeEach(async ({ page, context }) => {
  site = await serveSite({ basePath: "/apartmender" });
  errors = []; calls = []; unexpectedWrites = []; settingValue = { enabled: true }; settingStatus = 200; holdSetting = false; releaseSetting = null; denyOnlyMain = false;
  const observe = tab => tab.on("pageerror", error => errors.push(error.message));
  observe(page); context.on("page", observe);
  context.on("request", request => {
    if (request.method() !== "GET" && !(request.method() === "POST"
      && new URL(request.url()).pathname  .match(/^\/apartmender\/login\/practice\/fixture-rpc\/student_(warm_up|ear_training)_v1$/))) {
      unexpectedWrites.push({ method: request.method(), url: request.url() });
    }
  });
  await context.route(/https:\/\/fonts\./, route => route.abort());
  await context.route('**/login/supabase.js?*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import {createBrowserData} from './browser-data.js';
    let actor='${actor}'; const callbacks=new Set(); window.uploads=[];
    window.getUserUnavailable=false;
    const client={auth:{getUser:async()=>window.getUserUnavailable?{error:{status:503}}:({data:{user:actor&&!window.getUserUnauthenticated?{id:actor}:null}}),
      onAuthStateChange(cb){callbacks.add(cb);queueMicrotask(()=>cb('INITIAL_SESSION',actor?{user:{id:actor}}:null));
        return {data:{subscription:{unsubscribe(){callbacks.delete(cb)}}}}}},
      rpc:async(name,args)=>{const r=await fetch('./fixture-rpc/'+name,{method:'POST',body:JSON.stringify(args)});
        const body=await r.json();if(window.loseAuthAfterSetting)window.getUserUnavailable=true;
        return {data:r.ok?body:null,error:r.ok?null:body,status:r.status}}};
    const data=createBrowserData({config:{projectUrl:location.origin,publishableKey:'fixture-public'},createClient:()=>client,
      storage:sessionStorage,completionStorage:localStorage,location,history});
    window.changeActor=id=>{actor=id;for(const cb of callbacks)cb(id?'SIGNED_IN':'SIGNED_OUT',id?{user:{id}}:null)};
    const pieces=new URL(location.href).searchParams.get('pieces');
    export const browserData={...data,acceptInvitation:async()=>({outcome:'no_invitation'}),
      readStudent:async()=>({outcome:'student_loaded',student:{name:'Student fixture',teacher_note_1:'Keep steady'}}),
      readAssignments:async()=>({outcome:'assignments_loaded',assignments:pieces==='empty'?[]:[
        {assignmentId:'33333333-3333-4333-8333-333333333333',slug:'czerny-op-821-no-2',position:1},
        {assignmentId:'44444444-4444-4444-8444-444444444444',slug:pieces==='partial'?'unknown-piece':'bach-bwv-772-invention-no-1',position:2}]}),
      readPracticeGeneration:async()=>{if(window.holdStart)await new Promise(done=>{window.releaseStart=done});
        return {outcome:'generation_loaded',credentialGeneration:1}},
      ingestPractice:async event=>{uploads.push(event);return {outcome:'accepted',eventId:event.eventId}},
      signOut:async()=>{changeActor(null);return {outcome:'signed_out'}}};
  ` }));
  await context.route('**/fixture-rpc/*', async route => {
    if (route.request().url().endsWith('/student_ear_training_v1')) return route.fulfill({ json: { enabled: false } });
    calls.push({ name: route.request().url().split('/').at(-1), args: route.request().postDataJSON() });
    expect(calls.at(-1)).toEqual({ name: 'student_warm_up_v1', args: {} });
    // Capture the original response, including when a later request supersedes it.
    const peer = denyOnlyMain && route.request().frame().page() !== page;
    const value = peer ? { enabled: true } : structuredClone(settingValue), status = peer ? 200 : settingStatus;
    if (holdSetting) await new Promise(done => { releaseSetting = done; });
    await route.fulfill({ status, json: value });
  });
  const start = new Date("2026-12-02T08:00:00Z");
  await page.clock.install({ time: start }); await page.clock.pauseAt(new Date(start.getTime() + 1000));
});
test.afterEach(async ({ context }) => {
  try { expect(errors).toEqual([]); expect(unexpectedWrites).toEqual([]); }
  finally { releaseSetting?.(); await Promise.all(context.pages().map(tab => tab.close())); await site.close(); }
});
function url(tail = "") { return site.origin + "/apartmender/login/practice/" + tail; }
async function loaded(page, tail = "") {
  await page.goto(url(tail)); await expect(page.locator('#name-display')).toHaveText('Student fixture');
  await expect(page.locator('#pieces-section')).toHaveJSProperty('hidden', false);
}
async function tile(page) { await expect(page.getByRole('button', { name: 'Warm Up', exact: true })).toBeVisible(); }
async function studentHome(page, tail = "") {
  await expect(page.locator('#home')).toBeVisible(); await expect(page.locator('#practice')).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Student Home', exact: true })).toBeVisible();
  expect(page.url()).toBe(url(tail));
  await expect(page.locator('#comments-list')).toHaveText('Keep steady');
}
async function partition(page) {
  return page.evaluate((id) => new Promise((resolve, reject) => {
    const open = indexedDB.open('apartmender-practice-v1');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, request = db.transaction('students').objectStore('students').get(id);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => { resolve(request.result ?? null); db.close(); };
    };
  }), actor);
}
async function readyCard(page, measure) {
  await expect(page.locator('#warm-up figure')).toHaveAttribute('data-measure', String(measure));
  await expect.poll(() => page.locator('#warm-up figure img').evaluate(image => image.complete && image.naturalWidth > 100)).toBe(true);
}

for (const activity of WARM_UP_ACTIVITIES) test(`Student shares ${activity.id}, fresh reload and origin Home without Practice`, async ({ page }) => {
  await loaded(page); await tile(page);
  const before = await partition(page);
  const storageBefore = await warmUpStorage(page);
  await expect(page.locator('#piece-list button')).toHaveText(['Warm Up', 'Czerny Op. 821, 2', 'Bach Inv. No. 1']);
  await page.getByRole('button', { name: 'Warm Up', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Warm Up', exact: true })).toBeFocused();
  await page.clock.runFor(600000);
  if (activity.branch === 'slow') {
    await page.getByRole('button', { name: 'Slow Practice', exact: true }).click();
    await page.getByRole('button', { name: activity.sectionLabel, exact: true }).click();
    await expect(page.locator('.warm-up-instruction')).toContainText(activity.sectionLabel.toLowerCase());
    await expect(page.locator('#warm-up img')).toHaveCount(0);
  } else {
    await page.getByRole('button', { name: 'Technical Exercises', exact: true }).click();
    const category = TECHNICAL_CATEGORIES.find(item => item.id === activity.category);
    await page.getByRole('button', { name: category.label, exact: true }).click();
    if (category.activities.length === 2) await page.getByRole('button', { name: activity.sectionLabel, exact: true }).click();
    await readyCard(page, activity.firstMeasure);
    for (const measure of activity.measures.slice(1)) {
      await page.getByRole('button', { name: 'Next measure' }).click(); await readyCard(page, measure);
    }
    await expect(page.getByRole('button', { name: 'Next measure' })).toBeDisabled();
  }
  expect(page.url()).toBe(url(`#warm-up/student/${activity.id}`));
  await expect(page.getByRole('timer')).toHaveText('5:00');
  await page.clock.runFor(65000); await expect(page.getByRole('timer')).toHaveText('3:55');
  expect(await partition(page)).toEqual(before);
  expect(await page.evaluate(() => uploads)).toEqual([]);
  expect(await warmUpStorage(page)).toEqual(storageBefore);
  await page.reload(); await expect(page.getByRole('timer')).toHaveText('5:00');
  if (activity.branch === 'technical') await readyCard(page, activity.firstMeasure);
  await page.clock.runFor(300000);
  await expect(page.getByRole('heading', { name: 'Warm up complete', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Home', exact: true }).click(); await studentHome(page);
  expect(await partition(page)).toEqual(before);
  expect(await page.evaluate(() => uploads)).toEqual([]);
  expect(await warmUpStorage(page)).toEqual(storageBefore);
});

for (const value of [{ enabled: false }, null, {}, { enabled: 'true' }, { enabled: true, extra: true }, []]) {
  test(`false/missing/invalid flag never exposes a Student tile: ${JSON.stringify(value)}`, async ({ page }) => {
    settingValue = value; await loaded(page, '#warm-up/student/bach-bwv779-slow-1-11');
    await expect(page.getByRole('button', { name: 'Warm Up', exact: true })).toHaveCount(0);
    await studentHome(page); await expect(page.getByRole('timer')).toHaveCount(0);
    expect(await page.evaluate(() => uploads)).toEqual([]);
    if (value?.enabled !== false) await expect(page.getByRole('status').filter({ hasText: 'Warm Up is unavailable' })).toContainText('Warm Up is unavailable');
  });
}
for (const pieces of ['empty', 'partial']) test(`enabled tile preserves ${pieces} Assignment projection`, async ({ page }) => {
  await loaded(page, `?pieces=${pieces}`); await tile(page);
  await expect(page.locator('#piece-list button')).toHaveText(pieces === 'empty' ? ['Warm Up'] : ['Warm Up', 'Czerny Op. 821, 2']);
  await expect(page.locator('#piece-status')).toContainText(pieces === 'empty' ? 'No Pieces assigned' : 'Some assigned Pieces are unavailable');
});
test('backend denial hides the tile and follows existing Student access-loss policy', async ({ page }) => {
  settingValue = { code: '42501' }; settingStatus = 403;
  await page.goto(url()); await expect(page.locator('#sync-status')).toContainText('Sign in again');
  await expect(page.locator('#pieces-section')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Warm Up', exact: true })).toHaveCount(0);
  await expect(page.locator('#sync-status')).toContainText('Sign in again');
});
test('unavailable setting keeps assigned Practice usable and online retry can verify true', async ({ page }) => {
  settingStatus = 503; settingValue = { code: 'XX000' }; await loaded(page);
  await expect(page.getByRole('button', { name: 'Warm Up', exact: true })).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Warm Up is unavailable' })).toContainText('Warm Up is unavailable');
  await page.getByRole('button', { name: 'Czerny Op. 821, 2', exact: true }).click();
  await expect(page.locator('#practice')).toBeVisible(); await page.clock.runFor(2000);
  await page.getByRole('button', { name: 'Back home', exact: true }).click();
  await expect.poll(() => page.evaluate(() => uploads.length)).toBe(1);
  settingStatus = 200; settingValue = { enabled: true };
  await page.evaluate(() => window.dispatchEvent(new Event('online'))); await tile(page);
});
for (const action of ['logout', 'account switch']) test(`pending true cannot revive after ${action}`, async ({ page }) => {
  holdSetting = true; await loaded(page);
  await expect.poll(() => Boolean(releaseSetting)).toBe(true);
  await page.evaluate(id => changeActor(id), action === 'logout' ? null : other);
  releaseSetting();
  await expect(page.getByRole('button', { name: 'Warm Up', exact: true })).toHaveCount(0);
  await expect(page.locator('#sync-status')).toContainText('Account has changed');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.clock.runFor(600000); await expect(page.getByRole('timer')).toHaveCount(0);
});
test('logout during an activity disposes callbacks before the existing login navigation', async ({ page }) => {
  await loaded(page, '#warm-up/student/bach-bwv779-slow-1-11');
  await expect(page.getByRole('timer')).toHaveText('5:00');
  // Logout stays on Home, so expose the real link only to invoke its existing handler.
  await page.locator('#logout').evaluate(link => link.click());
  await expect(page).toHaveURL(/\/apartmender\/login\/$/);
});
test('account switch clears an active activity and retained Home cannot revive it', async ({ page }) => {
  await loaded(page, '#warm-up/student/bach-bwv779-slow-1-11');
  await expect(page.getByRole('timer')).toHaveText('5:00');
  await page.evaluate(() => { window.oldHome = document.querySelector('#warm-up button'); changeActor('22222222-2222-4222-8222-222222222222'); });
  await expect(page.locator('#warm-up')).toHaveCount(0); await studentHome(page);
  await page.evaluate(() => oldHome.click()); await page.clock.runFor(600000);
  await expect(page.getByRole('timer')).toHaveCount(0);
});
test('visibility refresh preserves a live countdown while revalidating the flag', async ({ page }) => {
  await loaded(page, '#warm-up/student/bach-bwv779-slow-1-11');
  await expect(page.getByRole('timer')).toHaveText('5:00');
  await page.clock.runFor(2000);
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.clock.runFor(30000);
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect(page.locator('#piece-list [data-warm-up]')).toHaveCount(1); await page.clock.runFor(1000);
  await expect(page.getByRole('timer')).toHaveText('4:57');
  await page.getByRole('button', { name: 'Home', exact: true }).click(); await studentHome(page);
});
test('new unavailable/unverified setting removes an old positive tile and direct route cannot bypass it', async ({ page }) => {
  await loaded(page); await tile(page);
  await page.evaluate(() => { window.getUserUnavailable = true; window.dispatchEvent(new Event('online')); });
  await expect(page.getByRole('button', { name: 'Warm Up', exact: true })).toHaveCount(0);
  await page.evaluate(() => { location.hash = 'warm-up/student/bach-bwv779-slow-1-11'; });
  await studentHome(page); await expect(page.getByRole('timer')).toHaveCount(0);
});
test('pending Warm Up verification cannot overlap a newly opening recorded Practice', async ({ page }) => {
  await loaded(page); await tile(page);
  holdSetting = true;
  await page.getByRole('button', { name: 'Warm Up', exact: true }).click();
  await expect.poll(() => Boolean(releaseSetting)).toBe(true);
  await page.evaluate(() => { window.holdStart = true; });
  await page.getByRole('button', { name: 'Czerny Op. 821, 2', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof window.releaseStart)).toBe('function');
  releaseSetting();
  await expect(page).toHaveURL(url());
  await expect(page.getByRole('timer')).toHaveCount(0);
  await page.evaluate(() => { window.holdStart = false; window.releaseStart(); });
  await expect(page.locator('#practice')).toBeVisible(); await expect(page.locator('#home')).toBeHidden();
  await expect(page.locator('#warm-up')).toBeHidden();
  await page.clock.runFor(2000); await expect(page.locator('#practice-timer-value')).toHaveText('0:02');
  await page.getByRole('button', { name: 'Back home', exact: true }).click();
  await expect.poll(() => page.evaluate(() => uploads.length)).toBe(1);
});
test('account change during recorded Practice does not expose a second Home screen', async ({ page }) => {
  await loaded(page); await tile(page);
  await page.getByRole('button', { name: 'Czerny Op. 821, 2', exact: true }).click();
  await expect(page.locator('#practice')).toBeVisible();
  await page.evaluate(id => changeActor(id), other);
  await expect(page.locator('#warm-up')).toHaveCount(0);
  await expect(page.locator('#home')).toBeHidden(); await expect(page.locator('#practice')).toBeVisible();
});
test('cancelled pending route cannot leave the Warm Up button disabled', async ({ page }) => {
  await loaded(page); await tile(page); holdSetting = true;
  await page.getByRole('button', { name: 'Warm Up', exact: true }).click();
  await expect.poll(() => Boolean(releaseSetting)).toBe(true);
  await page.evaluate(() => { location.hash = 'warm-up/student/unknown'; });
  await expect(page).toHaveURL(url()); holdSetting = false; releaseSetting();
  await tile(page); await expect(page.getByRole('button', { name: 'Warm Up', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Warm Up', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Warm Up', exact: true })).toBeVisible();
});
for (const hash of ['#warm-up/public/bach-bwv779-slow-1-11', '#warm-up/student/https://example.com']) {
  test(`Student entry rejects foreign origins and URLs: ${hash}`, async ({ page }) => {
    await loaded(page, hash); await studentHome(page); await expect(page.getByRole('timer')).toHaveCount(0);
  });
}
test('offline invalidates a pending positive flag until a new online verification', async ({ page }) => {
  await loaded(page); await tile(page); holdSetting = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => Boolean(releaseSetting)).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  holdSetting = false; releaseSetting();
  await page.clock.runFor(1000);
  await expect(page.getByRole('button', { name: 'Warm Up', exact: true })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('online'))); await tile(page);
});
test('portrait Student Home retains same-style first tile, comments and text-only activity Home', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loaded(page); await tile(page);
  await expect(page.locator('#piece-list button').first()).toHaveText('Warm Up');
  await expect(page.locator('#comments-list')).toHaveText('Keep steady');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('student-warm-up-home.png'), fullPage: true });
  await page.getByRole('button', { name: 'Warm Up', exact: true }).click();
  await page.getByRole('button', { name: 'Slow Practice', exact: true }).click();
  await page.getByRole('button', { name: /Bars 26–34/ }).click();
  await expect(page.getByRole('timer')).toHaveText('5:00');
  await page.getByRole('button', { name: 'Home', exact: true }).click(); await studentHome(page);
});
for (const active of ['Warm Up', 'Practice']) {
  test(`authoritative denial closes active ${active} even when the subsequent Auth lookup fails`, async ({ page }) => {
    await loaded(page, active === 'Warm Up' ? '#warm-up/student/bach-bwv779-slow-1-11' : '');
    if (active === 'Warm Up') await expect(page.getByRole('timer')).toHaveText('5:00');
    else {
      await tile(page);
      await page.getByRole('button', { name: 'Czerny Op. 821, 2', exact: true }).click();
      await expect(page.locator('#practice')).toBeVisible();
    }
    await page.clock.runFor(2000);
    settingStatus = 403; settingValue = { code: '42501' };
    await page.evaluate(() => { window.loseAuthAfterSetting = true; window.dispatchEvent(new Event('online')); });
    await expect(page.locator('#sync-status')).toContainText('Sign in again');
    await expect(page.locator('#home')).toBeVisible();
    await expect(page.locator('#practice')).toBeHidden();
    await expect(page.locator('#pieces-section')).toBeHidden();
    await expect(page.locator('#warm-up')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Warm Up', exact: true })).toHaveCount(0);
    await page.clock.runFor(600000);
    await expect(page.getByRole('timer')).toHaveCount(0);
  });
}
for (const failure of ['RPC 401', 'unauthenticated identity', 'account denial 42501']) {
  const shared = failure === 'account denial 42501';
  test(`${failure} ${shared ? 'retains shared access-loss handling' : 'remains tab-local while another tab has valid recorded Practice'}`, async ({ page, context }) => {
    await loaded(page, '#warm-up/student/bach-bwv779-slow-1-11');
    await expect(page.getByRole('timer')).toHaveText('5:00');
    const peer = await context.newPage();
    const start = new Date('2026-12-02T08:00:00Z');
    await peer.clock.install({ time: start }); await peer.clock.pauseAt(new Date(start.getTime() + 1000));
    await loaded(peer); await tile(peer);
    await peer.getByRole('button', { name: 'Czerny Op. 821, 2', exact: true }).click();
    await expect(peer.locator('#practice')).toBeVisible(); await peer.clock.runFor(2000);
    denyOnlyMain = true;
    if (shared) { settingStatus = 403; settingValue = { code: '42501' }; }
    else if (failure === 'RPC 401') { settingStatus = 401; settingValue = { code: 'PGRST301' }; }
    else await page.evaluate(() => { window.getUserUnauthenticated = true; });
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.locator('#sync-status')).toContainText('Sign in again');
    await expect(page.locator('#warm-up')).toHaveCount(0);
    // BroadcastChannel delivery is asynchronous; use a barrier on that exact
    // channel before proving the peer can continue and finish its own visit.
    await page.evaluate((id) => new Promise(resolve => {
      const sender = new BroadcastChannel('apartmender-practice-access:' + id);
      const observer = new BroadcastChannel('apartmender-practice-access:' + id);
      observer.onmessage = () => { sender.close(); observer.close(); resolve(); };
      sender.postMessage({ testBarrier: true });
    }), actor);
    if (shared) {
      await expect(peer.locator('#practice')).toBeHidden();
      await expect(peer.locator('#pieces-section')).toBeHidden();
      await expect.poll(() => peer.evaluate(() => uploads.length)).toBe(1);
      return;
    }
    await expect(peer.locator('#practice')).toBeVisible();
    await peer.clock.runFor(1000); await expect(peer.locator('#practice-timer-value')).toHaveText('0:03');
    expect(await peer.evaluate(() => uploads)).toEqual([]);
    await peer.getByRole('button', { name: 'Back home', exact: true }).click();
    await expect.poll(() => peer.evaluate(() => uploads.length)).toBe(1);
  });
}
