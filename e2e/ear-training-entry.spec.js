import { test, expect } from '@playwright/test';
import { serveSite } from './site.js';
import { wav } from '../experiments/ear-training-audio/e2e/samples.mjs';

const actor = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const button = (page, name) => page.getByRole('button', { name, exact: true });
let site, errors, calls, setting, status, hold, release, warmEnabled;
test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });
test.beforeEach(async ({ page, context }) => {
  site = await serveSite({ basePath: '/apartmender', directory: process.env.EAR_TRAINING_SITE || 'tools/ear-training/.build/site' });
  errors = []; calls = []; setting = { enabled: true }; status = 200; hold = false; release = null; warmEnabled = true;
  page.on('pageerror', error => errors.push(error.message));
  await context.route(/https:\/\/fonts\./, route => route.abort());
  await context.route('https://raw.githubusercontent.com/smpldsnds/**', route => route.fulfill({ contentType: 'audio/wav', body: wav(), headers: { 'Access-Control-Allow-Origin': '*' } }));
  await page.addInitScript(() => {
    localStorage.setItem('private-sentinel', 'unchanged'); sessionStorage.setItem('private-sentinel', 'unchanged');
    window.starts = 0; window.closes = 0;
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    const buffer = Audio.prototype.createBufferSource, close = Audio.prototype.close;
    Audio.prototype.createBufferSource = function () {
      const node = buffer.call(this), start = node.start;
      node.start = function (...args) { starts++; return start.apply(this, args); }; return node;
    };
    Audio.prototype.close = function (...args) { closes++; return close.apply(this, args); };
  });
  await context.route('**/login/supabase.js?*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import {createBrowserData} from './browser-data.js';
    let actor='${actor}'; const callbacks=new Set(); window.uploads=[];
    const client={auth:{getUser:async()=>window.authUnavailable?{error:{status:503}}:{data:{user:actor?{id:actor}:null}},
      onAuthStateChange(cb){callbacks.add(cb);queueMicrotask(()=>cb('INITIAL_SESSION',actor?{user:{id:actor}}:null));
        return {data:{subscription:{unsubscribe(){callbacks.delete(cb)}}}}}},
      rpc:async(name,args)=>{const r=await fetch('./fixture-rpc/'+name,{method:'POST',body:JSON.stringify(args)});
        const body=await r.json(); return {data:r.ok?body:null,error:r.ok?null:body,status:r.status}}};
    const data=createBrowserData({config:{projectUrl:location.origin,publishableKey:'fixture-public'},createClient:()=>client,
      storage:sessionStorage,completionStorage:localStorage,location,history});
    window.changeActor=id=>{actor=id;for(const cb of callbacks)cb(id?'SIGNED_IN':'SIGNED_OUT',id?{user:{id}}:null)};
    export const browserData={...data,...(new URL(location.href).searchParams.has('legacy')?{createEarTrainingSetting:undefined}:{}),acceptInvitation:async()=>({outcome:'no_invitation'}),
      readStudent:async()=>({outcome:'student_loaded',student:{name:'Student fixture',teacher_note_1:'Keep steady'}}),
      readAssignments:async()=>({outcome:'assignments_loaded',assignments:[
        {assignmentId:'33333333-3333-4333-8333-333333333333',slug:'czerny-op-821-no-2',position:1},
        {assignmentId:'44444444-4444-4444-8444-444444444444',slug:'bach-bwv-772-invention-no-1',position:2}]}),
      readPracticeGeneration:async()=>{if(window.holdStart)await new Promise(r=>window.releaseStart=r);
        return {outcome:'generation_loaded',credentialGeneration:1}},
      ingestPractice:async event=>{uploads.push(event);return {outcome:'accepted',eventId:event.eventId}},
      signOut:async()=>{changeActor(null);return {outcome:'signed_out'}}};
  ` }));
  await context.route('**/fixture-rpc/*', async route => {
    const name = route.request().url().split('/').at(-1), args = route.request().postDataJSON();
    calls.push({ name, args }); expect(args).toEqual({});
    if (name === 'student_warm_up_v1') return route.fulfill({ json: { enabled: warmEnabled } });
    expect(name).toBe('student_ear_training_v1');
    const json = structuredClone(setting), code = status;
    if (hold) await new Promise(resolve => { release = resolve; });
    await route.fulfill({ status: code, json });
  });
});
test.afterEach(async ({ context }) => {
  try { expect(errors).toEqual([]); }
  finally { release?.(); await Promise.all(context.pages().map(p => p.close())); await site.close(); }
});
function url(student = false, hash = '') { return `${site.origin}/apartmender/${student ? 'login/practice/' : ''}${hash}`; }
async function loaded(page, hash = '') {
  await page.goto(url(true, hash)); await expect(page.locator('#name-display')).toHaveText('Student fixture');
  await expect(page.locator('#pieces-section')).toHaveJSProperty('hidden', false);
}
async function home(page, student = false) {
  await expect(page.locator('#home')).toBeVisible(); await expect(page.locator('#practice')).toBeHidden();
  await expect(page.locator('#ear-training')).toBeHidden(); expect(page.url()).toBe(url(student));
}
async function exercise(page, kind = 'Melodic transcription') {
  await expect(button(page, kind)).toBeVisible(); await button(page, kind).click();
  await expect(page.locator('#ear-training .score-viewport > svg')).toBeVisible();
}
async function storage(page) {
  return page.evaluate(async () => {
    const databases = (await indexedDB.databases()).map(db => [db.name, db.version]);
    let journal = null;
    if (databases.some(([name]) => name === 'apartmender-practice-v1')) {
      journal = await new Promise((resolve, reject) => {
        const open = indexedDB.open('apartmender-practice-v1'); open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result, request = db.transaction('students').objectStore('students').getAll();
          request.onerror = () => { db.close(); reject(request.error); };
          request.onsuccess = () => { db.close(); resolve(request.result); };
        };
      });
    }
    return { local: Object.entries(localStorage), session: Object.entries(sessionStorage), databases, journal };
  });
}

for (const student of [false, true]) test(`${student ? 'Student' : 'public'} uses the built shared flow, stable Home origin and no exercise persistence`, async ({ page }) => {
  const privateCalls = [];
  if (student) await loaded(page); else {
    page.on('request', request => { if (/supabase|\/login\/|\/rest\/v1|\/auth\//.test(request.url())) privateCalls.push(request.url()); });
    await page.goto(url());
  }
  await expect(button(page, 'Ear Training')).toBeVisible();
  const pieces = await page.locator('#piece-list button').allTextContents();
  expect(pieces[0]).toBe('Warm Up'); expect(pieces).not.toContain('Ear Training');
  const before = await storage(page);
  if (!student) await page.evaluate(() => {
    window.exerciseIO = [];
    for (const method of ['getItem', 'setItem', 'removeItem']) {
      const original = Storage.prototype[method];
      Storage.prototype[method] = function (...args) { exerciseIO.push(method); return original.apply(this, args); };
    }
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) { exerciseIO.push('indexedDB'); return open.apply(this, args); };
  });
  await button(page, 'Ear Training').click(); await exercise(page);
  await button(page, 'Check').click(); await expect(page.locator('[data-feedback]')).toContainText('Check again: notes');
  await expect.poll(() => page.evaluate(() => starts), { timeout: 10000 }).toBe(8);
  await button(page, 'Home').click(); await home(page, student);
  await expect(button(page, 'Ear Training')).toBeFocused();
  await expect(page.locator('#piece-list button')).toHaveText(pieces);
  if (!student) expect(await page.evaluate(() => exerciseIO)).toEqual([]);
  expect(await storage(page)).toEqual(before); expect(privateCalls).toEqual([]);
  if (student) expect(await page.evaluate(() => uploads)).toEqual([]);
  await button(page, 'Ear Training').click(); await exercise(page, 'Accidental correction');
  await button(page, 'Home').click(); await home(page, student);
});

for (const value of [{ enabled: false }, null, {}, [], { enabled: 'true' }, { enabled: true, extra: true }]) {
  test(`Student hides false/missing/malformed values without affecting Warm Up or Pieces: ${JSON.stringify(value)}`, async ({ page }) => {
    setting = value; await loaded(page, '#ear-training/student');
    await home(page, true); await expect(button(page, 'Ear Training')).toHaveCount(0);
    await expect(button(page, 'Warm Up')).toBeVisible();
    await expect(page.locator('#piece-list button')).toHaveText(['Warm Up', 'Czerny Op. 821, 2', 'Bach Inv. No. 1']);
    await button(page, 'Czerny Op. 821, 2').click(); await expect(page.locator('#practice')).toBeVisible();
    await button(page, 'Back home').click(); await home(page, true);
  });
}
test('missing RPC fails closed; online retry reveals only Ear Training when Warm Up is off', async ({ page }) => {
  setting = { code: 'PGRST202' }; status = 404; warmEnabled = false; await loaded(page);
  await expect(page.getByText('Ear Training is unavailable right now.', { exact: true })).toBeVisible();
  await expect(button(page, 'Ear Training')).toHaveCount(0); await expect(button(page, 'Warm Up')).toHaveCount(0);
  setting = { enabled: true }; status = 200;
  await page.evaluate(() => window.dispatchEvent(new Event('online'))); await expect(button(page, 'Ear Training')).toBeVisible();
  await expect(button(page, 'Warm Up')).toHaveCount(0);
});
test('direct Student launch revalidates current true and reload starts a fresh unsaved chooser', async ({ page }) => {
  await loaded(page, '#ear-training/student'); await exercise(page);
  await page.reload(); await expect(button(page, 'Melodic transcription')).toBeVisible();
  await expect(page.locator('[data-editor] svg')).toHaveCount(0);
  await button(page, 'Home').click(); await home(page, true);
  expect(calls.filter(call => call.name === 'student_ear_training_v1').length).toBeGreaterThanOrEqual(2);
});
for (const hash of ['#ear-training/student', '#ear-training/public/extra', '#ear-training/https://example.com']) {
  test(`public rejects invalid/foreign route ${hash}`, async ({ page }) => {
    await page.goto(url(false, hash)); await home(page);
    await expect(button(page, 'Ear Training')).toBeVisible();
  });
}
test('Student rejects a public-origin route, without disabling the independent public entry', async ({ page }) => {
  setting = { enabled: false }; await loaded(page, '#ear-training/public'); await home(page, true);
  await page.goto(url()); await button(page, 'Ear Training').click(); await exercise(page);
});
for (const id of [null, other]) test(`late true response cannot revive after actor becomes ${id}`, async ({ page }) => {
  hold = true; await loaded(page); await expect.poll(() => Boolean(release)).toBe(true);
  await page.evaluate(id => changeActor(id), id); hold = false; release();
  await expect(button(page, 'Ear Training')).toHaveCount(0); await expect(page.locator('#ear-training')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('#sync-status')).toContainText('Account has changed');
});
test('flag revocation and offline remove old entry, stop audio, preserve queued Practice data and recover online', async ({ page }) => {
  await loaded(page); await button(page, 'Ear Training').click(); await exercise(page);
  await button(page, 'Replay original').click(); await expect(page.locator('[data-audio]')).toHaveText('Playback started.');
  const before = await storage(page);
  setting = { enabled: false }; await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await home(page, true); await expect(button(page, 'Ear Training')).toHaveCount(0);
  expect(await page.evaluate(() => closes)).toBe(1); expect(await storage(page)).toEqual(before);
  setting = { enabled: true }; await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(button(page, 'Ear Training')).toBeVisible(); hold = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online'))); await expect.poll(() => Boolean(release)).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline'))); hold = false; release();
  await expect(button(page, 'Ear Training')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('online'))); await expect(button(page, 'Ear Training')).toBeVisible();
});
test('an unavailable refresh closes an active Student flow while public stays independent', async ({ page }) => {
  await loaded(page); await button(page, 'Ear Training').click(); await exercise(page);
  status = 503; setting = { code: 'XX000' }; await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await home(page, true); await expect(button(page, 'Ear Training')).toHaveCount(0);
  await button(page, 'Warm Up').click(); await expect(page.getByRole('heading', { name: 'Warm Up', exact: true })).toBeVisible();
});
test('pending Ear Training verification cannot overlap a newly opening recorded Practice', async ({ page }) => {
  await loaded(page); await expect(button(page, 'Ear Training')).toBeVisible(); hold = true;
  await button(page, 'Ear Training').click(); await expect.poll(() => Boolean(release)).toBe(true);
  await page.evaluate(() => { window.holdStart = true; }); await button(page, 'Czerny Op. 821, 2').click();
  await expect.poll(() => page.evaluate(() => typeof releaseStart)).toBe('function'); hold = false; release();
  await expect(page).toHaveURL(url(true)); await page.evaluate(() => releaseStart());
  await expect(page.locator('#practice')).toBeVisible(); await expect(page.locator('#ear-training')).toBeHidden();
  await expect(page.locator('#home')).toBeHidden();
});
for (const failure of [401, 403]) test(`authoritative ${failure} clears active Ear Training through existing access-loss handling`, async ({ page }) => {
  await loaded(page); await button(page, 'Ear Training').click(); await exercise(page);
  status = failure; setting = { code: failure === 403 ? '42501' : 'PGRST301' };
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('#sync-status')).toContainText('Sign in again');
  await expect(page.locator('#ear-training')).toHaveCount(0); await expect(page.locator('#pieces-section')).toBeHidden();
});
test('navigating away while runtime loads fences its completion and leaves Warm Up intact', async ({ page }) => {
  let done, entered; const pending = new Promise(resolve => { done = resolve; }), waiting = new Promise(resolve => { entered = resolve; });
  await page.route('**/ear-training/flow.js', async route => { entered(); await pending; await route.continue(); });
  await page.goto(url()); await button(page, 'Ear Training').click(); await waiting;
  await page.evaluate(() => { location.hash = 'warm-up/public'; }); done();
  await expect(page.getByRole('heading', { name: 'Warm Up', exact: true })).toBeVisible();
  await expect(page.locator('#ear-training')).toBeHidden(); await expect(page.locator('.ear-training-flow')).toHaveCount(0);
});
test('missing runtime offers Home and retry without breaking existing public Practice', async ({ page }) => {
  await page.route('**/ear-training/flow.js', route => route.fulfill({ status: 404, body: '' }));
  await page.goto(url()); await button(page, 'Ear Training').click();
  await expect(page.getByRole('status')).toContainText('Ear Training is unavailable');
  await button(page, 'Home').click(); await home(page); await button(page, 'Czerny Op. 821, 2').click();
  await expect(page.locator('#practice')).toBeVisible();
});
test('public and Student entry layouts fit portrait and landscape with accessible controls', async ({ page }, testInfo) => {
  for (const student of [false, true]) {
    await page.setViewportSize({ width: 390, height: 844 });
    if (student) await loaded(page); else await page.goto(url());
    await expect(button(page, 'Ear Training')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${student ? 'student' : 'public'}-home.png`), fullPage: true });
    await button(page, 'Ear Training').click(); await exercise(page);
    for (const [width, height] of [[320, 740], [390, 844], [844, 390]]) {
      await page.setViewportSize({ width, height });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const sizes = await page.locator('#ear-training button:visible').evaluateAll(nodes => nodes.map(n => [n.getBoundingClientRect().width, n.getBoundingClientRect().height]));
      expect(sizes.every(([w, h]) => w >= 44 && h >= 44)).toBe(true);
    }
    await button(page, 'Home').click(); await home(page, student);
  }
});

