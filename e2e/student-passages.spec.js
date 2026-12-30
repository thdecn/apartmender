import { teacherRows } from '../docs/login/teacher/teacher-model.js';
import { memoryStore } from './coordination-store.js';
import { exerciseVersion } from '../docs/login/practice/coordination/progress.js';

import { test, expect } from '@playwright/test';
import { serveSite } from './site.js';

const student = '11111111-1111-4111-8111-111111111111';
const assignmentId = '33333333-3333-4333-8333-333333333333';
const slug = 'bach-bwv-779-invention-no-8';
const makeSlot = (id, hands, firstBar, lastBar) => ({assignmentId, slug, hands, firstBar, lastBar,
  instructionId:'44444444-4444-4444-8444-44444444444'+id});
let site, slots, uploads, holdUploads;

test.use({viewport:{width:1024,height:768}});
test.beforeEach(async ({page}) => {
  slots = [makeSlot(1,'left',4,6),null,makeSlot(2,'together',4,6)];
  uploads = []; holdUploads = false; site = await serveSite();
  await openStudent(page);
});

function delayedResponse(page) {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  page.once('close',release);
  return {held, release};
}

async function openStudent(page) {
  let visit;
  await page.route(/https:\/\/fonts\./, route => route.abort());
  await page.route('**/login/supabase.js?*', route => route.fulfill({contentType:'text/javascript',body:`
    import {createBrowserData} from '/login/browser-data.js?auth=operator-onboarding-v1&passages=1';
    const user = {id:'${student}'};
    const auth = {getUser:async()=>({data:{user}}), getSession:async()=>window.heldAuth ?? ({data:{session:{access_token:window.testToken ?? 'fixture-token',user:{id:sessionStorage.getItem('test-actor') ?? user.id}}}}),
      onAuthStateChange(cb){queueMicrotask(()=>cb('INITIAL_SESSION',{user}));return {data:{subscription:{unsubscribe(){}}}};}};
    const client = {auth, rpc(name,args){
      const headers = {};
      return {
        abortSignal(signal){
          this.signal=signal;
          signal.addEventListener('abort',()=>{ (window.cancelledReads ??= []).push(name); },{once:true});
          return this;
        },
        setHeader(key,value){headers[key]=value;return this;},
        then(resolve,reject){return fetch('/rpc/'+name,{method:'POST',headers,signal:this.signal,body:JSON.stringify(args??{})})
          .then(async r=>{const result=await r.json();return {status:r.status,data:r.ok?result:null,error:r.ok?null:result};})
          .then(resolve,reject);}
      };
    }};
    const data=createBrowserData({config:{projectUrl:location.origin,publishableKey:'fixture'},createClient:()=>client,storage:localStorage,location,history});
    export const browserData={...data,acceptInvitation:async()=>({outcome:'no_invitation'}),
      readPracticeGeneration:async (...args)=>window.generationCheck ?? data.readPracticeGeneration(...args),
      readStudent:async()=>({outcome:'student_loaded',student:{name:'Student'}})};
  `}));
  await page.route('**/rpc/*', async route => {
    const name=route.request().url().split('/').at(-1), args=route.request().postDataJSON();
    if (name==='student_practice_generation_v1') return route.fulfill({json:{contractVersion:1,outcome:'generation',credentialGeneration:1}});
    if (name==='student_practice_slots_v1') return route.fulfill({json:{contractVersion:1,outcome:'plan',revision:'test',slots}});
    if (name==='student_open_fingering_visit_v1') {
      const slot = slots.find(s => s?.instructionId === args.requested_instruction_id);
      if (!slot) return route.fulfill({status:403,json:{code:'42501'}});
      visit = {...slot,editionId:args.requested_edition_id,visitToken:crypto.randomUUID()};
      return route.fulfill({json:{contractVersion:1,outcome:'opened',...visit,credentialGeneration:1}});
    }
    if (name==='student_close_fingering_visit_v1') {
      if (visit?.visitToken === args.visit_token) visit = null;
      return route.fulfill({json:{contractVersion:1,outcome:'closed'}});
    }
    if (name==='student_fingering_visit_card_v1') {
      if (!visit || visit.visitToken !== args.visit_token) return route.fulfill({status:403,json:{code:'42501'}});
      return route.fulfill({json:{contractVersion:1,studentId:student,studentName:'Student',
        assignmentId,slug:visit.slug,editionId:visit.editionId,outcome:'fingerings',
        writtenBar:args.requested_bar,snapshotRevision:'0',overrides:[]}});
    }
    if (name==='student_ingest_practice_session_v2') {
      uploads.push(args.payload);
      return holdUploads ? route.abort() : route.fulfill({json:{contractVersion:2,outcome:'accepted',eventId:args.payload.eventId}});
    }
    return route.fulfill({json:{enabled:false}});
  });
  await page.goto(site.origin+'/login/practice/');
  await expect(page.getByRole('button',{name:/Slot 1 .*Left hand .*Bars 4–6/})).toBeVisible();
}
test.afterEach(async()=>{ await site.close(); });

async function measure(page,n) {
  await expect(page.locator('#card-meta')).toContainText('m. '+n+' ·');
  await expect(page.locator('.fingering-status')).toContainText('Fingerings saved');
}
async function scoreThree(page) {
  for (let i=0;i<3;i++) await page.locator('#good-btn').click();
  await page.locator('#advance-btn').click();
}

test('overlapping slots browse independently, preserve the next-bar cue and upload the opened scope after an edit',async({page})=>{
  await page.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await measure(page,4);
  await page.locator('#good-btn').click();
  await page.locator('#previous-card-btn').click(); await measure(page,5);
  await expect(page.locator('#good-btn')).toBeDisabled();
  await page.locator('#previous-card-btn').click(); await measure(page,6);
  await expect(page.locator('#previous-card-btn')).toBeDisabled();
  await expect(page.locator('.score-viewport [data-note-id^="m000007-"]').first()).toBeVisible();
  await page.locator('#advance-btn').click(); await measure(page,4);
  await expect(page.locator('#counter')).toHaveText('1');
  await page.locator('#mistake-btn').click(); await expect(page.locator('#counter')).toHaveText('0');
  await scoreThree(page); await measure(page,5);
  await expect(page.locator('#practice-timer-value')).not.toHaveText('0:00');
  slots[0] = makeSlot(3,'right',6,6); holdUploads = true;
  await scoreThree(page); await measure(page,6);
  await scoreThree(page);
  await expect(page.getByRole('button',{name:/Slot 1 .*Right hand .*Bar 6/})).toBeVisible();
  await expect.poll(()=>uploads.length).toBeGreaterThan(0);
  expect(uploads[0]).toMatchObject({eventVersion:2,assignmentId,instructionId:makeSlot(1).instructionId});
  holdUploads = false; await page.locator('#retry-sync').click();
  await expect.poll(()=>uploads.length).toBeGreaterThan(1); expect(uploads.at(-1)).toEqual(uploads[0]);
  await page.getByRole('button',{name:/Slot 1 .*Right hand/}).click(); await measure(page,6);
  await expect(page.locator('#next-card-btn')).toBeDisabled(); await scoreThree(page);
  await page.getByRole('button',{name:/Slot 3 .*Hands together/}).click(); await measure(page,6);
  await expect(page.locator('#next-card-btn')).toBeDisabled(); await scoreThree(page); await measure(page,5);
  await expect(page.locator('#previous-card-btn')).toBeEnabled();
});

test('Hard visits exactly the assigned bars once with free browsing for every hand',async({page})=>{
  for (const [i,hands] of ['left','right','together'].entries()) {
    slots[0] = makeSlot(i+1,hands,4,6);
    await page.reload(); await page.locator('label[for=practice-mode-hard]').click();
    await page.getByRole('button',{name:/Slot 1 /}).click();
    const seen = new Set();
    for(let n=0;n<3;n++) {
      const meta = page.locator('#card-meta');
      await expect(meta).toContainText(/m\. [456] ·/);
      seen.add((await meta.textContent()).match(/m\. (\d+)/)[1]);
      const next = page.locator('#next-card-btn');
      await (await next.isEnabled() ? next : page.locator('#previous-card-btn')).click();
      await expect(page.locator('#good-btn')).toBeDisabled();
      await page.locator('#advance-btn').click();
      await scoreThree(page);
    }
    expect([...seen].sort()).toEqual(['4','5','6']);
    await expect(page.locator('#home')).toBeVisible();
  }
});

test('pickup bar 0 opens as one written bar and stale slot selection never opens its old instruction',async({page})=>{
  const old = page.getByRole('button',{name:/Slot 1 .*Left hand/});
  slots[0] = {...makeSlot(4,'together',0,0),slug:'chopin-op28-no4-prelude'};
  await old.click();
  await expect(page.locator('#practice')).toBeHidden();
  await page.getByRole('button',{name:/Slot 1 .*Hands together .*Bar 0$/}).click();
  await expect(page.locator('#card-image')).toHaveAttribute('src',/-m0-plus-m1-onsets.png$/);
  await expect(page.locator('#card-meta')).toContainText('m. 0 · 1 / 1');
  await scoreThree(page); await expect(page.locator('#home')).toBeVisible();
});

test('removal between the plan read and visit open refreshes Home and leaves no timing marker',async({page})=>{
  await page.route('**/rpc/student_open_fingering_visit_v1', route => {
    slots.fill(null);
    return route.fulfill({status:403,json:{code:'42501'}});
  });
  await page.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await expect(page.locator('#practice')).toBeHidden();
  await expect(page.locator('#piece-status')).toContainText('Choose a current slot');
  await expect(page.locator('#piece-list .piece-btn')).toHaveCount(0);
  const marker = await page.evaluate(async id=>{
    const {createSessionJournal} = await import('/login/practice/session-journal.js');
    return createSessionJournal(indexedDB).read(id+':slots-v2');
  },student);
  expect(marker).toMatchObject({open:{},queue:{}});
  expect(Object.keys(marker.open)).toHaveLength(0);
  expect(uploads).toHaveLength(0);
});

test('an unsupported or incomplete notation edition reports the unavailable view at entry',async({page})=>{
  const button = page.getByRole('button',{name:/Slot 1 .*Left hand/});
  let opens = 0;
  await page.route('**/rpc/student_open_fingering_visit_v1',route=>{
    opens++;
    return route.fulfill({json:{contractVersion:1,outcome:'edition_not_supported'}});
  });
  await button.click();
  await expect(page.locator('#piece-status')).toContainText('unavailable for this edition');
  expect(opens).toBe(1);
  await page.route('**/pieces.json',async route=>{
    const response = await route.fetch(), catalog = await response.json();
    delete catalog.find(piece=>piece.id===slug).notation;
    await route.fulfill({response,json:catalog});
  });
  await page.reload(); await button.click();
  await expect(page.locator('#piece-status')).toContainText('unavailable for this edition');
  expect(opens).toBe(1);
  await expect(page.locator('#practice')).toBeHidden();
});

test('a cached pre-visit host can display an assigned card with its active-assignment reader', async({page})=>{
  await page.route('**/rpc/student_piece_fingerings_v1', route=>{
    const args = route.request().postDataJSON();
    return route.fulfill({json:{contractVersion:1,studentId:student,studentName:'Student',slug,
      assignmentId,editionId:args.requested_edition_id,outcome:'fingerings',
      measureIds:args.requested_measure_ids,snapshotRevision:'0',overrides:[]}});
  });
  const displayed = await page.evaluate(async ({slug,assignmentId,instructionId})=>{
    const {createFingeringCard} = await import('/login/practice/fingering-card.js?passages=1');
    const {browserData} = await import('/login/supabase.js?auth=operator-onboarding-v1&passages=1');
    const piece = (await (await fetch('/pieces.json')).json()).find(p=>p.id===slug);
    const container = document.body.appendChild(document.createElement('div'));
    const card = createFingeringCard({browserData});
    let ready = false;
    await card.show({piece:{...piece,assignmentId,instructionId,hands:'left'},cardIndex:0,
      container,onDisplay:value=>{ready=value;}});
    card.clear(); container.remove();
    return ready;
  },{slug,assignmentId,instructionId:slots[0].instructionId});
  expect(displayed).toBe(true);
});

test('a failed private card cannot be scored until its reload displays the music',async({page})=>{
  const endpoint = '**/rpc/student_fingering_visit_card_v1';
  await page.route(endpoint, route => route.abort());
  await page.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await expect(page.locator('.fingering-status')).toContainText('unavailable');
  for (const id of ['good-btn','mistake-btn','advance-btn']) await expect(page.locator('#'+id)).toBeDisabled();
  await page.unroute(endpoint);
  await page.getByRole('button',{name:'Reload fingerings'}).click();
  await measure(page,4);
  await expect(page.locator('#good-btn')).toBeEnabled();
});

async function seedBothQueues(page) {
  await page.evaluate(async ({student,assignmentId,instructionId})=>{
    const {createSessionJournal} = await import('/login/practice/session-journal.js');
    const journal = createSessionJournal(indexedDB);
    for (const version of [1,2]) {
      const eventId = crypto.randomUUID();
      const event = {eventId,eventVersion:version,assignmentId,credentialGeneration:1,
        clientStartedAt:'2026-01-01T10:00:00Z',clientEndedAt:'2026-01-01T10:00:31Z',durationSeconds:31};
      if (version === 2) event.instructionId = instructionId;
      await journal.change(version === 2 ? student+':slots-v2' : student, bucket=>{
        bucket.queue[eventId] = {event,state:'pending',pieceVersion:'fixture'};
      });
    }
  },{student,assignmentId,instructionId:slots[0].instructionId});
}

test('both Practice and Weekly Summary retain the legacy retry after a scoped upload succeeds',async({page})=>{
  await page.route('**/rpc/student_ingest_practice_session_v1', route => route.abort());
  for (const [path, retry] of [['/login/practice/','#retry-sync'],['/login/practice/weekly-summary/','#retry-upload']]) {
    const previousUploads = uploads.length;
    await seedBothQueues(page);
    await page.goto(site.origin+path);
    await expect.poll(()=>uploads.length).toBeGreaterThan(previousUploads);
    await expect(page.locator(retry)).toBeVisible();
  }
});

test('new private entrypoints bypass a cached pre-passages adapter and presenter',async({page})=>{
  await page.unroute('**/login/supabase.js?*');
  const requested = [];
  await page.route(/\/(?:supabase|browser-data|fingering-card)\.js(?:\?|$)/, async route=>{
    const url = new URL(route.request().url());
    requested.push(url.pathname);
    if (!url.searchParams.has('visits')) return route.fulfill({contentType:'text/javascript',body:'throw Error("old module");'});
    return route.continue();
  });
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@*/+esm',route=>route.fulfill({
    contentType:'text/javascript',body:'export const createClient=()=>({auth:{getSession:async()=>({data:{session:null}})}});'}));
  await page.reload();
  await expect.poll(()=>requested.includes('/login/browser-data.js')).toBe(true);
  expect(requested).toContain('/login/practice/fingering-card.js');
  const versioned = await page.evaluate(()=>performance.getEntriesByType('resource').map(e=>new URL(e.name))
    .filter(url=>url.searchParams.get('visits')==='1').map(url=>url.pathname));
  for (const name of ['/login/supabase.js','/login/browser-data.js','/login/practice/fingering-card.js'])
    expect(versioned).toContain(name);
});

test('a stale unavailable hand refreshes to the playable replacement before checking renderer support', async({page})=>{
  const piece = 'czerny-op-821-no-2';
  slots[0] = {...makeSlot(1,'left',1,1),slug:piece};
  await page.reload();
  const old = page.getByRole('button',{name:/Slot 1 .*Left hand/});
  await expect(old).toBeVisible();
  slots[0] = {...makeSlot(3,'together',1,1),slug:piece};
  await old.click();
  const replacement = page.getByRole('button',{name:/Slot 1 .*Hands together/});
  await expect(replacement).toBeVisible();
  await replacement.click();
  await expect(page.locator('#good-btn')).toBeEnabled();
});

test('a tab-local identity change stops its own slot without broadcasting an account ban', async({page})=>{
  const attempts = [];
  await page.route(/\/rpc\/student_ingest_practice_session_v[12]$/, async route=>{
    const event=route.request().postDataJSON().payload;
    attempts.push(event);
    expect(route.request().headers().authorization).toBe('Bearer fixture-token');
    await route.fulfill({json:{contractVersion:event.eventVersion,outcome:'accepted',eventId:event.eventId}});
  });
  await seedBothQueues(page);
  await page.evaluate(id=>{
    window.peerNotices = [];
    window.peer = new BroadcastChannel('apartmender-practice-access:'+id);
    window.peer.onmessage = event => window.peerNotices.push(event.data);
    sessionStorage.setItem('test-actor','55555555-5555-4555-8555-555555555555');
  },student);
  await page.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await expect(page.locator('#pieces-section')).toBeHidden();
  await expect(page.locator('#sync-status')).toContainText('Sign in again');
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  const queued = await page.evaluate(async id=>{
    const {createSessionJournal} = await import('/login/practice/session-journal.js');
    const journal = createSessionJournal(indexedDB);
    const buckets = await Promise.all([journal.read(id),journal.read(id+':slots-v2')]);
    return buckets.flatMap(bucket=>Object.values(bucket.queue).map(item=>item.state));
  },student);
  expect(queued).toEqual(['pending','pending']);
  expect(attempts).toEqual([]);
  expect(await page.evaluate(()=>window.peerNotices)).toEqual([]);
  await page.evaluate(()=>sessionStorage.removeItem('test-actor'));
  await page.reload();
  await expect.poll(()=>attempts.map(event=>event.eventVersion).sort()).toEqual([1,2]);
});

test('Weekly Summary shows a scoped upload in flight alongside a quarantined legacy event',async({page})=>{
  await seedBothQueues(page);
  await page.evaluate(async id=>{
    const {createSessionJournal} = await import('/login/practice/session-journal.js');
    await createSessionJournal(indexedDB).change(id,bucket => {
      Object.values(bucket.queue)[0].state='rejected';
    });
  },student);
  const {held,release} = delayedResponse(page);
  await page.route('**/rpc/student_ingest_practice_session_v2', async route=>{
    await held;
    const event=route.request().postDataJSON().payload;
    await route.fulfill({json:{contractVersion:2,outcome:'accepted',eventId:event.eventId}});
  });
  try {
    await page.goto(site.origin+'/login/practice/weekly-summary/');
    await expect(page.locator('#upload-status')).toHaveText('Practice still syncing');
  } finally { release(); }
  await expect(page.locator('#upload-status')).toContainText('rejected');
});