test('supported older adapter without the additive method hides only the new entry', async ({ page }) => {
  await page.goto(url(true) + '?legacy=1');
  await expect(page.getByText('Ear Training is unavailable right now.', { exact: true })).toBeVisible();
  await expect(button(page, 'Ear Training')).toHaveCount(0); await expect(button(page, 'Warm Up')).toBeVisible();
  await button(page, 'Czerny Op. 821, 2').click(); await expect(page.locator('#practice')).toBeVisible();
});
for (const action of ['account switch', 'logout']) test(`${action} disposes active flow and its audio before any old callback can return`, async ({ page }) => {
  await loaded(page); await button(page, 'Ear Training').click(); await exercise(page);
  await page.evaluate(() => { window.oldHome = document.querySelector('#ear-training [data-home]'); });
  await button(page, 'Replay original').click(); await expect(page.locator('[data-audio]')).toHaveText('Playback started.');
  if (action === 'account switch') await page.evaluate(id => changeActor(id), other);
  else await page.locator('#logout').evaluate(link => link.click());
  await expect(page.locator('#ear-training')).toHaveCount(0);
  if (action === 'account switch') {
    expect(await page.evaluate(() => closes)).toBe(1); await page.evaluate(() => oldHome.click());
    await expect(button(page, 'Ear Training')).toHaveCount(0);
  } else await expect(page).toHaveURL(/\/apartmender\/login\/$/);
});