test('returning Home during password recovery hands the Student back to Login with recovery intent intact',async({page})=>{
  await page.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await measure(page,4);
  const marker = 'apartmender-auth-session-recovery-'+student;
  const record = JSON.stringify({version:1,operationId:'fixture-operation',phase:'setup'});
  await page.evaluate(([key,value])=>localStorage.setItem(key,value),[marker,record]);
  await page.route(site.origin+'/login/',route=>route.fulfill({contentType:'text/html',body:'<main>Login</main>'}));
  await page.getByRole('button',{name:'Back home'}).click();
  await expect(page).toHaveURL(site.origin+'/login/');
  expect(await page.evaluate(key=>localStorage.getItem(key),marker)).toBe(record);
});

function redExerciseButton(page) {
  return page.getByRole('button',{name:'Coordination',exact:true});
}

function redSlot() {
  const red = {...makeSlot(3,'together',null,null),slug:'mozart-k545-1-red'};
  red.assignmentId = red.instructionId;
  return red;
}

test('red slot runs three timed cards in order and uploads one scoped visit', async ({page}) => {
  const red = redSlot();
  slots = [red, slots[0], slots[2]];
  await page.clock.install();
  await page.evaluate(() => localStorage.setItem('apartmender.practice-mode','hard'));
  await page.reload();
  const buttons = page.locator('[data-practice-piece]');
  await expect(buttons).toHaveCount(3);
  await expect(buttons.first()).toHaveText('Coordination');
  const requests = [];
  page.on('request', request => {
    if (request.url().includes('/cards/mozart-k545-1-red/')) requests.push(request.url());
  });
  await buttons.first().click();
  await expect(page.locator('#piece-title')).toHaveText('Red Segments Coordination');
  const meta = page.locator('#card-meta');
  for (const n of [10,11,15]) {
    await expect(meta).toContainText('m. '+n+' ·');
    await expect(page.locator('#card-image')).toHaveAttribute('src',new RegExp('-m'+n+'-plus-'));
    await expect(page.locator('#advance-btn')).toBeDisabled();
    await expect(page.locator('#practice-timer-value')).toHaveText('2:00');
    await page.clock.runFor(119000);
    // Simulate a delayed event loop at the end of each countdown.
    await page.clock.fastForward(2300);
  }
  await expect(page.locator('#home')).toBeVisible();
  await expect.poll(() => uploads.length).toBe(1);
  expect(uploads[0]).toMatchObject({instructionId:red.instructionId, durationSeconds:360});
  expect(requests).toHaveLength(3);
  await expect(buttons).toHaveCount(3);
  slots = [red,null,null];
  await page.reload();
  await expect(buttons).toHaveCount(1);
  await page.route('**/cards/mozart-k545-1-red/*', route => route.abort());
  await buttons.first().click();
  await expect(page.locator('#piece-status')).toContainText('Red cards unavailable');
  await expect(page.locator('#home')).toBeVisible();
  expect(uploads).toHaveLength(1);
});

async function startSeededGroup(open,sheet) {
  await open();
  await sheet.getByText('Ready',{exact:true}).click();
  await expect(sheet).toContainText('2/5 correct');
}

async function assignCoordination(page, loseResponse = true) {
  const slot = {...makeSlot(3,'together',null,null),slug:'mozart-k545-1-orange'};
  slot.assignmentId = '77777777-7777-4777-8777-777777777777';
  slots[1] = slot;
  const store = memoryStore(), scope = {student, exerciseVersion};
  const snapshot = await store.load(scope);
  for (const [key, group] of Object.entries(snapshot.groups)) {
    if (key !== '18') Object.assign(group,{stage:'retrieve',graduated:true,graduationDay:'2026-02-01'});
  }
  Object.assign(snapshot.groups[18], {start:20,streak:2});
  store.seed(scope, snapshot);
  return coordinationDevice(page,store,scope,loseResponse);
}

async function coordinationDevice(page, store, scope, loseResponse = false) {
  const account = {expected_student:student,exercise:exerciseVersion};
  await page.route('**/rpc/student_orange_progress_v1', async route => {
    expect(route.request().postDataJSON()).toEqual(account);
    await route.fulfill({json:await store.load(scope)});
  });
  await page.route('**/rpc/apply_orange_progress_v1', async route => {
    const args = route.request().postDataJSON();
    expect(args).toEqual({...account, expected_revision:expect.any(Number), operation_id:expect.any(String),
      action:expect.any(String), performed_at:expect.any(String),
      group_first:args.action === 'ready' ? null : 18, tempo:args.action === 'ready' ? expect.any(Number) : null});
    const {expected_student,exercise,...operation} = args;
    const json = await store.apply(scope, operation);
    if (loseResponse && operation.action === 'correct' && json.outcome === 'applied') return route.abort();
    await route.fulfill({json});
  });
  await page.clock.install();
  await page.reload();
  return {store, scope, slot:slots[1], open:() => page.getByRole('button',{name:'Coordination & Continuity'}).click(),
    sheet:page.locator('#coordination')};
}

test('coordination restores tempo and chain, retries after reload and records only active time', async ({page}) => {
  const {store, scope, slot, open, sheet} = await assignCoordination(page);
  const click = name => sheet.getByRole('button',{name,exact:true}).click();
  await open();
  await expect(sheet).toContainText('50 BPM');
  await click('Home');
  await open();
  await click('Faster'); await click('Faster');
  await page.clock.fastForward(25000);
  await click('Ready');
  await expect(sheet).toContainText('Play bars 20–21 · 2/5');
  await page.clock.fastForward(3000);
  await click('Pause');
  await page.clock.fastForward(20000);
  await click('Resume');
  await expect(sheet.getByText('Correct',{exact:true})).toBeEnabled();
  await page.clock.fastForward(2000);
  await click('Correct');
  await expect(sheet).toContainText('Save unconfirmed');
  await click('Home');
  await expect.poll(() => uploads.length).toBe(1);
  expect(uploads[0]).toMatchObject({instructionId:slot.instructionId, assignmentId:slot.assignmentId, durationSeconds:5});
  await page.reload();
  await open();
  await expect(sheet).toContainText('60 BPM');
  await click('Ready');
  await expect(sheet).toContainText('Play bars 20–21 · 3/5');
  expect(store.writes.filter(op => op.action === 'correct')).toHaveLength(1);
  expect((await store.load(scope)).groups[18].streak).toBe(3);
});

test('graduation persists on the assigned button without an empty session', async ({page}) => {
  const {store,scope,open,sheet} = await assignCoordination(page);
  const snapshot = await store.load(scope);
  Object.assign(snapshot.groups[18], {stage:'retrieve', mode:'internal', pending:19, pool:[21,20],
    covered:[19,20,21], easyDays:['2026-02-01','2026-02-03','2026-02-05']});
  store.seed(scope,snapshot);
  await open();
  await sheet.getByText('Ready',{exact:true}).click();
  await expect(sheet).toContainText('Play bars 19–21');
  await sheet.getByText('Graduate',{exact:true}).click();
  await expect(sheet).toContainText('All groups graduated');
  await sheet.getByText('Home',{exact:true}).click();
  await open();
  await expect(sheet).toContainText('All groups graduated');
  expect(uploads).toHaveLength(0);
});

test('a different account cannot see an in-flight coordination response', async ({page}) => {
  const {open,sheet} = await assignCoordination(page);
  await open();
  await expect(sheet).toContainText('50 BPM');
  await page.route('**/rpc/apply_orange_progress_v1', async route => {
    await page.evaluate(() => sessionStorage.setItem('test-actor',crypto.randomUUID()));
    await route.fallback();
  });
  await sheet.getByText('Ready',{exact:true}).click();
  await expect(sheet).toBeHidden();
  await expect(sheet).toBeEmpty();
  await expect(page.locator('#pieces-section')).toBeHidden();
  expect(uploads).toHaveLength(0);
});

test('a stale device cannot apply a rating to a newer prompt', async ({page}) => {
  const {store, scope, open, sheet} = await assignCoordination(page);
  await startSeededGroup(open,sheet);
  const current = await store.load(scope);
  current.revision++;
  current.groups[18].streak = 4;
  store.seed(scope,current);
  await sheet.getByText('Correct',{exact:true}).click();
  await expect(sheet).toContainText('Progress changed');
  await sheet.getByText('Home',{exact:true}).click();
  await open();
  await expect(sheet).toContainText('Not counted: correct');
  await sheet.getByText('Dismiss notice').click();
  await expect(sheet.getByText('Dismiss notice')).toBeHidden();
  await sheet.getByText('Ready',{exact:true}).click();
  await expect(sheet).toContainText('4/5 correct');
});

test('coordination clears private Home content on a definitive expired session', async ({page}) => {
  const {open,sheet} = await assignCoordination(page);
  await open();
  await expect(sheet).toContainText('50 BPM');
  await page.route('**/rpc/apply_orange_progress_v1', route => route.fulfill({status:401,json:{}}));
  await sheet.getByText('Ready',{exact:true}).click();
  await expect(sheet).toBeHidden();
  await expect(page.locator('#pending-progress')).toBeVisible();
  await expect(page.locator('#pending-progress')).toContainText('Some changes may be unsaved');
  for (const id of ['name-display','comments-list','piece-list']) await expect(page.locator('#'+id)).toBeEmpty();
});