test('Warm Up can supersede pending Ear Training without stranding a disabled tile', async ({ page }) => {
  await loaded(page); await expect(button(page, 'Ear Training')).toBeVisible(); hold = true;
  await button(page, 'Ear Training').click(); await expect.poll(() => Boolean(release)).toBe(true);
  await button(page, 'Warm Up').click(); await expect(page.getByRole('heading', { name: 'Warm Up', exact: true })).toBeVisible();
  hold = false; release(); await button(page, 'Home').click(); await home(page, true);
  await expect(button(page, 'Ear Training')).toBeEnabled(); await button(page, 'Ear Training').click(); await exercise(page);
});

test('a positive refresh resumes an imported runtime without resetting an already active exercise', async ({ page }) => {
  let done, entered; const pending = new Promise(resolve => { done = resolve; }), waiting = new Promise(resolve => { entered = resolve; });
  await page.route('**/ear-training/flow.js', async route => { entered(); await pending; await route.continue(); });
  await loaded(page); await button(page, 'Ear Training').click(); await waiting;
  hold = true; await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => Boolean(release)).toBe(true); done();
  await page.evaluate(async () => { await import('/apartmender/ear-training/flow.js'); });
  hold = false; release(); await exercise(page);
  const score = await page.locator('[data-score]').innerHTML();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(button(page, 'Ear Training')).toHaveCount(0); // Home remains hidden during the exercise.
  await expect(page.locator('[data-score]')).toHaveAttribute('aria-busy', 'false');
  expect(await page.locator('[data-score]').innerHTML()).toBe(score);
  await button(page, 'Home').click(); await home(page, true);
});