async function finishCoordinationRound(page) {
  const {open,store,scope,sheet} = await assignCoordination(page);
  const snapshot = await store.load(scope);
  Object.assign(snapshot.groups[18], {start:18,streak:4});
  store.seed(scope,snapshot);
  await open();
  await sheet.getByText('Ready',{exact:true}).click();
  await expect(sheet).toContainText('4/5 correct');
  await page.clock.fastForward(2500);
  await sheet.getByText('Correct',{exact:true}).click();
  await sheet.getByText('Retry save',{exact:true}).click();
  await expect(sheet).toContainText('Round complete');
  return {open,sheet};
}

test('coordination finishes one session before leaving the completion screen', async ({page}) => {
  const {open,sheet} = await finishCoordinationRound(page);
  await expect.poll(() => uploads.length).toBe(1);
  expect(uploads[0].durationSeconds).toBe(2);
  const event = uploads[0];
  const instruction = slots.find(slot => slot?.instructionId === event.instructionId);
  expect(instruction.assignmentId).toBe(event.assignmentId);
  const handSeconds = {left:0,right:0,together:0};
  handSeconds[instruction.hands] += event.durationSeconds;
  const [row] = teacherRows([{studentId:student,completedWeek:{studentTimeZone:'UTC',
    startsAt:event.clientStartedAt,endsAt:event.clientEndedAt},pieces:[{slug:instruction.slug,
    baselineStatus:'no_baseline',totalSeconds:event.durationSeconds,handSeconds}]}],[]);
  expect(row).toMatchObject({together:'<1 min',left:'0 min',right:'0 min',minutes:'<1 min'});
  await sheet.getByText('Home',{exact:true}).click();
  await open();
  await expect(sheet).toContainText('50 BPM');
  expect(uploads).toHaveLength(1);
});

async function fillAttemptStorage(page) {
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith('apartmender:attempt:')) throw new DOMException('Full','QuotaExceededError');
      set.call(this,key,value);
    };
  });
}

test('coordination retries online in memory when the attempt journal is full', async ({page}) => {
  const {open,sheet} = await assignCoordination(page);
  await fillAttemptStorage(page);
  await startSeededGroup(open,sheet);
  await page.evaluate(() => {
    window.generationCheck = new Promise(resolve => { window.completeCheck = resolve; });
  });
  await sheet.getByText('Correct',{exact:true}).click();
  await expect(sheet.getByRole('alert')).toContainText('only in this tab');
  await page.evaluate(() => {
    window.completeCheck({outcome:'generation_loaded',credentialGeneration:1});
  });
  await expect(sheet).toContainText('Save unconfirmed');
  await sheet.getByText('Home',{exact:true}).click();
  await expect(page.locator('#pending-progress')).toBeVisible();
  await open();
  await sheet.getByText('Ready',{exact:true}).click();
  await expect(sheet).toContainText('3/5 correct');
});

test('coordination rejection remains visible without blocking subsequent visits', async ({page}) => {
  const {open,sheet} = await assignCoordination(page);
  await open();
  let submissions = 0;
  await page.route('**/rpc/apply_orange_progress_v1', route => {
    submissions++;
    return route.fulfill({status:400,json:{code:'22023'}});
  });
  await sheet.getByText('Ready',{exact:true}).click();
  await expect(sheet).toContainText('Attempt rejected');
  await sheet.getByText('Home',{exact:true}).click();
  await open();
  await expect(sheet).toContainText('50 BPM');
  expect(submissions).toBe(1);
  await sheet.getByText('Dismiss notice').click();
  await expect(sheet.getByText('Dismiss notice')).toBeHidden();
  await sheet.getByText('Home',{exact:true}).click();
  await expect(page.locator('#pending-progress')).toBeHidden();
});

test('older practice HTML keeps existing slots without coordination controls', async ({page}) => {
  await assignCoordination(page);
  await page.route('**/login/practice/', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/.*id="(?:pending-progress|coordination)".*/g,'');
    await route.fulfill({response,body});
  });
  await page.reload();
  await expect(page.locator('[data-practice-piece]')).toHaveCount(2);
  await expect(page.getByRole('button',{name:/Slot 1 .*Left hand/})).toBeVisible();
});

test('portrait Resume cannot reset the coordination session cutoff', async ({page}) => {
  const {open,sheet} = await assignCoordination(page);
  await startSeededGroup(open,sheet);
  await page.clock.fastForward(2500);
  await sheet.getByText('Pause',{exact:true}).click();
  await page.setViewportSize({width:450,height:850});
  await expect.poll(() => page.evaluate(() => matchMedia('(orientation: portrait)').matches)).toBe(true);
  await page.clock.fastForward(3600000);
  await sheet.getByText('Resume',{exact:true}).evaluate(button => button.click());
  await page.clock.fastForward(23*3600000 + 5000);
  await page.setViewportSize({width:1024,height:768});
  await expect.poll(() => page.evaluate(() => matchMedia('(orientation: landscape)').matches)).toBe(true);
  await expect(sheet).toBeHidden();
  await expect.poll(() => uploads.length).toBe(1);
  expect(uploads[0].durationSeconds).toBe(2);
});

test('coordination load failure remains visible on Home', async ({page}) => {
  const {open} = await assignCoordination(page);
  await page.route('**/rpc/student_orange_progress_v1', route => route.abort());
  await open();
  await expect(page.locator('#piece-status')).toContainText('Progress unavailable');
});

test('two isolated coordination installations share the saved chain and tempo', async ({page,browser}) => {
  const first = await assignCoordination(page);
  const snapshot = await first.store.load(first.scope);
  snapshot.groups[18].streak = 1;
  first.store.seed(first.scope,snapshot);
  await first.open();
  await first.sheet.getByText('Ready',{exact:true}).click();
  await first.sheet.getByText('Correct',{exact:true}).click();
  await first.sheet.getByText('Retry save',{exact:true}).click();
  await expect(first.sheet).toContainText('2/5 correct');
  await first.sheet.getByText('Home',{exact:true}).click();
  await withSecondDevice(browser,first,async second => {
    await second.open();
    await second.sheet.getByText('Faster').click();
    await second.sheet.getByText('Faster').click();
    await second.sheet.getByText('Ready',{exact:true}).click();
    await expect(second.sheet).toContainText('Play bars 20–21 · 2/5');
    await second.sheet.getByText('Correct',{exact:true}).click();
    await expect(second.sheet).toContainText('3/5 correct');
    await second.sheet.getByText('Home',{exact:true}).click();
    await first.open();
    await expect(first.sheet).toContainText('60 BPM');
    await first.sheet.getByText('Ready',{exact:true}).click();
    await expect(first.sheet).toContainText('Play bars 20–21 · 3/5');
  });
});

async function withSecondDevice(browser, first, run) {
  const context = await browser.newContext({viewport:{width:1024,height:768}});
  try {
    const other = await context.newPage();
    await openStudent(other);
    await run(await coordinationDevice(other,first.store,first.scope));
  } finally { await context.close(); }
}

test('coordination carries an unrated internal start, pool and earned readiness to another installation', async ({page,browser}) => {
  const first = await assignCoordination(page);
  const snapshot = await first.store.load(first.scope);
  Object.assign(snapshot.groups[18], {stage:'retrieve', mode:'internal', pending:null, pool:[20,21,19],
    covered:[19,21], easyDays:['2026-02-01','2026-02-03','2026-02-05']});
  first.store.seed(first.scope,snapshot);
  await first.open();
  await first.sheet.getByText('Ready',{exact:true}).click();
  await expect(first.sheet).toContainText('Play bars 20–21');
  await first.sheet.getByText('Home',{exact:true}).click();
  await withSecondDevice(browser,first,async second => {
    await second.open();
    await second.sheet.getByText('Ready',{exact:true}).click();
    await expect(second.sheet).toContainText('Play bars 20–21');
    await expect(second.sheet.getByText('Graduate',{exact:true})).toBeHidden();
    await second.sheet.getByText('Easy',{exact:true}).click();
    await expect(second.sheet).toContainText('Round complete');
    expect((await first.store.load(first.scope)).groups[18].pool).toEqual([21,19]);
    await first.open();
    await first.sheet.getByText('Ready',{exact:true}).click();
    await expect(first.sheet).toContainText('Play bars 18–21');
    await expect(first.sheet.getByText('Graduate',{exact:true})).toBeVisible();
  });

});

test('logout removes the coordination retry notice before navigation', async ({page}) => {
  const {open,sheet} = await assignCoordination(page);
  await open();
  await sheet.getByText('Ready',{exact:true}).click();
  await sheet.getByText('Correct',{exact:true}).click();
  await expect(sheet).toContainText('Save unconfirmed');
  await sheet.getByText('Home',{exact:true}).click();
  await expect(page.locator('#pending-progress')).toBeVisible();
  await page.route('**/login/', route => route.abort());
  expect(await page.evaluate(() => {
    document.querySelector('#logout').click();
    const notice = document.querySelector('#pending-progress');
    return [notice.hidden,notice.textContent];
  })).toEqual([true,'']);
});

for (const disabled of [true,false]) test('coordination denial rechecks access with disabled='+disabled, async ({page}) => {
  const {open,sheet} = await assignCoordination(page);
  await page.route('**/rpc/student_orange_progress_v1', async route => {
    slots[1] = null;
    if (disabled) await page.route('**/rpc/student_practice_slots_v1', next => next.fulfill({status:403,json:{code:'42501'}}));
    await route.fulfill({status:403,json:{code:'42501'}});
  });
  await open();
  await expect(sheet).toBeHidden();
  await expect(page.locator('[data-practice-piece]')).toHaveCount(disabled ? 0 : 2);
  if (disabled) await expect(page.locator('#name-display')).toBeEmpty();
  else await expect(page.locator('#piece-status')).toContainText('assignments changed');
});