for (const student of [false, true]) test(`${student ? 'Student' : 'public'} scrolls overflowing exercises to the lower controls`, async ({ page }) => {
  if (student) await loaded(page); else await page.goto(url());
  await button(page, 'Ear Training').click();
  for (const kind of ['Melodic transcription', 'Accidental correction']) {
    await exercise(page, kind);
    const screen = page.locator('#ear-training');
    const choose = button(page, 'Choose exercise');
    for (const [width, height] of [[390, 844], [390, 600], [844, 390], [768, 600], [1280, 600]]) {
      await page.setViewportSize({ width, height });
      await screen.evaluate(element => { element.scrollTop = 0; });
      await page.mouse.move(width - 24, Math.floor(height / 2));
      await page.mouse.wheel(0, 2000);
      await expect.poll(async () => {
        const box = await choose.boundingBox();
        return !!box && box.y >= 0 && box.y + box.height <= height;
      }).toBe(true);
      expect(await page.evaluate(() => scrollY)).toBe(0);
      expect(await screen.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      await page.mouse.wheel(0, -2000);
      await expect.poll(() => screen.evaluate(element => element.scrollTop)).toBe(0);
    }
    await page.mouse.wheel(0, 2000);
    await choose.click();
  }
  await button(page, 'Home').click(); await home(page, student);
  await expect(button(page, 'Ear Training')).toBeFocused();
});