test('coordination releases a failed claim and Ready can retry in the same visit', async ({page}) => {
  const {open,sheet} = await assignCoordination(page);
  await open();
  await page.evaluate(id => new Promise(resolve => {
    window.lockDone = navigator.locks.request('apartmender-practice:'+id, () =>
      new Promise(release => { window.unlock = release; resolve(); }));
  }), student);
  await sheet.getByText('Ready',{exact:true}).click();
  await expect(sheet).toContainText('Practice could not start');
  await page.evaluate(() => { window.unlock(); return window.lockDone; });
  await sheet.getByText('Ready',{exact:true}).click();
  await expect(sheet).toContainText('2/5 correct');
});

async function peerDenial(page,status='hard_revoked') {
  await page.evaluate(({id,status}) => {
    window.peer = new BroadcastChannel('apartmender-practice-access:'+id);
    window.peer.postMessage({status});
  },{id:student,status});
}

test('legacy coordination access notices hide both Practice tabs without deleting unverified newer attempts', async ({page,context}) => {
  const peerTab = await context.newPage();
  await openStudent(peerTab);
  const key = 'apartmender:attempt:'+student+':1:pending:1';
  await page.evaluate(key => localStorage.setItem(key,'{}'),key);
  await peerDenial(peerTab);
  await expect(page.locator('#pieces-section')).toBeHidden();
  await expect(peerTab.locator('#pieces-section')).toBeHidden();
  expect(await page.evaluate(key => localStorage.getItem(key),key)).toBe('{}');
  await peerTab.close();
});

test('coordination access notices hide Practice and Weekly Summary without deleting unverified newer attempts', async ({page,context}) => {
  const summary = await context.newPage();
  await openStudent(summary);
  await summary.goto(site.origin+'/login/practice/weekly-summary/');
  await expect(summary.locator('#summary-status')).not.toHaveText('Loading summary…');
  const key = 'apartmender:attempt:'+student+':1:pending:1';
  await page.evaluate(key => localStorage.setItem(key,'{}'),key);
  await peerDenial(summary);
  await expect(page.locator('#pieces-section')).toBeHidden();
  await expect(summary.locator('#summary-status')).toContainText('cannot view');
  expect(await page.evaluate(key => localStorage.getItem(key),key)).toBe('{}');
  await summary.close();
});

for (const outcome of ['hard_revoked','missing_identity','account_denied','disabled','password_change_required']) {
  test('coordination cleanup on '+outcome+' preserves recovered attempts during a stalled generation check', async ({page}) => {
    const definitive = ['hard_revoked','missing_identity'].includes(outcome);
    await seedBothQueues(page);
    const prefix = 'apartmender:attempt:'+student+':';
    await page.evaluate(prefix => {
      for (const n of [1,2]) localStorage.setItem(prefix+n+':pending:1','{}');
      window.generationCheck = new Promise(resolve => { window.completeCheck = resolve; });
    },prefix);
    await page.route(/\/rpc\/student_ingest_practice_session_v[12]$/, route => {
      const version = route.request().postDataJSON().payload.eventVersion;
      return outcome === 'account_denied' ? route.fulfill({status:403,json:{code:'42501'}})
        : route.fulfill({json:{contractVersion:version,outcome}});
    });
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.locator('#pieces-section')).toBeHidden();
    await expect.poll(() => page.evaluate(prefix => [1,2].map(n => localStorage.getItem(prefix+n+':pending:1')),prefix))
      .toEqual([definitive ? null : '{}','{}']);
    await page.evaluate(() => window.completeCheck({outcome:'generation_loaded',credentialGeneration:2}));
  });
}

for (const persistent of [false,true]) test('coordination peer denial hides Red and releases timing after write failure, persistent='+persistent, async ({page}) => {
  slots = [redSlot(),null,null];
  await page.clock.install();
  await page.reload();
  await redExerciseButton(page).click();
  await expect(page.locator('#card-meta')).toContainText('m. 10');
  await page.clock.fastForward(5000);
  await page.evaluate(persistent => {
    const put = IDBObjectStore.prototype.put;
    window.writeAttempts = 0;
    IDBObjectStore.prototype.put = function(...args) {
      if (++window.writeAttempts === 1 || persistent) throw Error('unavailable');
      return put.apply(this,args);
    };
  },persistent);
  await peerDenial(page,'account_denied');
  await expect(page.locator('#practice')).toBeHidden();
  await expect(page.locator('#name-display')).toBeEmpty();
  await expect(page.locator('#sync-status')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>window.writeAttempts)).toBeGreaterThanOrEqual(2);
  await expect.poll(()=>page.evaluate(id=>navigator.locks.request('apartmender-practice:'+id,
    {ifAvailable:true},lock=>!!lock),student)).toBe(true);
  if (persistent) await expect(page.locator('#sync-status')).toContainText('Practice time could not be saved');
  else {
    await page.reload();
    await expect.poll(()=>uploads.length).toBe(1);
    expect(uploads[0].durationSeconds).toBe(5);
  }
});

test('a legacy peer revocation saves the live Red timer and releases ownership', async ({page}) => {
  const peer = await page.context().newPage();
  await openStudent(peer);
  const red = redSlot();
  slots = [red,null,null];
  await page.clock.install();
  await page.reload();
  await redExerciseButton(page).click();
  await expect(page.locator('#card-meta')).toContainText('m. 10');
  await page.clock.fastForward(5000);
  await peerDenial(page);
  await expect(page.locator('#practice')).toBeHidden();
  await peer.reload();
  await expect.poll(() => uploads.length).toBe(1);
  expect(uploads[0]).toMatchObject({instructionId:red.instructionId,durationSeconds:5});
  await redExerciseButton(peer).click();
  await expect(peer.locator('#card-meta')).toContainText('m. 10');
  expect(uploads).toHaveLength(1);
  await peer.close();
});

test('coordination keeps Home and score hidden while checking a denied rating', async ({page}) => {
  const {open,sheet} = await assignCoordination(page);
  await startSeededGroup(open,sheet);
  const {held,release} = delayedResponse(page);
  await page.route('**/rpc/apply_orange_progress_v1', route => route.fulfill({status:403,json:{code:'42501'}}));
  await page.route('**/rpc/student_practice_slots_v1', async route => {
    await held;
    await route.fulfill({status:403,json:{code:'42501'}});
  });
  try {
    const checking = page.waitForRequest('**/rpc/student_practice_slots_v1');
    await sheet.getByText('Correct',{exact:true}).click();
    await checking;
    await expect(sheet).toBeHidden();
    await expect(page.locator('#home')).toBeHidden();
  } finally { release(); }
  await expect(page.locator('#home')).toBeVisible();
  await expect(page.locator('#name-display')).toBeEmpty();
});

test('coordination requires acknowledgement before recovery discards a memory-only attempt', async ({page}) => {
  const {open,sheet} = await assignCoordination(page);
  await startSeededGroup(open,sheet);
  await fillAttemptStorage(page);
  await page.evaluate(() => {
    window.generationCheck = {outcome:'password_completion_required'};
  });
  await sheet.getByText('Correct',{exact:true}).click();
  await expect(page.locator('#pending-progress')).toContainText('Some changes may be unsaved');
  await expect(page.locator('#name-display')).toBeEmpty();
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(site.origin+'/login/practice/');
  await page.route(site.origin+'/login/',route=>route.fulfill({contentType:'text/html',body:'<main>Login</main>'}));
  await page.getByRole('link',{name:'Discard unsaved progress and continue'}).click();
  await expect(page).toHaveURL(site.origin+'/login/');
});

async function useMemoryTiming(page) {
  await page.addInitScript(() => Object.defineProperty(navigator,'locks',{value:undefined}));
}

test('coordination reports a memory-only time upload failure on completion and clears it after retry', async ({page}) => {
  await useMemoryTiming(page);
  holdUploads = true;
  const {sheet} = await finishCoordinationRound(page);
  await expect(sheet.getByRole('alert')).toContainText('Practice time is unsaved');
  holdUploads = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => uploads.length).toBe(2);
  expect(uploads[1]).toEqual(uploads[0]);
  await expect(sheet.getByRole('alert')).toBeHidden();
});

async function cancelDeparture(page,selector) {
  let asked = false;
  page.once('dialog',async dialog => { asked = dialog.type() === 'confirm'; await dialog.dismiss(); });
  await page.locator(selector).click();
  expect(asked).toBe(true);
  await expect(page).toHaveURL(site.origin+'/login/practice/');
}

test('coordination retains an unsent rating when Weekly Summary navigation is cancelled', async ({page}) => {
  const {open,sheet} = await assignCoordination(page,false);
  await startSeededGroup(open,sheet);
  await fillAttemptStorage(page);
  await page.route('**/rpc/apply_orange_progress_v1',route => route.abort(),{times:1});
  await sheet.getByText('Correct',{exact:true}).click();
  await expect(sheet).toContainText('Save unconfirmed');
  await sheet.getByText('Home',{exact:true}).click();
  await cancelDeparture(page,'#weekly-summary-link');
  await open();
  await sheet.getByText('Ready',{exact:true}).click(); await expect(sheet).toContainText('3/5 correct');
});

for (const expired of [false,true]) test('coordination protects pending timing on Home with expired='+expired, async ({page}) => {
  await useMemoryTiming(page);
  const {open,sheet} = await assignCoordination(page,false);
  const {held,release} = delayedResponse(page);
  await page.route('**/rpc/student_ingest_practice_session_v2', async route => {
    if (expired) return route.fulfill({status:401,json:{}});
    await held;
    await route.fallback();
  });
  await startSeededGroup(open,sheet);
  await page.clock.fastForward(2500);
  await sheet.getByText('Home',{exact:true}).click();
  try {
    const status = page.locator(expired ? '#pending-progress' : '#sync-status');
    await expect(status).toBeVisible();
    await expect(status).toContainText('Practice time is unsaved');
    await cancelDeparture(page,expired ? '#logout' : '#weekly-summary-link');
  } finally { release(); }
  if (!expired) await expect(page.locator('#sync-status')).not.toContainText('unsaved');
});

test('coordination waits for memory-only timing before recovery when ratings are durable', async ({page}) => {
  await useMemoryTiming(page);
  const {open,sheet} = await assignCoordination(page,false);
  await startSeededGroup(open,sheet);
  await page.clock.fastForward(3000);
  await page.evaluate(() => { window.generationCheck = {outcome:'password_completion_required'}; });
  await page.route(site.origin+'/login/',route=>route.fulfill({contentType:'text/html',body:'<main>Login</main>'}));
  await sheet.getByText('Correct',{exact:true}).click();
  await expect(page.locator('#pending-progress')).toContainText('Practice time is unsaved',{timeout:2000});
  await expect(page.getByRole('link',{name:'Discard unsaved progress and continue'})).toBeVisible();
  await expect(page).toHaveURL(site.origin+'/login/practice/');
  expect(uploads).toHaveLength(0);
});

test('coordination Home cancels a stalled Ready check without opening a late recorder', async ({page}) => {
  const {open,sheet} = await assignCoordination(page,false);
  await open();
  const {held,release} = delayedResponse(page);
  await page.route('**/rpc/student_practice_slots_v1',async route => {
    await held;
    await route.fallback();
  },{times:1});
  const checking = page.waitForRequest('**/rpc/student_practice_slots_v1');
  await sheet.getByText('Ready',{exact:true}).click();
  await checking;
  try {
    await sheet.getByText('Home',{exact:true}).click();
    await expect(page.locator('#home')).toBeVisible();
    expect(await page.evaluate(()=>window.cancelledReads)).toContain('student_practice_slots_v1');
  } finally { release(); }
  await startSeededGroup(open,sheet);
  expect(uploads).toHaveLength(0);
});

test('coordination shows a rejected timing event on the completed sheet', async ({page}) => {
  await page.route('**/rpc/student_ingest_practice_session_v2', route =>
    route.fulfill({json:{contractVersion:2,outcome:'invalid_event'}}));
  const {sheet} = await finishCoordinationRound(page);
  await expect(sheet.getByRole('alert')).toContainText('Practice Session was rejected');
  await sheet.getByText('Home',{exact:true}).click();
  await expect(page.locator('#sync-status')).toContainText('Practice Session was rejected');
});

test('coordination can cancel the first generation read and immediately start Red', async ({page}) => {
  const {open,sheet} = await assignCoordination(page,false);
  const red = redSlot();
  slots[0] = red;
  await page.reload();
  await expect(redExerciseButton(page)).toBeVisible();
  const {held,release} = delayedResponse(page);
  await page.route('**/rpc/student_practice_generation_v1',async route => {
    await held;
    await route.fulfill({status:401,json:{}});
  },{times:1});
  try {
    const checking = page.waitForRequest('**/rpc/student_practice_generation_v1');
    await open();
    await checking;
    await sheet.getByText('Home',{exact:true}).click();
    expect(await page.evaluate(()=>window.cancelledReads)).toContain('student_practice_generation_v1');
    await page.evaluate(()=>{window.testToken='replacement';});
    await redExerciseButton(page).click();
    await expect(page.locator('#card-meta')).toContainText('m. 10');
  } finally { release(); }
  await expect(sheet).toBeHidden();
  await expect(page.locator('#card-meta')).toContainText('m. 10');
});

test('coordination denial can be cancelled with a memory-only rating and a stalled slot read', async ({page}) => {
  const {open,sheet} = await assignCoordination(page,false);
  await startSeededGroup(open,sheet);
  await fillAttemptStorage(page);
  const {held,release} = delayedResponse(page);
  await page.route('**/rpc/apply_orange_progress_v1', route => route.fulfill({status:403,json:{code:'42501'}}));
  await page.route('**/rpc/student_practice_slots_v1', async route => { await held; await route.fallback(); });
  try {
    await sheet.getByText('Correct',{exact:true}).click();
    await expect(page.getByText(/Checking access. Unsaved practice/)).toBeVisible();
    await expect(sheet).toBeHidden();
    await expect(page.locator('#home')).toBeHidden();
    await page.getByRole('button',{name:'Stop checking'}).click();
    await expect(page.locator('#pending-progress')).toBeVisible();
    await expect(page.locator('#logout')).toBeVisible();
  } finally { release(); }
  await expect(page.locator('#name-display')).toBeEmpty();
  await expect(page.locator('#pieces-section')).toBeHidden();
});

for (const exit of ['cancel','expiry','checkpoint']) test('coordination masks private content during an uncertain 401 on '+exit, async ({page}) => {
  const {open,sheet} = await assignCoordination(page,false);
  await startSeededGroup(open,sheet);
  if (exit === 'checkpoint') await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(...args) {
      IDBObjectStore.prototype.put = put;
      const tx = this.transaction;
      window.failCheckpoint = tx.onabort;
      tx.onabort = tx.onerror = null;
      tx.abort();
    };
  });
  await page.route('**/rpc/apply_orange_progress_v1',async route => {
    await page.evaluate(() => { window.heldAuth = new Promise(resolve => { window.releaseAuth = resolve; }); });
    await route.fulfill({status:401,json:{}});
  });
  await sheet.getByText('Correct',{exact:true}).click();
  await expect(page.getByText(/Checking access. Unsaved practice/)).toBeVisible();
  await expect(sheet).toBeHidden();
  await expect(page.locator('#home')).toBeHidden();
  if (exit === 'cancel') await page.getByText('Stop checking').click();
  if (exit === 'checkpoint') await page.evaluate(()=>window.failCheckpoint());
  if (exit === 'expiry') {
    await page.setViewportSize({width:450,height:850});
    await expect(sheet).toContainText('Rotate to landscape');
    await page.clock.fastForward(86401000);
  }
  await expect(page.locator('#pending-progress')).toBeVisible();
  await expect(page.locator('#name-display')).toBeEmpty();
  await page.evaluate(id => window.releaseAuth({data:{session:{user:{id},access_token:'fixture-token'}}}),student);
  await expect(page.locator('#pieces-section')).toBeHidden();
});

test('coordination loading retains the unsaved time warning while offline', async ({page}) => {
  await useMemoryTiming(page);
  holdUploads = true;
  const {open,sheet} = await finishCoordinationRound(page);
  await expect(sheet.getByRole('alert')).toContainText('Practice time is unsaved');
  await sheet.getByText('Home',{exact:true}).click();
  await page.evaluate(() => { window.generationCheck = new Promise(() => {}); });
  await open();
  await expect(sheet).toContainText('Unsaved practice');
  await sheet.getByText('Home',{exact:true}).click();
  await expect(page.locator('#sync-status')).toContainText('Practice time is unsaved');
});

test('coordination preserves the final prompt during a portrait interruption', async ({page}) => {
  const {open,sheet} = await assignCoordination(page,false);
  await startSeededGroup(open,sheet);
  await page.clock.fastForward(120100);
  await expect(sheet).toContainText('Final rating');
  await page.setViewportSize({width:450,height:850});
  await expect(sheet).toContainText('Rotate to landscape');
  await expect(sheet.getByText('Correct',{exact:true})).toBeHidden();
  await expect(sheet.getByText('Finish group without rating')).toBeHidden();
  await page.setViewportSize({width:1024,height:768});
  await expect(sheet).not.toContainText('Rotate to landscape');
  await sheet.getByText('Resume',{exact:true}).click();
  await expect(sheet).toContainText('Final rating');
  await sheet.getByText('Correct',{exact:true}).click();
  await expect(sheet).toContainText('Round complete');
});

for (const check of ['slots','generation']) for (const status of [401,403]) test('coordination blocks '+check+' '+status+' before a stalled identity lookup', async ({page}) => {
  const {open,sheet} = await assignCoordination(page,false);
  if (check === 'slots') await open();
  else await startSeededGroup(open,sheet);
  await page.route('**/rpc/student_practice_'+check+'_v1',async route => {
    await page.evaluate(() => { window.heldAuth = new Promise(() => {}); });
    await route.fulfill({status,json:status === 403 ? {code:'42501'} : {}});
  });
  await sheet.getByText(check === 'slots' ? 'Ready' : 'Correct',{exact:true}).click();
  await expect(sheet).toBeHidden();
  await expect(page.locator('#name-display')).toBeEmpty();
  await expect(page.locator('#sync-status')).toBeVisible();
  await expect(page.locator('#sync-status')).toContainText('Sign in again');
  if (check === 'generation') await expect(page.locator('#pending-progress')).toBeVisible();
});

for (const status of [400,403,503]) test('coordination preserves the replacement response '+status,async ({page}) => {
  const {open,sheet} = await assignCoordination(page,false);
  await startSeededGroup(open,sheet);
  let requests = 0;
  await page.route('**/rpc/apply_orange_progress_v1',async route => {
    if (++requests === 1) {
      await page.evaluate(() => { window.testToken = 'replacement'; });
      return route.fulfill({status:401,json:{}});
    }
    expect(route.request().headers().authorization).toBe('Bearer replacement');
    if (status === 403) slots[1] = null;
    await route.fulfill({status,json:{code:status === 400 ? '22023' : status === 403 ? '42501' : '503'}});
  });
  await sheet.getByText('Correct',{exact:true}).click();
  if (status === 403) {
    await expect(page.locator('#piece-status')).toContainText('assignments changed');
    await expect(page.locator('#pending-progress')).toContainText('stored on this device');
    await expect(page.locator('#pending-progress')).toContainText('assigned and available again');
  } else {
    await expect(sheet).toContainText(status === 400 ? 'Attempt rejected' : 'Save unconfirmed');
    await sheet.getByText('Home',{exact:true}).click();
  }
  await expect(page.locator('#pieces-section')).toBeVisible();
  expect(requests).toBe(2);
});

test('coordination Ready waits for a rating queued in another tab after setup',async ({page}) => {
  const {open,sheet,scope,store} = await assignCoordination(page,false);
  await open();
  await expect(sheet.getByText('Ready',{exact:true})).toBeVisible();
  await page.evaluate(async ({student,exerciseVersion}) => {
    const {attemptJournal} = await import('/login/practice/coordination/attempts.js');
    attemptJournal(student,1).save(exerciseVersion,{operation_id:crypto.randomUUID(),expected_revision:0,
      performed_at:new Date().toISOString(),action:'correct',group_first:18,tempo:null});
  },scope);
  await sheet.getByText('Ready',{exact:true}).click();
  await expect(sheet).toContainText('Pending progress from another tab');
  expect(store.writes).toHaveLength(0);
  await sheet.getByText('Home',{exact:true}).click();
  await open();
  await sheet.getByText('Ready',{exact:true}).click();
  await expect(sheet).toContainText('3/5 correct');
  expect(store.writes.map(write=>write.action)).toEqual(['correct','ready','open']);
});

test('coordination shows the uncounted rating even when the score fails to load',async ({page}) => {
  const {open,sheet} = await assignCoordination(page,false);
  await startSeededGroup(open,sheet);
  await page.route('**/rpc/apply_orange_progress_v1',route=>route.fulfill({status:400,json:{code:'22023'}}));
  await sheet.getByText('Correct',{exact:true}).click();
  await expect(sheet).toContainText('Attempt rejected');
  await sheet.getByText('Home',{exact:true}).click();
  await page.route('**/mozart-k545-1-orange/views.json',route=>route.abort());
  await open();
  await expect(sheet).toContainText('Score unavailable');
  await expect(sheet).toContainText('Not counted: correct');
  await sheet.getByText('Dismiss notice').click();
  await expect(sheet).toContainText('Score unavailable');
  await expect(sheet).not.toContainText('Not counted');
});

test('coordination revocation clears the pending rating despite a stalled slot recheck',async ({page}) => {
  const {open,sheet} = await assignCoordination(page,false);
  await startSeededGroup(open,sheet);
  await page.clock.fastForward(3000);
  const {held,release} = delayedResponse(page);
  await page.route('**/rpc/apply_orange_progress_v1',route=>route.fulfill({status:403,json:{code:'42501'}}));
  await page.route('**/rpc/student_practice_slots_v1',async route=>{ await held; await route.fallback(); });
  await page.route('**/rpc/student_ingest_practice_session_v2',route=>route.fulfill({json:{contractVersion:2,outcome:'hard_revoked'}}));
  try {
    const checking = page.waitForRequest('**/rpc/student_practice_slots_v1');
    await sheet.getByText('Correct',{exact:true}).click();
    await checking;
    await expect(page.locator('#name-display')).toBeEmpty();
    await expect.poll(()=>page.evaluate(id=>Object.keys(localStorage)
      .filter(key=>key.startsWith('apartmender:attempt:'+id+':')),student)).toEqual([]);
    await expect(page.getByText('Stop checking')).toBeHidden();
  } finally { release(); }
});

test('cached Student entry cannot open Coordination as an ordinary deck', async ({page}) => {
  slots[0] = redSlot();
  await assignCoordination(page,false);
  // The previous entry resolves every matching PNG deck from pieces.json.
  // Simulate that reader with the real assignment response and catalog.
  const resolved = await page.evaluate(async () => {
    const {slots} = await (await fetch('/rpc/student_practice_slots_v1',{method:'POST',body:'{}'})).json();
    const pieces = await (await fetch('/pieces.json')).json();
    return slots.map(slot => pieces.find(piece => piece.id === slot.slug && piece.cards.length)?.id ?? null);
  });
  expect(resolved).toEqual(['mozart-k545-1-red',null,slug]);
  await expect(page.getByRole('button',{name:'Coordination & Continuity'})).toBeVisible();
});

for (const fault of ['missing','wrong edition','wrong slug']) {
  test('Coordination supplement '+fault+' leaves Red and slot three available', async ({page}) => {
    slots[0] = redSlot();
    await page.route('**/coordination-v1.json',async route => {
      if (fault === 'missing') return route.abort();
      const [piece] = await (await route.fetch()).json();
      if (fault === 'wrong edition') piece.version = 'sha256:' + '0'.repeat(64);
      else piece.id = slug;
      await route.fulfill({json:[piece]});
    });
    await assignCoordination(page,false);
    await expect(page.locator('[data-practice-piece]')).toHaveText(['Coordination',/Slot 3/]);
    await redExerciseButton(page).click();
    await expect(page.locator('#card-meta')).toContainText('m. 10');
  });
}

test('Weekly Summary resolves historical Coordination titles from the supplement', async ({page}) => {
  await page.route('**/rpc/student_weekly_summary_v1',route => route.fulfill({json:{
    contractVersion:1,outcome:'summary',asOf:'2026-12-29T12:00:00Z',
    week:{studentTimeZone:'UTC',isoWeekNumber:53,isoWeekYear:2026},
    pieces:[{slug:'mozart-k545-1-orange',currentPosition:null,totalSeconds:60}],days:[],totalSeconds:60,
  }}));
  await page.goto(site.origin+'/login/practice/weekly-summary/');
  await expect(page.locator('#historical-table')).toContainText('Coordination & Continuity');
});

test('Student Home pairs the two Coordination accents and keeps the ordinary slot neutral', async ({page}) => {
  slots[0] = redSlot();
  await assignCoordination(page,false);
  const buttons = page.locator('[data-practice-piece]');
  await expect(buttons).toHaveText(['Coordination','Coordination & Continuity',/Slot 3/]);
  const accents = ['rgb(255, 137, 130)', 'rgb(255, 171, 102)'];
  for (const [index,color] of accents.entries()) {
    await expect(buttons.nth(index)).toHaveCSS('color',color);
    await expect(buttons.nth(index)).toHaveCSS('border-inline-start-color',color);
    await expect(buttons.nth(index)).toHaveCSS('border-inline-start-width','4px');
  }
  await expect(buttons.last()).toHaveCSS('border-inline-start-width','1px');
});

async function materialSummary(page) {
  await page.route('**/rpc/student_weekly_summary_v1',route => route.fulfill({json:{
    contractVersion:1,outcome:'summary',asOf:'2026-12-29T12:00:00Z',
    week:{studentTimeZone:'UTC',isoWeekNumber:53,isoWeekYear:2026,startLocalDate:'2026-12-28',
      startsAt:'2026-12-28T00:00:00Z',endsAt:'2027-01-04T00:00:00Z'},
    pieces:slots.flatMap((slot,i)=>slot ? [{slug:slot.slug,currentPosition:i+1,totalSeconds:0}] : []),
    days:Array.from({length:7},(_,i)=>{
      const start = new Date(Date.UTC(2026,11,28+i)).toISOString();
      return {localDate:start.slice(0,10),startsAt:start,endsAt:new Date(Date.UTC(2026,11,29+i)).toISOString(),
        totalSeconds:0,pieceSeconds:slots.filter(Boolean).map(({slug})=>({slug,seconds:0}))};
    }),totalSeconds:0,
  }}));
}

async function assignMaterial(page, time) {
  await materialSummary(page);
  slots[2] = {...makeSlot(2,'together',null,null),slug:'mozart-k545-1-new-material',
    assignmentId:'55555555-5555-4555-8555-555555555555'};
  await page.clock.install({time});
  await page.reload();
  const root = page.locator('#material');
  const open = () => page.getByRole('button',{name:'New Material',exact:true}).click();
  const click = name => root.getByRole('button',{name}).click();
  return {root,open,click};
}

test('New Material chooser persists independent direction and excludes browsing and pauses', async ({page}) => {
  await page.addInitScript(() => {
    window.locks = [];
    Object.defineProperty(navigator,'wakeLock',{value:{request:async type=>{
      window.locks.push(type);
      return {addEventListener(){},release(){window.locks.push('released')}};
    }}});
  });
  const {root,open,click} = await assignMaterial(page);
  const legacyIds = await page.evaluate(async () => {
    const {loadAssignedCatalog} = await import('/login/assigned-catalog.js');
    return (await loadAssignedCatalog()).map(piece => piece.id);
  });
  expect(legacyIds).toContain('mozart-k545-1-orange');
  expect(legacyIds).not.toContain('mozart-k545-1-new-material');
  await open();
  await root.getByLabel('Bars 46–49 direction').selectOption('backward');
  await click('Back');
  await page.reload();
  await open();
  await expect(root.getByLabel('Bars 46–49 direction')).toHaveValue('backward');
  await expect(root.getByLabel('Bars 50–53 direction')).toHaveValue('forward');
  await click(/Bars 46/);
  await expect(root.getByRole('img')).toHaveAccessibleName('Bar 49');
  for (const n of [48,47,46]) {
    await click('Next bar');
    await expect(root.getByRole('img')).toHaveAccessibleName('Bar '+n);
  }
  await expect(root.getByRole('button',{name:'Next bar'})).toBeDisabled();
  await root.locator('.material-cards').evaluate(strip=>strip.scrollTo(0,0));
  await expect(root.getByRole('img')).toHaveAccessibleName('Bar 49');
  await page.clock.fastForward(8000);
  await click('Home');
  await open();
  await expect(root).toContainText('0 of 3');
  expect(uploads).toHaveLength(0);
  await click(/Bars 50/);
  await expect(root.getByRole('img')).toHaveAccessibleName('Bar 50');
  await click('Start');
  await expect(root).toContainText('Pause');
  await page.clock.fastForward(4000);
  await click('Pause');
  await page.clock.fastForward(10000);
  await click('Resume');
  await expect(root).toContainText('Pause');
  await page.clock.fastForward(3000);
  await click('Finish visit');
  await expect.poll(()=>uploads.length).toBe(1);
  expect(uploads[0]).toMatchObject({durationSeconds:7,instructionId:slots[2].instructionId});
  expect(await page.evaluate(()=>window.locks)).toEqual(['screen','released','screen','released']);
  await open();
  await expect(root.getByRole('button',{name:/Bars 50/})).toContainText('1 of 3');
  await expect(root.getByRole('button',{name:/Bars 46/})).toContainText('0 of 3');
});

test('New Material caps time, pauses in portrait and Home saves without completion',async ({page})=>{
  const {root,open,click} = await assignMaterial(page);
  for (const end of ['Home','timer']) {
    await open();
    await expect(root.getByRole('button',{name:/Bars 46/})).toContainText('0 of 3');
    await click(/Bars 46/);
    await click('Start');
    await expect(root).toContainText('Pause');
    if (end === 'Home') {
      await page.clock.fastForward(5000);
      await page.setViewportSize({width:400,height:800});
      await expect(root).toContainText('Resume');
      await page.clock.fastForward(5000);
      await click('Home');
      await page.setViewportSize({width:1024,height:768});
    } else await page.clock.fastForward(310000);
    await expect(root).toBeHidden();
  }
  await expect.poll(()=>uploads.map(x=>x.durationSeconds)).toEqual([5,300]);
  await open();
  await expect(root).toContainText('1 of 3');
});

test('New Material rests and retires independently and handles a missing supplement', async ({page})=>{
  const {root,open} = await assignMaterial(page);
  await page.evaluate(({student,id})=>{
    const key = 'apartmender.material.v1.'+student+'.1.'+id+'.';
    const now = new Date();
    const date = Math.floor(now.getTime()/86400000)-1;
    localStorage.setItem(key+'50', JSON.stringify({day:3,date,visits:2}));
    localStorage.setItem(key+'46', JSON.stringify({day:9,date,visits:1}));
  },{student,id:slots[2].instructionId});
  await open();
  await expect(root.getByRole('heading').last()).toHaveText('To be classified');
  await expect(root.locator('section button').first()).toContainText('Rest · Day 5 tomorrow');
  await expect(root.locator('section button:disabled')).toHaveCount(2);
  await page.route('**/new-material-v1.json',r=>r.abort());
  await page.reload();
  await expect(page.locator('[data-practice-piece]')).toHaveCount(1);
  await expect(page.getByRole('button',{name:'New Material'})).toHaveCount(0);
});

test('New Material verifies the other passage too before starting', async ({page})=>{
  const {root,open,click} = await assignMaterial(page);
  await page.route('**/cards/mozart-k545-1-new-material/*-m53-*',r=>r.fulfill({body:'broken'}));
  await open();
  await click(/Bars 46/);
  await expect(root).toBeHidden();
  await expect(page.locator('#piece-status')).toContainText('New Material unavailable');
  expect(uploads).toHaveLength(0);
});

test('New Material overnight completion follows the Student date and actual timer end',async ({page})=>{
  const {open,click,root} = await assignMaterial(page,new Date('2026-12-20T23:54:45Z'));
  await open();
  await click(/Bars 46/);
  await click('Start');
  await expect(root).toContainText('Pause');
  await page.clock.fastForward(325000);
  await open();
  await expect(root.getByRole('button',{name:/Bars 46/})).toContainText('Day 2');
  await page.clock.setSystemTime(new Date('2026-12-21T23:59:50Z'));
  await click(/Bars 50/);
  await click('Start');
  await expect(root).toContainText('Pause');
  await page.clock.fastForward(20000);
  await click('Finish visit');
  await open();
  await expect(root.getByRole('button',{name:/Bars 50/})).toContainText('Day 1 of 9 · 1 of 3');
});

test('New Material cannot resume on a rest day',async ({page})=>{
  const {open,click,root} = await assignMaterial(page,new Date('2026-12-20T23:59:40Z'));
  await page.evaluate(({student,id})=>{
    localStorage.setItem('apartmender.material.v1.'+student+'.1.'+id+'.46',
      JSON.stringify({day:3,date:Math.floor(Date.now()/86400000),visits:1}));
  },{student,id:slots[2].instructionId});
  await open();
  await click(/Bars 46/);
  await click('Start');
  await expect(root).toContainText('Pause');
  await page.clock.fastForward(5000);
  await click('Pause');
  await page.clock.fastForward(25000);
  await click('Resume');
  await expect(root).toBeHidden();
  await expect.poll(()=>uploads.map(x=>x.durationSeconds)).toEqual([5]);
  await open();
  await expect(root.getByRole('button',{name:/Bars 46/})).toBeDisabled();
});

test('New Material keeps an unsaved timing warning through the chooser until retry',async ({page})=>{
  await useMemoryTiming(page);
  holdUploads = true;
  const {open,click,root} = await assignMaterial(page);
  await open();
  await click(/Bars 46/);
  await click('Start');
  await expect(root).toContainText('Pause');
  await page.clock.fastForward(5000);
  await click('Finish visit');
  await expect.poll(()=>uploads.length).toBe(1);
  await open();
  await expect(root).toContainText('Practice time is unsaved');
  await click(/Bars 50/);
  await expect(root).toContainText('Practice time is unsaved');
  holdUploads = false;
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect.poll(()=>uploads.length).toBe(2);
  await expect(root).not.toContainText('Practice time is unsaved');
});

for (const outcome of ['hard_revoked','disabled','account_denied']) test('Weekly Summary '+outcome+' stops New Material in another tab without clearing newer progress',async ({page,context})=>{
  const summary = await context.newPage();
  await openStudent(summary);
  // A pre-Orange recorder only passed the status, omitting the rejected generation.
  await summary.route('**/session-recorder.js?passages=1',async route=>{
    const response = await route.fetch();
    const body = (await response.text()).replace('onStatus(outcome.outcome, queued.event.credentialGeneration)', 'onStatus(outcome.outcome)');
    await route.fulfill({response,body});
  });
  const {root,open,click} = await assignMaterial(page);
  await open();
  await root.getByLabel('Bars 46–49 direction').selectOption('backward');
  await click(/Bars 46/);
  await click('Start');
  await expect(root).toContainText('Pause');
  const key = 'apartmender.material.v1.'+student+'.';
  await page.evaluate(key=>localStorage.setItem(key+'2.zone','UTC'),key);
  await seedBothQueues(page);
  if (outcome === 'account_denied') {
    await summary.route('**/rpc/student_weekly_summary_v1',route=>route.fulfill({status:403,json:{code:'42501'}}));
  } else await materialSummary(summary);
  await summary.route(/\/rpc\/student_ingest_practice_session_v[12]$/, route => route.fulfill({json:{
    contractVersion:route.request().postDataJSON().payload.eventVersion,outcome
  }}));
  await summary.goto(site.origin+'/login/practice/weekly-summary/');
  await expect(root).toBeHidden();
  await expect(page.locator('#pieces-section')).toBeHidden();
  const progress = () => page.evaluate(key=>Object.keys(localStorage).filter(k=>k.startsWith(key)),key);
  if (outcome === 'hard_revoked') await expect.poll(progress).toEqual([key+'2.zone']);
  else expect(await progress()).toContain(key+'1.'+slots[2].instructionId+'.46.direction');
  await summary.close();
});

test('New Material explicit finish after a pause uses the end date without counting paused time',async ({page})=>{
  const {open,click,root} = await assignMaterial(page,new Date('2026-12-20T23:59:40Z'));
  await open();
  await click(/Bars 46/);
  await click('Start');
  await expect(root).toContainText('Pause');
  await page.clock.fastForward(5000);
  await click('Pause');
  await page.clock.fastForward(30000);
  await click('Finish visit');
  await expect.poll(()=>uploads.length).toBe(1);
  expect(uploads[0].durationSeconds).toBe(5);
  expect(uploads[0].clientEndedAt).toMatch(/^2026-12-21/);
  await open();
  await expect(root.getByRole('button',{name:/Bars 46/})).toContainText('Day 1 of 9 · 1 of 3');
});
