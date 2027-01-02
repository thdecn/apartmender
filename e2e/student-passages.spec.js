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

async function holdRequest(page,endpoint,options) {
  const {held,release} = delayedResponse(page);
  await page.route(endpoint,async route=>{ await held; await route.fallback(); },options);
  return release;
}

const visitsByLogin = new WeakMap();
async function openStudent(page) {
  // The fixture models one login per browser context.
  const login = page.context();
  await page.route(/https:\/\/fonts\./, route => route.abort());
  await page.route('**/login/supabase.js?*', route => route.fulfill({contentType:'text/javascript',body:`
    import {createBrowserData} from '/login/browser-data.js?auth=operator-onboarding-v1&passages=1';
    const user = {id:'${student}'};
    const auth = {getUser:async()=>window.getUserFailure?.() ?? ({data:{user:window.testUser ?? user}}), getSession:async()=>window.heldAuth ?? ({data:{session:{access_token:window.testToken ?? 'fixture-token',user:{id:sessionStorage.getItem('test-actor') ?? user.id}}}}),
      onAuthStateChange(cb){const listeners=window.authListeners??=new Set();
        listeners.add(cb);
        queueMicrotask(()=>cb('INITIAL_SESSION',{user}));
        return {data:{subscription:{unsubscribe(){listeners.delete(cb);}}}};}};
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
      const visit = {...slot,editionId:args.requested_edition_id,visitToken:crypto.randomUUID()};
      visitsByLogin.set(login, visit);
      return route.fulfill({json:{contractVersion:1,outcome:'opened',...visit,credentialGeneration:1}});
    }
    if (name==='student_close_fingering_visit_v1') {
      if (visitsByLogin.get(login)?.visitToken === args.visit_token) visitsByLogin.delete(login);
      return route.fulfill({json:{contractVersion:1,outcome:'closed'}});
    }
    if (name==='student_fingering_visit_card_v1') {
      const visit = visitsByLogin.get(login);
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

test('an unconfirmed slot denial leaves both tabs available for a verified retry',async({page,context})=>{
  const peer=await context.newPage();
  await openStudent(peer);
  const slot = tab => tab.getByRole('button',{name:/Slot 1 .*Left hand/});
  await page.evaluate(()=>{window.heldAuth={error:{status:503}};});
  await page.route('**/rpc/student_practice_slots_v1',route=>
    route.fulfill({status:403,json:{code:'42501'}}),{times:1});
  await slot(page).click();
  await expect(page.locator('#piece-status')).toContainText('Please reconnect');
  await page.evaluate(()=>{delete window.heldAuth;});
  await slot(page).click();
  await measure(page,4);
  await expect(slot(peer)).toBeEnabled();
});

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

for (const legacy of [false,true]) test('lifecycle: portrait image recovery, legacy='+legacy,async({page})=>{
  const piece = 'chopin-op28-no4-prelude';
  if (legacy) {
    await page.route('**/rpc/student_practice_slots_v1',route=>route.fulfill({status:404,json:{code:'PGRST202'}}));
    await page.route('**/rpc/student_active_assignments_v1',route=>route.fulfill({json:{
      contractVersion:1,outcome:'assignments',assignments:[{assignmentId,slug:piece,position:1}]
    }}));
  } else slots[0] = {...makeSlot(4,'together',0,0),slug:piece};
  await page.reload();
  const slot = page.locator('[data-practice-piece]').first();
  await page.route('**/cards/chopin-op28-no4-prelude/*.png',route=>route.abort(),{times:1});
  await slot.click();
  await expect(page.locator('#card-image')).toHaveAttribute('alt',/Card unavailable/);
  await expect(page.locator('#good-btn')).toBeDisabled();
  await page.setViewportSize({width:640,height:960});
  const hint = page.locator('#rotate-hint');
  await expect(hint.getByText(/Return Home and reopen/)).toBeVisible();
  await hint.getByRole('button',{name:'Home'}).click();
  await expect(slot).toBeVisible();
  await page.setViewportSize({width:1024,height:768});
  await slot.click();
  await expect(page.locator('#good-btn')).toBeEnabled();
  await page.setViewportSize({width:640,height:960});
  await expect(hint).toBeVisible();
  await expect(hint.getByText(/Return Home and reopen/)).toBeHidden();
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

for (const discard of [false,true]) test('lifecycle: unsaved fingering recovery, discard='+discard,async({page})=>{
  const attempts = [];
  const opened = page.waitForResponse('**/rpc/student_open_fingering_visit_v1');
  await page.route('**/rpc/student_save_fingering_visit_note_v1',async route=>{
    const args = route.request().postDataJSON();
    attempts.push(args);
    if (attempts.length < 3) return route.abort();
    const {editionId} = await (await opened).json();
    await route.fulfill({json:{contractVersion:1,outcome:'saved',studentId:student,studentName:'Student',
      assignmentId,slug,editionId,snapshotRevision:'1',requestId:args.request_id,
      acknowledgement:{revision:'1',savedAt:new Date().toISOString()},
      current:{noteId:args.requested_note_id,measureId:'m000004',revision:'1',...args.operation}}});
  });
  await page.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await measure(page,4);
  await page.locator('.score-viewport [data-note-id^="m000004-"]').first().click();
  await page.getByRole('button',{name:'3',exact:true}).click();
  await expect(page.locator('.fingering-status')).toContainText('unsaved');
  await page.setViewportSize({width:640,height:960});
  const hint = page.locator('#rotate-hint');
  await expect(hint.getByText('Reload fingerings')).toBeHidden();
  await hint.getByRole('button',{name:'Retry unsaved fingerings'}).click();
  await expect.poll(()=>attempts.length).toBe(2);
  expect(attempts[1]).toEqual(attempts[0]);
  await expect(hint).toContainText('Fingering unsaved');
  await expect(page.locator('#practice')).toHaveJSProperty('inert',true);
  await page.setViewportSize({width:1024,height:768});
  await expect(page.getByRole('button',{name:'Retry fingering',exact:true})).toBeVisible();
  if (discard) {
    const reload = page.getByRole('button',{name:'Reload fingerings'});
    page.once('dialog',dialog=>dialog.dismiss());
    await reload.click();
    await expect(page.locator('.fingering-status')).toContainText('unsaved');
    page.once('dialog',dialog=>dialog.accept());
    const refreshed = page.waitForResponse('**/rpc/student_fingering_visit_card_v1');
    await reload.click();
    await refreshed;
    await measure(page,4);
    expect(attempts).toHaveLength(2);
    return;
  }
  await page.setViewportSize({width:640,height:960});
  await hint.getByRole('button',{name:'Retry unsaved fingerings'}).click();
  await expect(hint).toContainText('Fingerings saved');
  expect(attempts[2]).toEqual(attempts[0]);
  await expect(hint.getByText('Reload fingerings')).toBeVisible();
});

test('lifecycle: a failed private card cannot be scored until its reload displays the music',async({page})=>{
  const endpoint = '**/rpc/student_fingering_visit_card_v1';
  await page.route(endpoint, route => route.abort());
  await page.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await expect(page.locator('.fingering-status')).toContainText('unavailable');
  for (const id of ['good-btn','mistake-btn','advance-btn']) await expect(page.locator('#'+id)).toBeDisabled();
  await page.setViewportSize({width:640,height:960});
  const hint = page.locator('#rotate-hint');
  await expect(hint).toContainText('Latest fingerings unavailable');
  await page.unroute(endpoint);
  await hint.getByRole('button',{name:'Reload fingerings'}).click();
  await expect(hint).toContainText('Fingerings saved');
  await expect(page.locator('#practice')).toHaveJSProperty('inert',true);
  await page.setViewportSize({width:1024,height:768});
  await expect(hint).toBeHidden();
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
  const adapters = ['practice','supabase','browser-data','student-visibility-setting','warm-up-entry','ear-training-entry'];
  await page.route(/\/(?:practice|supabase|browser-data|student-visibility-setting|warm-up-entry|ear-training-entry|fingering-card)\.js(?:\?|$)/, async route=>{
    const url = new URL(route.request().url());
    const current = url.pathname.endsWith('/fingering-card.js') ? 'visits' : 'actorChange';
    if (!url.searchParams.has(current)) return route.fulfill({contentType:'text/javascript',body:'throw Error("old module");'});
    requested.push(url.pathname);
    return route.continue();
  });
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@*/+esm',route=>route.fulfill({
    contentType:'text/javascript',body:'export const createClient=()=>({auth:{getSession:async()=>({data:{session:null}})}});'}));
  await page.reload();
  await expect.poll(()=>adapters.filter(name=>!requested.some(path=>path.endsWith('/'+name+'.js')))).toEqual([]);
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

test('lifecycle: Home before an overdue intermediate countdown uses the tap time',async({page})=>{
  slots = [redSlot(),null,null];
  await page.clock.install({time:new Date('2026-03-01T23:57:00Z')});
  await page.reload();
  await expect(redExerciseButton(page)).toBeVisible();
  await page.clock.pauseAt(new Date('2026-03-01T23:57:59.500Z'));
  // Queue Home ahead of the first countdown callback, then delay both.
  await page.evaluate(()=>{ setTimeout(()=>document.querySelector('#home-btn').click(),500); });
  await startTimedRed(page,121000);
  await expectRecoveredVisit(120,'2026-03-02T00:00:00.500Z');
});

for (const hidden of [false,true]) test('lifecycle: delayed final countdown retains its pre-midnight end, hidden='+hidden,async({page})=>{
  slots = [redSlot(),null,null];
  await page.clock.install({time:new Date('2026-03-01T23:53:00Z')});
  await page.reload();
  await expect(redExerciseButton(page)).toBeVisible();
  await page.clock.pauseAt(new Date('2026-03-01T23:53:59.500Z'));
  await startTimedRed(page,120000);
  await page.clock.fastForward(120000);
  if (hidden) await page.evaluate(()=>Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'}));
  await page.clock.fastForward(121000);
  await expect(page.locator('#home')).toBeVisible();
  await expectRecoveredVisit(360);
});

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

async function assignCoordination(page, loseResponse = true, expectedGroup = 18) {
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
  return coordinationDevice(page,store,scope,loseResponse,expectedGroup);
}

async function coordinationDevice(page, store, scope, loseResponse = false, expectedGroup = 18) {
  const account = {expected_student:student,exercise:exerciseVersion};
  await page.route('**/rpc/student_orange_progress_v1', async route => {
    expect(route.request().postDataJSON()).toEqual(account);
    await route.fulfill({json:await store.load(scope)});
  });
  await page.route('**/rpc/apply_orange_progress_v1', async route => {
    const args = route.request().postDataJSON();
    expect(args).toEqual({...account, expected_revision:expect.any(Number), operation_id:expect.any(String),
      action:expect.any(String), performed_at:expect.any(String),
      group_first:args.action === 'ready' ? null : expectedGroup, tempo:args.action === 'ready' ? expect.any(Number) : null});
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

test('lifecycle: a delayed Ready response keeps the score hidden in portrait',async({page})=>{
  const {open,sheet} = await assignCoordination(page,false);
  await open();
  const endpoint = '**/rpc/student_practice_generation_v1';
  const release = await holdRequest(page,endpoint);
  const started = page.waitForRequest(endpoint);
  await sheet.getByText('Ready',{exact:true}).click();
  await started;
  await page.setViewportSize({width:640,height:960});
  await expect(sheet).toContainText('Rotate to landscape');
  release();
  await expect(sheet.getByText('Resume',{exact:true})).toBeVisible();
  await expect(sheet.getByText('Resume',{exact:true})).toBeDisabled();
  await expect(sheet.locator('img')).toBeHidden();
  await expect(sheet.getByText('Home',{exact:true})).toBeEnabled();
  await page.setViewportSize({width:1024,height:768});
  await expect(sheet.locator('img')).toBeVisible();
  await expect(sheet.getByText('Resume',{exact:true})).toBeEnabled();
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

async function leaveWithUnsentRating(page,sheet) {
  await fillAttemptStorage(page);
  await page.route('**/rpc/apply_orange_progress_v1',route => route.abort(),{times:1});
  await sheet.getByText('Correct',{exact:true}).click();
  await expect(sheet).toContainText('Save unconfirmed');
  await sheet.getByText('Home',{exact:true}).click();
}

async function replayRating(open,sheet) {
  await open();
  await sheet.getByText('Ready',{exact:true}).click();
  await expect(sheet).toContainText('3/5 correct');
}

test('coordination retains an unsent rating when Weekly Summary navigation is cancelled', async ({page}) => {
  const {open,sheet} = await assignCoordination(page,false);
  await startSeededGroup(open,sheet);
  await leaveWithUnsentRating(page,sheet);
  await cancelDeparture(page,'#weekly-summary-link');
  await replayRating(open,sheet);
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
    const {attemptJournal} = await import('/login/practice/coordination/attempts.js?recall=1');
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
  await page.setViewportSize({width:640,height:960});
  await expect.poll(()=>page.evaluate(()=>matchMedia('(orientation: portrait)').matches)).toBe(true);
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

for (const [outcome,messaging] of [['hard_revoked',true],['hard_revoked',false],['missing_identity',false],['disabled',true],['disabled',false],['account_denied',true],['account_denied',false],['password_change_required',false]]) {
test('Weekly Summary '+outcome+' stops New Material in another tab without clearing newer progress, messaging='+messaging,async ({page,context})=>{
  if (!messaging) await page.addInitScript(()=>{ window.BroadcastChannel = undefined; });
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
  if (['hard_revoked','missing_identity'].includes(outcome)) await expect.poll(progress).toEqual([key+'2.zone']);
  else expect(await progress()).toContain(key+'1.'+slots[2].instructionId+'.46.direction');
  await summary.close();
});
}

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

const dayMs = 24 * 60 * 60 * 1000;

async function timedVisit(page) {
  await page.clock.install({time:new Date('2026-03-01T23:59:00Z')});
  await page.reload();
  const first = page.getByRole('button',{name:/Slot 1 .*Left hand/});
  await expect(first).toBeVisible();
  await page.clock.pauseAt(new Date('2026-03-01T23:59:57Z'));
  await first.click();
  await measure(page,4);
  await page.clock.fastForward(2500);
}

async function visibility(page, value) {
  await page.evaluate(state => {
    Object.defineProperty(document,'visibilityState',{configurable:true,value:state});
    document.dispatchEvent(new Event('visibilitychange'));
  },value);
}

async function abruptReload(page) {
  // Simulate process loss without any final lifecycle callbacks.
  await page.evaluate(()=>{
    for (const type of ['pagehide','visibilitychange']) {
      window.addEventListener(type,event=>event.stopImmediatePropagation(),true);
    }
  });
  await page.reload();
  await expect(page.getByRole('button',{name:/Slot 1 .*Left hand/})).toBeVisible();
}

async function expectRecoveredVisit(durationSeconds = 2, clientEndedAt = '2026-03-01T23:59:59.500Z') {
  await expect.poll(()=>uploads.length).toBe(1);
  expect(uploads[0]).toMatchObject({durationSeconds,clientEndedAt});
}

function installJournalFault({write,fault,failures=0}) {
  window.failures = failures;
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function(partition,...args) {
    if (this.name!=='students') return put.call(this,partition,...args);
    if (fault==='abort') return this.transaction.abort();
    if (window.failures>0) {
      window.failures--;
      throw new Error('injected storage error');
    }
    const matches = !write || Object.values(partition.open).some(marker=>
      write===(marker.pausedAt===null?'unpaused':'pause'));
    if (fault && matches) {
      IDBObjectStore.prototype.put = put;
      if (fault==='fail') throw new Error('injected resume failure');
      const transaction = this.transaction;
      const event = fault==='hold-abort'?'onabort':'oncomplete';
      const acknowledge = transaction[event];
      transaction[event] = ()=>{ window.acknowledgeWrite = acknowledge; };
      if (event==='onabort') return transaction.abort();
    }
    return put.call(this,partition,...args);
  };
}

async function injectJournalFault(page, options) {
  if (options.fault && !['delay','fail','hold-abort'].includes(options.fault)) throw new Error('Unknown journal fault: '+options.fault);
  await page.evaluate(installJournalFault,options);
}

const waitForHeldWrite = page => expect.poll(()=>page.evaluate(()=>Boolean(window.acknowledgeWrite))).toBe(true);
const acknowledgeWrite = page => page.evaluate(()=>window.acknowledgeWrite());

async function releaseDelayedWrite(page, delayMs) {
  await waitForHeldWrite(page);
  await page.clock.fastForward(delayMs);
  await acknowledgeWrite(page);
}

test('lifecycle: a short pause crossing midnight keeps one event and excludes hidden time',async({page})=>{
  await timedVisit(page);
  await visibility(page,'hidden');
  await expect(page.locator('#practice')).toHaveJSProperty('inert',true);
  await page.clock.fastForward(dayMs-1);
  // Hold the resume acknowledgement across the deadline.
  await injectJournalFault(page,{write:'unpaused',fault:'delay'});
  await visibility(page,'visible');
  await releaseDelayedWrite(page,2);
  await expect(page.locator('#practice')).toHaveJSProperty('inert',false);
  await page.clock.fastForward(1800);
  await page.locator('#home-btn').click();
  await expectRecoveredVisit(4,'2026-03-03T00:00:01.301Z');
});

test('lifecycle: explicit portrait Home after midnight uses the tap time with frozen duration',async({page})=>{
  await timedVisit(page);
  await page.setViewportSize({width:640,height:960});
  const home = page.locator('#rotate-hint').getByRole('button',{name:'Home'});
  await expect(home).toBeVisible();
  await page.clock.fastForward(60000);
  await home.click();
  await expectRecoveredVisit(2,'2026-03-02T00:00:59.500Z');
});

test('lifecycle: resumed final rating cannot expire from its previous pause',async({page})=>{
  const sheet = await timedCoordination(page);
  await page.clock.fastForward(117500);
  await expect(sheet).toContainText('Final rating');
  await page.setViewportSize({width:640,height:960});
  await expect(sheet).toContainText('Rotate to landscape');
  await page.clock.fastForward(dayMs-1000);
  await page.setViewportSize({width:1024,height:768});
  await sheet.getByText('Resume',{exact:true}).click();
  await expect(sheet).toContainText('Final rating');
  await page.clock.fastForward(2000);
  const end = await page.evaluate(()=>new Date().toISOString());
  await sheet.getByText('Home',{exact:true}).click();
  await expectRecoveredVisit(120,end);
});

test('lifecycle: explicit Coordination Home ends a short pause at the tap',async({page})=>{
  const sheet = await timedCoordination(page);
  await sheet.getByText('Pause',{exact:true}).click();
  await page.clock.fastForward(60000);
  const end = await page.evaluate(()=>new Date().toISOString());
  await sheet.getByText('Home',{exact:true}).click();
  await expectRecoveredVisit(2,end);
});

test('lifecycle: continuous pause expires in portrait at exactly 24 hours, without a resume',async({page})=>{
  await timedVisit(page);
  await visibility(page,'hidden');
  await page.clock.fastForward(1000);
  await page.setViewportSize({width:640,height:960});
  await visibility(page,'visible');
  await expect(page.locator('#rotate-hint')).toBeVisible();
  await expect(page.locator('#practice')).toHaveJSProperty('inert',true);
  await page.clock.fastForward(dayMs-1001);
  await expect(page.locator('#home')).toBeHidden();
  await page.clock.fastForward(1);
  await expect(page.locator('#home')).toBeVisible();
  await expect(page.locator('#rotate-hint')).toBeHidden();
  await expectRecoveredVisit();
});

test('lifecycle: the first callback after more than a day hidden expires the visit',async({page})=>{
  await timedVisit(page);
  await visibility(page,'hidden');
  await page.clock.setSystemTime(new Date('2026-03-03T00:01:00Z'));
  await visibility(page,'visible');
  await expect(page.locator('#home')).toBeVisible();
  await expectRecoveredVisit();
});

test('lifecycle: crash before the first pause discards an empty checkpoint and starts fresh',async({page})=>{
  await timedVisit(page);
  await abruptReload(page);
  await page.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await measure(page,4);
  await expect(page.locator('#practice-timer-value')).toHaveText('0:00');
  await page.clock.fastForward(3800);
  await page.locator('#home-btn').click();
  await expect.poll(()=>uploads.length).toBe(1);
  expect(uploads[0]).toMatchObject({durationSeconds:3,clientStartedAt:'2026-03-01T23:59:59.500Z'});
});

test('lifecycle: abrupt reload loses visible time since the last durable checkpoint',async({page})=>{
  await timedVisit(page);
  await page.setViewportSize({width:640,height:960});
  await expect(page.locator('#rotate-hint')).toBeVisible();
  await page.setViewportSize({width:1024,height:768});
  await expect(page.locator('#practice')).toHaveJSProperty('inert',false);
  await page.clock.fastForward(90000);
  await abruptReload(page);
  await expectRecoveredVisit();
});

test('lifecycle: reload releases Home and timing ownership before the recovered upload completes',async({page})=>{
  await timedVisit(page);
  await visibility(page,'hidden');
  await visibility(page,'visible');
  await expect(page.locator('#practice')).toHaveJSProperty('inert',false);
  const endpoint = '**/rpc/student_ingest_practice_session_v2';
  const release = await holdRequest(page,endpoint);
  const request = page.waitForRequest(endpoint);
  await abruptReload(page);
  expect((await request).postDataJSON().payload.durationSeconds).toBe(2);
  await page.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await measure(page,4);
  release();
  await expectRecoveredVisit();
});

test('lifecycle: portrait Home explains an aborted recovery write',async({page})=>{
  await page.setViewportSize({width:640,height:960});
  await page.addInitScript(installJournalFault,{fault:'abort'});
  await page.reload();
  await expect(page.getByText('Practice storage is unavailable. Reload to retry recovery.')).toBeVisible();
});

for (const exit of ['retry','hidden','portrait']) test('lifecycle: ordinary Home preserves a frozen end and duration through '+exit,async({page})=>{
  await timedVisit(page);
  await injectJournalFault(page,{failures:1});
  await page.locator('#home-btn').click();
  const retry = page.getByRole('button',{name:'Retry saving'});
  await expect(retry).toBeVisible();
  await page.clock.fastForward(90000);
  if (exit==='retry') await retry.click();
  else if (exit==='hidden') await visibility(page,'hidden');
  else await page.setViewportSize({width:640,height:960});
  await expect(page.locator('#home')).toBeVisible();
  await expectRecoveredVisit();
});

test('lifecycle: a failed checkpoint retries the same instant and persistent failure releases the sheet',async({page})=>{
  await timedVisit(page);
  await injectJournalFault(page,{failures:1});
  await visibility(page,'hidden');
  await expect(page.locator('#practice')).toHaveJSProperty('inert',true);

  await visibility(page,'visible');
  await expect(page.locator('#practice')).toHaveJSProperty('inert',false);
  await page.clock.fastForward(8000);
  await page.evaluate(()=>{window.failures=4;});
  await page.setViewportSize({width:640,height:960});
  await expect(page.locator('#home')).toBeVisible();
  await expect(page.getByText(/Reopen Practice to recover the last checkpoint/)).toBeVisible();
  expect(uploads).toEqual([]);
  await abruptReload(page);
  await expectRecoveredVisit();
});

test('lifecycle: a transient resume failure keeps the same visit',async({page})=>{
  await timedVisit(page);
  await visibility(page,'hidden');
  await page.clock.fastForward(10000);
  await injectJournalFault(page,{write:'unpaused',fault:'fail'});
  await visibility(page,'visible');
  await expect(page.locator('#practice')).toHaveJSProperty('inert',false);
  await page.clock.fastForward(2000);
  await page.locator('#home-btn').click();
  await expectRecoveredVisit(4,'2026-03-02T00:00:11.500Z');
});

async function restoreFromHistory(page) {
  await page.evaluate(()=>{
    for (const type of ['pagehide','pageshow']) {
      window.dispatchEvent(new PageTransitionEvent(type,{persisted:true}));
    }
  });
}

async function pauseMemoryVisitInPortrait(page,backlog=false) {
  await useMemoryTiming(page);
  slots = [redSlot(),null,null];
  holdUploads = true;
  await page.clock.install();
  await page.reload();
  const open = () => startTimedRed(page,5000);
  if (backlog) {
    await open();
    await page.locator('#home-btn').click();
    await expect.poll(()=>uploads.length).toBeGreaterThan(0);
  }
  await open();
  await page.setViewportSize({width:640,height:960});
  await expect(page.locator('#rotate-hint')).toBeVisible();
}

async function restoreUnsavedVisit(page) {
  await restoreFromHistory(page);
  await expect(page.locator('#rotate-hint')).toBeHidden();
  await expect(redExerciseButton(page)).toBeVisible();
  await expect(page.locator('#sync-status')).toContainText('unsaved');
}

test('lifecycle: restored upload retry disappears on access loss',async({page})=>{
  await pauseMemoryVisitInPortrait(page);
  await restoreUnsavedVisit(page);
  await expect(page.locator('#retry-sync')).toBeVisible();
  await peerDenial(page,'disabled');
  await expect(redExerciseButton(page)).toBeHidden();
  await expect(page.locator('#retry-sync')).toBeHidden();
});

async function retryRestoredUploads(page,expectedCount) {
  holdUploads = false;
  await page.locator('#retry-sync').click();
  await expect(page.locator('#sync-status')).not.toContainText('unsaved');
  await expect(page.locator('#weekly-summary-link')).toBeVisible();
  expect(new Set(uploads.map(event=>event.eventId)).size).toBe(expectedCount);
}

test('lifecycle: restored upload can retry when ingestion becomes ready',async({page})=>{
  await pauseMemoryVisitInPortrait(page);
  await page.route('**/rpc/student_ingest_practice_session_v2',route=>route.fulfill({
    status:400,json:{code:'55000'}
  }),{times:1});
  await restoreUnsavedVisit(page);
  await retryRestoredUploads(page,1);
});

for (const {name,backlog,reject} of [
  {name:'single'}, {name:'backlog',backlog:true}, {name:'rejected',reject:'first'},
  {name:'first rejected',backlog:true,reject:'first'}, {name:'last rejected',backlog:true,reject:'last'},
]) test('lifecycle: portrait history restore keeps memory-only work, '+name,async({page})=>{
  await pauseMemoryVisitInPortrait(page,backlog);
  await restoreUnsavedVisit(page);
  if (!backlog) {
    await expect.poll(()=>uploads.length).toBe(1);
    expect(uploads[0].durationSeconds).toBe(5);
  }
  if (reject) {
    await page.route('**/rpc/student_ingest_practice_session_v2',route=>{
      const {eventId} = route.request().postDataJSON().payload;
      const rejected = reject==='first' ? eventId===uploads[0].eventId : eventId!==uploads[0].eventId;
      return route.fulfill({json:{contractVersion:2,eventId,outcome:rejected?'instruction_not_found':'accepted'}});
    });
    await page.locator('#retry-sync').click();
    await expect(redExerciseButton(page)).toBeVisible();
    await expect(page.locator('#sync-status')).toContainText('was rejected');
    await expect(page.getByText('Discard unsaved progress and continue')).toHaveCount(0);
    return;
  }
  await retryRestoredUploads(page,backlog ? 2 : 1);
});

test('lifecycle: previous Student callback signatures support pause, resume and forced closure',async({page})=>{
  // Recreate the pre-recovery entry contract with the previous module URL.
  await page.route('**/practice-host.js?*recovery=1',route=>route.fulfill({
    contentType:'text/javascript',body:`
      import {mountPractice as mount} from './practice-host.js?passages=1&focus=1&coordination=2';
      export function mountPractice({lifecycle, ...options}) {
        const {open,canContinue,cancel,pause,resume,finish,onHome,onUnavailable} = lifecycle;
        return mount({...options,lifecycle:{open,canContinue,cancel,pause,onHome,onUnavailable,
          resume:()=>resume(),finish:(ms,policy)=>finish(ms,policy)}});
      }`
  }));
  await timedVisit(page);
  await injectJournalFault(page,{write:'pause',fault:'delay'});
  await page.setViewportSize({width:640,height:960});
  await expect(page.locator('#rotate-hint')).toBeVisible();
  await page.clock.fastForward(dayMs-1);
  await page.setViewportSize({width:1024,height:768});
  await expect(page.locator('#rotate-hint')).toBeHidden();
  await releaseDelayedWrite(page,2);
  await expect(page.locator('#practice')).toHaveJSProperty('inert',false);
  await page.clock.fastForward(2000);
  await visibility(page,'hidden');
  await page.clock.setSystemTime(new Date('2026-03-04T00:01:00Z'));
  await injectJournalFault(page,{failures:1});
  await visibility(page,'visible');
  await expect(page.locator('#home')).toBeVisible();
  await expectRecoveredVisit(4,'2026-03-03T00:00:01.501Z');
});

async function timedCoordination(page) {
  const {open,sheet} = await assignCoordination(page,false);
  await expect(page.getByRole('button',{name:'Coordination & Continuity'})).toBeVisible();
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now()+60000)));
  await startSeededGroup(open,sheet);
  await page.clock.fastForward(2500);
  return sheet;
}

async function finishResumedCoordination(page,sheet,delayMs) {
  await sheet.getByText('Resume',{exact:true}).click();
  if (delayMs) await releaseDelayedWrite(page,delayMs);
  await expect(sheet.getByText('Pause',{exact:true})).toBeVisible();
  await page.clock.fastForward(2000);
  await sheet.getByText('Home',{exact:true}).click();
  await expect.poll(()=>uploads.length).toBe(1);
  expect(uploads[0].durationSeconds).toBe(4);
}

test('lifecycle: coordination retries a failed portrait checkpoint without ending the visit',async({page})=>{
  const sheet = await timedCoordination(page);
  await injectJournalFault(page,{failures:1});
  await page.setViewportSize({width:640,height:960});
  await expect(sheet).toContainText('Rotate to landscape');
  await page.clock.fastForward(10000);
  await page.setViewportSize({width:1024,height:768});
  await expect(sheet).not.toContainText('Rotate to landscape');
  await finishResumedCoordination(page,sheet);
});

for (const write of ['pause','unpaused']) test('lifecycle: coordination Resume just before cutoff survives delayed '+write,async({page})=>{
  if (write==='pause') {
    // The previous Student callback did not forward the Resume instant.
    await page.route('**/coordination/visit.js?*recovery=1',route=>route.fulfill({
      contentType:'text/javascript',body:`
        import {coordinationVisit as visit} from './visit.js';
        export function coordinationVisit(options) {
          const {lifecycle} = options;
          return visit({...options,lifecycle:{...lifecycle,resume:()=>lifecycle.resume()}});
        }`
    }));
  }
  const sheet = await timedCoordination(page);
  await injectJournalFault(page,{write,fault:'delay'});
  await sheet.getByText('Pause',{exact:true}).click();
  await page.clock.fastForward(dayMs-1);
  await finishResumedCoordination(page,sheet,200);
});

async function startRatingRecovery(page) {
  const red = redSlot();
  red.instructionId = makeSlot(4).instructionId;
  slots[0] = red;
  return startWithUnsentRating(page);
}

async function startWithUnsentRating(page) {
  const {open,sheet} = await assignCoordination(page,false);
  await startSeededGroup(open,sheet);
  await leaveWithUnsentRating(page,sheet);
  return {open,sheet};
}

async function startTimedRed(page,durationMs=2500) {
  await redExerciseButton(page).click();
  await expect(page.locator('#practice')).toBeVisible();
  await page.clock.fastForward(durationMs);
}

test('lifecycle: Home drains a failed Coordination Resume before releasing the visit',async({page})=>{
  const sheet = await timedCoordination(page);
  await injectJournalFault(page,{write:'unpaused',fault:'hold-abort'});
  await sheet.getByText('Pause',{exact:true}).click();
  await page.clock.fastForward(dayMs-1);
  await sheet.getByText('Resume',{exact:true}).click();
  await waitForHeldWrite(page);
  await sheet.getByText('Home',{exact:true}).click();
  await page.clock.fastForward(200);
  await expect(page.locator('#home')).toBeHidden();
  await acknowledgeWrite(page);
  await expect(page.locator('#home')).toBeVisible();
  await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([2]);
});

test('lifecycle: history restore during a failed Home save releases the visit',async({page})=>{
  await startRatingRecovery(page);
  await startTimedRed(page);
  await injectJournalFault(page,{fault:'hold-abort'});
  await page.locator('#home-btn').click();
  await waitForHeldWrite(page);
  await restoreFromHistory(page);
  await acknowledgeWrite(page);
  await expect(redExerciseButton(page)).toBeVisible();
  await expect.poll(()=>uploads.filter(event=>event.instructionId===slots[0].instructionId)
    .map(event=>event.durationSeconds)).toEqual([2]);
  await redExerciseButton(page).click();
  await expect(page.locator('#practice')).toBeVisible();
});

for (const stage of ['visit','denial recheck']) test('lifecycle: portrait Home cancels a held '+stage,async({page})=>{
  await startWithUnsentRating(page);
  const {held,release} = delayedResponse(page);
  const visit = '**/rpc/student_open_fingering_visit_v1';
  const plan = '**/rpc/student_practice_slots_v1';
  let waiting = false;
  const stall = async route=>{
    waiting = true;
    await held;
    await route.fallback();
  };
  await page.route(visit,async route=>{
    if (stage==='visit') return stall(route);
    await page.route(plan,stall,{times:1});
    await route.fulfill({status:403,json:{code:'42501'}});
  },{times:1});
  const first = page.getByRole('button',{name:/Slot 1 .*Left hand/});
  await first.click();
  await expect.poll(()=>waiting).toBe(true);
  await page.setViewportSize({width:640,height:960});
  await restoreFromHistory(page);
  await expect(first).toBeVisible();
  await expect(page.locator('#weekly-summary-link')).toBeVisible();
  await page.setViewportSize({width:1024,height:768});
  const generation = page.waitForResponse('**/rpc/student_practice_generation_v1');
  await first.click();
  await generation;
  release();
  await measure(page,4);
  await page.getByRole('button',{name:'Reload fingerings'}).click();
  await measure(page,4);
});

test('lifecycle: portrait Home recovers while interrupted drill preparation is still pending',async({page})=>{
  await startRatingRecovery(page);
  const bounds = '**/display-bounds.json';
  const release = await holdRequest(page,bounds);
  const requested = page.waitForRequest(bounds);
  await redExerciseButton(page).click();
  await requested;
  await page.setViewportSize({width:640,height:960});
  await restoreFromHistory(page);
  await expect(redExerciseButton(page)).toBeVisible();
  await expect(page.locator('#weekly-summary-link')).toBeVisible();
  release();
});

for (const duringOpen of [false,true]) test('lifecycle: history restore preserves an unsent rating, duringOpen='+duringOpen,async({page})=>{
  const {open,sheet} = await startRatingRecovery(page);
  if (duringOpen) await injectJournalFault(page,{write:'unpaused',fault:'delay'});
  await redExerciseButton(page).click();
  if (duringOpen) await waitForHeldWrite(page);
  else await expect(page.locator('#practice')).toBeVisible();
  const failedRead = page.waitForEvent('requestfailed',request=>request.url().endsWith('/student_practice_slots_v1'));
  await page.route('**/rpc/student_practice_slots_v1',route=>route.abort(),{times:1});
  await restoreFromHistory(page);
  const retry = page.getByRole('button',{name:'Recheck assignments'});
  await expect(retry).toBeVisible();
  if (duringOpen) await acknowledgeWrite(page);
  await failedRead;
  await expect(page.locator('#practice')).toBeHidden();
  await expect(redExerciseButton(page)).toBeHidden();
  const assignment = slots[1];
  slots[1] = null;
  await retry.click();
  await expect(redExerciseButton(page)).toBeVisible();
  await expect(page.getByRole('button',{name:'Coordination & Continuity'})).toBeHidden();
  slots[1] = assignment;
  await retry.click();
  await replayRating(open,sheet);
  await sheet.getByText('Home',{exact:true}).click();
  await expect(redExerciseButton(page)).toBeVisible();
  await expect(page.locator('#weekly-summary-link')).toBeVisible();
});

test('lifecycle: a pending memory upload cannot reload a new session after rating replay',async({page})=>{
  await useMemoryTiming(page);
  const {open,sheet} = await startRatingRecovery(page);
  const release = await holdRequest(page,'**/rpc/student_ingest_practice_session_v2');
  await startTimedRed(page);
  await restoreFromHistory(page);
  await replayRating(open,sheet);
  await sheet.getByText('Home',{exact:true}).click();
  await redExerciseButton(page).click();
  await expect(page.locator('#practice')).toBeVisible();
  release();
  await expect(page.locator('#sync-status')).not.toContainText('unsaved');
  await page.clock.fastForward(2500);
  await expect(page.locator('#practice')).toBeVisible();
  await page.locator('#home-btn').click();
  await expect(page.locator('#weekly-summary-link')).toBeVisible();
  await expect(redExerciseButton(page)).toBeVisible();
});

for (const outcome of ['accepted','instruction_not_found']) test('lifecycle: durable retry does not block restored memory outcome '+outcome,async({page})=>{
  holdUploads = true;
  await timedVisit(page);
  await page.locator('#home-btn').click();
  await expect.poll(()=>uploads.length).toBeGreaterThan(0);
  const durableId = uploads[0].eventId;
  await useMemoryTiming(page);
  await page.reload();
  await page.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await measure(page,4);
  await page.clock.fastForward(2500);
  await page.route('**/rpc/student_ingest_practice_session_v2',route=>{
    const {eventId} = route.request().postDataJSON().payload;
    if (eventId===durableId) return route.fulfill({status:400,json:{code:'55000'}});
    return route.fulfill({json:{contractVersion:2,outcome,eventId}});
  });
  await restoreFromHistory(page);
  await expect(page.getByRole('button',{name:/Slot 1 .*Left hand/})).toBeVisible();
  await expect(page.getByText('Discard unsaved progress and continue')).toHaveCount(0);
  await expect(page.locator('#weekly-summary-link')).toBeVisible();
  if (outcome!=='accepted') await expect(page.locator('#sync-status')).toContainText('was rejected');
});

const foreground = page => page.evaluate(() => window.dispatchEvent(new Event('focus')));
const pausedTab = (page, paused) => expect(page.locator('#practice')).toHaveJSProperty('inert',paused);

async function reloadClockPeer(other) {
  await other.reload();
  // Playwright replays the frozen wall clock on reload but restarts
  // performance.now() without adjusting timeOrigin. Align the two realms.
  await other.evaluate(()=>Object.defineProperty(performance,'timeOrigin',{
    configurable:true,value:Date.now()-performance.now(),
  }));
}

async function startPeer(other) {
  await reloadClockPeer(other);
  await other.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await measure(other,4);
}

async function practicePeer(page) {
  const other = await page.context().newPage();
  await openStudent(other);
  return other;
}

async function delayedHandoff(page,other) {
  await timedVisit(page);
  await injectJournalFault(page,{write:'pause',fault:'delay'});
  const opening = startPeer(other);
  await waitForHeldWrite(page);
  await pausedTab(page,true);
  await expect(other.locator('#practice')).toBeHidden();
  await releaseDelayedWrite(page,5000);
  await opening;
  await page.clock.fastForward(2500);
  await foreground(page);
  await pausedTab(other,true);
  await pausedTab(page,false);
}

test('handoff: a running tab waits for the former checkpoint and returns both accumulated durations',async({page})=>{
  const other = await practicePeer(page);
  await delayedHandoff(page,other);
  await page.clock.fastForward(2000);

  await page.locator('#home-btn').click();
  await expect.poll(()=>uploads.length).toBe(1);
  await foreground(other);
  await pausedTab(other,false);
  await other.clock.fastForward(1000);
  await other.locator('#home-btn').click();
  await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([4,3]);
  expect(uploads[0].eventId).not.toBe(uploads[1].eventId);
});

for (const offset of [-1,0,1]) test('handoff: ownership cutoff at 24h plus '+offset, async({page})=>{
  const other = await practicePeer(page);
  await timedVisit(page);
  await startPeer(other);
  await pausedTab(page,true);
  await page.clock.fastForward(dayMs+offset);
  await foreground(page);
  if (offset<0) {
    await pausedTab(page,false);
    await pausedTab(other,true);
    await page.clock.fastForward(1000);
    await page.locator('#home-btn').click();
    await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([3]);
  } else {
    await expect(page.locator('#practice')).toBeHidden();
    await expectRecoveredVisit(2,'2026-03-01T23:59:59.500Z');
  }
});

test('handoff: closing a running tab releases the clock without sweeping a paused visit',async({page})=>{
  const other = await practicePeer(page);
  await timedVisit(page);
  await startPeer(other);
  await pausedTab(page,true);
  await other.close();
  await foreground(page);
  await pausedTab(page,false);
  await page.clock.fastForward(1500);
  await page.locator('#home-btn').click();
  await expect.poll(()=>uploads.some(event=>event.durationSeconds===4)).toBe(true);
});

test('handoff: separate browser profiles retain independent overlapping events',async({page,browser})=>{
  const other = await browser.newPage();
  try {
    await openStudent(other);
    await timedVisit(page);
    await timedVisit(other);
    await pausedTab(page,false);
    await page.locator('#home-btn').click();
    await other.locator('#home-btn').click();
    await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([2,2]);
  } finally { await other.close(); }
});

test('handoff: Orange pauses for another visit and keeps its explicit Resume', async({page})=>{
  const other = await practicePeer(page);
  const sheet = await timedCoordination(page);
  await startPeer(other);
  const resume = sheet.getByText('Resume',{exact:true});
  await expect(resume).toBeDisabled();
  await page.clock.fastForward(4000);
  await foreground(page);
  await expect(resume).toBeEnabled();
  await pausedTab(other,true);
  await resume.click();
  await expect(sheet.getByText('Pause',{exact:true})).toBeVisible();
  await page.clock.fastForward(2000);
  await sheet.getByText('Home',{exact:true}).click();
  await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([4]);
});

test('handoff: General Practice has its own timer and never takes the Student clock',async({page})=>{
  await timedVisit(page);
  const general = await page.context().newPage();
  await general.route(/https:\/\/fonts\./,route=>route.abort());
  await general.goto(site.origin+'/');
  await general.getByRole('button',{name:'Czerny Op. 821, 2',exact:true}).click();
  await foreground(general);
  await page.clock.fastForward(3000);
  await expect(general.locator('#practice-timer-value')).toHaveText('0:03');
  await pausedTab(page,false);
  await page.locator('#home-btn').click();
  await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([5]);
});

test('handoff: a waiting Home recovers only the departed tab’s checkpoint', async({page})=>{
  await timedVisit(page);
  await visibility(page,'hidden');
  await pausedTab(page,true);
  const survivor = await practicePeer(page);
  await page.close();
  await expectRecoveredVisit();
  await startPeer(survivor);
  await pausedTab(survivor,false);
});

test('handoff: an owner reload cannot discard a paused peer or keep counting', async({page})=>{
  const other = await practicePeer(page);
  await timedVisit(page);
  await startPeer(other);
  await pausedTab(page,true);
  await page.clock.fastForward(2500);
  await visibility(other,'hidden');
  await pausedTab(other,true);
  await abruptReload(other);
  await expectRecoveredVisit(2,'2026-03-02T00:00:02.000Z');
  await foreground(page);
  await pausedTab(page,false);
  await page.clock.fastForward(2000);
  await page.locator('#home-btn').click();
  await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([2,4]);
});

test('handoff: fallback tabs with memory-only journals also transfer timing',async({page})=>{
  const other = await practicePeer(page);
  await useMemoryTiming(page);
  await useMemoryTiming(other);
  await timedVisit(page);
  await startPeer(other);
  await pausedTab(page,true);
  await page.clock.fastForward(5000);
  await foreground(page);
  await pausedTab(other,true);
  await pausedTab(page,false);
  await page.clock.fastForward(2000);
  await page.locator('#home-btn').click();
  await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([4]);
});

test('handoff: an invalidated personalized score explains how to return to editing',async({page})=>{
  const other = await practicePeer(page);
  await timedVisit(page);
  await startPeer(other);
  await pausedTab(page,true);
  await foreground(page);
  await pausedTab(page,false);
  await page.getByText('Reload fingerings',{exact:true}).click();
  await expect(page.locator('.fingering-status')).toContainText('Return Home and reopen');
  await expect(page.locator('.fingering-card svg')).toHaveCount(0);
});

function blockStorageWrites(page) {
  return page.addInitScript(()=>{ Storage.prototype.setItem = () => { throw new Error('restricted'); }; });
}

test('handoff: a restricted tab waits for the durable owner without localStorage writes',async({page})=>{
  const other = await practicePeer(page);
  await useMemoryTiming(other);
  await blockStorageWrites(other);
  await delayedHandoff(page,other);
  await foreground(other);
  await pausedTab(other,false);
  await other.locator('#home-btn').click();
  await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([2]);
});

for (const stage of ['generation','visit']) test('handoff: a delayed '+stage+' cannot replace the newer editor',async({page})=>{
  const other = await practicePeer(page);
  const endpoint = stage==='generation'?'**/rpc/student_practice_generation_v1':'**/rpc/student_open_fingering_visit_v1';
  const release = await holdRequest(page,endpoint);
  const request = page.waitForRequest(endpoint);
  await page.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await request;
  const authorized = other.waitForResponse('**/rpc/student_practice_generation_v1');
  await other.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await authorized;
  if (stage==='generation') await measure(other,4);
  const settled = page.waitForResponse(endpoint);
  release();
  await settled;
  await measure(other,4);
  await other.getByText('Reload fingerings',{exact:true}).click();
  await measure(other,4);
  await expect(page.locator('#practice')).toBeHidden();
});

test('handoff: interrupted Orange Ready can start again',async({page})=>{
  const other = await practicePeer(page);
  const {open,sheet} = await assignCoordination(page,false);
  await open();
  const endpoint = '**/rpc/student_practice_generation_v1';
  const release = await holdRequest(page,endpoint);
  const checking = page.waitForRequest(endpoint);
  const ready = sheet.getByText('Ready',{exact:true});
  await ready.click();
  await checking;
  await startPeer(other);
  release();
  await expect(sheet).toContainText('Practice could not start');
  await foreground(page);
  await ready.click();
  await expect(sheet).toContainText('2/5 correct');
  await pausedTab(other,true);
});

test('handoff: delayed Red cards cannot take timing back from a newer visit',async({page})=>{
  const other = await practicePeer(page);
  slots[1] = redSlot();
  await page.reload();
  const bounds = '**/display-bounds.json';
  const release = await holdRequest(page,bounds);
  const loading = page.waitForRequest(bounds);
  await redExerciseButton(page).click();
  await loading;
  await startPeer(other);
  release();
  await expect(page.locator('#piece-status')).toContainText('reopen the Piece');
  await expect(page.locator('#practice')).toBeHidden();
  await pausedTab(other,false);
});

async function holdWorkerMessage(page,kind) {
  await page.addInitScript(kind=>{
    const WorkerConstructor = window.Worker;
    window.Worker = class extends WorkerConstructor {
      constructor(...args) {
        super(...args);
        if (kind==='renew') {
          const send = this.postMessage.bind(this);
          this.postMessage = data=>{
            if (window.holdRenewal && data.id) window.deliverMessage = () => send(data);
            else send(data);
          };
          return;
        }
        this.addEventListener('message', event=>{
          if (window.deliverMessage || (kind==='ready' ? event.data!=='ready' : !event.data.pause)) return;
          event.stopImmediatePropagation();
          window.deliverMessage = this.onmessage.bind(this,event);
        });
      }
    };
  },kind);
}

for (const hidden of [true,false]) test('handoff: late worker startup cannot displace renewed focus, hidden='+hidden,async({page})=>{
  const other = await practicePeer(page);
  await useMemoryTiming(other);
  await holdWorkerMessage(other,'ready');
  await timedVisit(page);
  await reloadClockPeer(other);
  await other.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await expect.poll(()=>other.evaluate(()=>Boolean(window.deliverMessage))).toBe(true);
  await foreground(page);
  if (hidden) await visibility(other,'hidden');
  await other.evaluate(()=>window.deliverMessage());
  await expect(other.locator('#piece-status')).toContainText('reopen the Piece');
  await pausedTab(page,false);
});

test('handoff: memory-only practice without window locks or SharedWorker still shares the clock',async({page})=>{
  const other = await practicePeer(page);
  await useMemoryTiming(other);
  await other.addInitScript(()=>{ window.SharedWorker = undefined; });
  await delayedHandoff(page,other);
});

for (const status of [401,403]) test('handoff: delayed '+status+' still clears Student content after losing timing',async({page})=>{
  const other = await practicePeer(page);
  const endpoint = '**/rpc/student_practice_generation_v1';
  const {held,release} = delayedResponse(page);
  await page.route(endpoint, async route=>{
    await held;
    await route.fulfill({status,json:status===403?{code:'42501'}:{}});
  });
  const request = page.waitForRequest(endpoint);
  await page.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await request;
  await startPeer(other);
  release();
  await expect(page.locator('#name-display')).toBeEmpty();
  await expect(page.locator('#pieces-section')).toBeHidden();
  await expect(page.locator('#sync-status')).toContainText('Sign in again');
});

test('handoff: a newer focus supersedes a delayed worker pause',async({page})=>{
  const other = await practicePeer(page);
  await useMemoryTiming(page);
  await holdWorkerMessage(page,'pause');
  await timedVisit(page);
  await other.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await expect.poll(()=>page.evaluate(()=>Boolean(window.deliverMessage))).toBe(true);
  await page.clock.fastForward(1);
  await foreground(page);
  await page.evaluate(()=>window.deliverMessage());
  await expect(other.locator('#piece-status')).toContainText('reopen the Piece');
  await pausedTab(page,false);
  await page.clock.fastForward(2000);
  await page.locator('#home-btn').click();
  await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([4]);
});

async function waitForPendingClock(page) {
  await expect.poll(()=>page.evaluate(async()=> (await navigator.locks.query()).pending.some(lock=>lock.name==='apartmender-clock'))).toBe(true);
}

test('handoff: Orange restores its pause before yielding during Resume',async({page})=>{
  const other = await practicePeer(page);
  await useMemoryTiming(other);
  const sheet = await timedCoordination(page);
  await sheet.getByText('Pause',{exact:true}).click();
  await injectJournalFault(page,{write:'unpaused',fault:'delay'});
  await sheet.getByText('Resume',{exact:true}).click();
  await waitForHeldWrite(page);
  await page.evaluate(()=>{window.finishResume = window.acknowledgeWrite; delete window.acknowledgeWrite;});
  await injectJournalFault(page,{write:'pause',fault:'delay'});
  const opening = startPeer(other);
  await expect(sheet.getByText('Resume',{exact:true})).toBeDisabled();
  await waitForPendingClock(page);
  await page.evaluate(()=>window.finishResume());
  await waitForHeldWrite(page);
  await expect(other.locator('#practice')).toBeHidden();
  await acknowledgeWrite(page);
  await opening;
  await pausedTab(other,false);
});

test('handoff: blurring a visible recipient during transfer leaves its claim intact',async({page})=>{
  const other = await practicePeer(page);
  await timedVisit(page);
  await startPeer(other);
  await pausedTab(page,true);
  await injectJournalFault(other,{write:'pause',fault:'delay'});
  await foreground(page);
  await waitForHeldWrite(other);
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await acknowledgeWrite(other);
  await pausedTab(page,false);
  await pausedTab(other,true);
});

for (const restricted of [true,false]) test('handoff: delayed worker renewal respects focus order, restricted='+restricted,async({page})=>{
  const other = await practicePeer(page);
  await useMemoryTiming(page);
  if (restricted) await blockStorageWrites(page);
  await holdWorkerMessage(page,'renew');
  await timedVisit(page);
  await page.evaluate(()=>{window.holdRenewal=true;});
  await foreground(page);
  // The restricted case deliberately keeps both requests in the same tick.
  if (!restricted) await page.clock.fastForward(1);
  await other.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await waitForPendingClock(other);
  await page.evaluate(()=>window.deliverMessage());
  await measure(other,4);
  await pausedTab(page,true);
});

test('handoff: a hidden owner releases before the browser can suspend it',async({page})=>{
  const other = await practicePeer(page);
  await useMemoryTiming(page);
  await holdWorkerMessage(page,'pause');
  await timedVisit(page);
  await visibility(page,'hidden');
  await pausedTab(page,true);
  await startPeer(other);
  await pausedTab(other,false);
  await visibility(page,'visible');
  await pausedTab(page,false);
  await pausedTab(other,true);
  await page.clock.fastForward(1500);
  await page.locator('#home-btn').click();
  await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([4]);
});

async function restrictedBrowser(page, messaging) {
  await useMemoryTiming(page);
  await page.addInitScript(messaging=>{
    window.SharedWorker = undefined;
    window.Worker = undefined;
    if (!messaging) window.BroadcastChannel = undefined;
  },messaging);
}

test('handoff: online Practice works with guidance when all coordination is blocked',async({page})=>{
  await restrictedBrowser(page,false);
  await timedVisit(page);
  await expect(page.locator('#practice')).toContainText('Use one practice tab');
  await page.locator('#home-btn').click();
  await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([2]);
});

test('handoff: messaging still pauses a peer when reliable coordination is blocked',async({page})=>{
  const other = await practicePeer(page);
  await restrictedBrowser(other,true);
  await timedVisit(page);
  await startPeer(other);
  await expect(other.locator('#practice')).toContainText('Use one practice tab');
  await pausedTab(page,true);
  await foreground(page);
  await pausedTab(other,true);
  await pausedTab(page,false);
});

test('handoff: denied window and dedicated worker lock APIs preserve an online visit',async({page})=>{
  const other = await practicePeer(page);
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'locks',{value:{query:async()=>({held:[]}),
      request:async()=>{throw new DOMException('Denied','SecurityError');}}});
  });
  await page.route('**/clock-worker.js',async route=>{
    const response = await route.fetch();
    await route.fulfill({response,body:"Object.defineProperty(navigator,'locks',{value:undefined});\n"+await response.text()});
  });
  await timedVisit(page);
  await expect(page.locator('#practice')).toContainText('Use one practice tab');
  await startPeer(other);
  await pausedTab(page,true);
  await foreground(page);
  await pausedTab(other,true);
  await pausedTab(page,false);
  await page.locator('#home-btn').click();
  await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([2]);
});

test('handoff: a cached exclusive client cannot sweep a live or paused visit',async({page})=>{
  const other = await practicePeer(page);
  await timedVisit(page);
  const cachedClaim = () => other.evaluate(async student=>{
    const {createSessionOwnership} = await import('/login/practice/session-ownership.js');
    const release = await createSessionOwnership(navigator.locks,student).claim();
    await release?.();
    return Boolean(release);
  },student);
  expect(await cachedClaim()).toBe(false);
  await visibility(page,'hidden');
  await pausedTab(page,true);
  expect(await cachedClaim()).toBe(false);
  await visibility(page,'visible');
  await pausedTab(page,false);
  await page.locator('#home-btn').click();
  await expect.poll(cachedClaim).toBe(true);
});

test('handoff: a worker starting after renewed focus wins in the same tick',async({page})=>{
  const other = await practicePeer(page);
  await useMemoryTiming(other);
  await timedVisit(page);
  await foreground(page);
  await expect.poll(()=>page.evaluate(async()=> (await navigator.locks.query()).held.some(lock=>lock.name.includes(':renew:')))).toBe(true);
  await startPeer(other);
  await pausedTab(page,true);
  await pausedTab(other,false);
});

async function denyLocks(page,all) {
  await page.evaluate(all=>{
    const request = navigator.locks.request.bind(navigator.locks);
    navigator.locks.request = (name,...args)=> all || name.endsWith(':foreground')
      ? Promise.reject(new DOMException('Denied','SecurityError')) : request(name,...args);
  },all);
}

for (const all of [false,true]) test('handoff: denial after Home allows guided online Practice, all='+all,async({page})=>{
  const first = page.getByRole('button',{name:/Slot 1 .*Left hand/});
  await expect(first).toBeVisible();
  await page.evaluate(()=>{ window.Worker = undefined; });
  await denyLocks(page,all);
  await first.click();
  await measure(page,4);
  await expect(page.locator('#practice')).toContainText('Use one practice tab');
  await page.locator('#home-btn').click();
});

test('handoff: successful memory upload preserves a rejection from before lock denial',async({page})=>{
  await timedVisit(page);
  await page.route('**/rpc/student_ingest_practice_session_v2',route=>{
    const {eventId} = route.request().postDataJSON().payload;
    return route.fulfill({json:{contractVersion:2,outcome:'instruction_not_found',eventId}});
  },{times:1});
  await page.locator('#home-btn').click();
  const status = page.locator('#sync-status');
  await expect(status).toContainText('was rejected');
  await denyLocks(page,true);
  await page.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await measure(page,4);
  await page.clock.fastForward(2500);
  await page.locator('#home-btn').click();
  await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([2]);
  await expect(status).toContainText('was rejected');
});

test('handoff: a worker coordinates late window denial without messaging',async({page})=>{
  const other = await practicePeer(page);
  await other.addInitScript(()=>{ window.BroadcastChannel = undefined; });
  await timedVisit(page);
  await reloadClockPeer(other);
  const first = other.getByRole('button',{name:/Slot 1 .*Left hand/});
  await expect(first).toBeVisible();
  await denyLocks(other,true);
  await first.click();
  await measure(other,4);
  await pausedTab(page,true);
  await expect(other.locator('#practice')).not.toContainText('Use one practice tab');
  await foreground(page);
  await pausedTab(other,true);
});

test('handoff: marker denial while authorizing starts online without losing clock ownership',async({page})=>{
  const endpoint = '**/rpc/student_practice_generation_v1';
  const release = await holdRequest(page,endpoint);
  await page.getByRole('button',{name:/Slot 1 .*Left hand/}).click();
  await expect.poll(()=>page.evaluate(async()=> (await navigator.locks.query()).held.some(lock=>lock.name==='apartmender-clock'))).toBe(true);
  await denyLocks(page,true);
  release();
  await measure(page,4);
  await expect(page.locator('#practice')).not.toContainText('Use one practice tab');
});

test('handoff: hiding during a denied renewal still drains the checkpoint before transfer',async({page})=>{
  const other = await practicePeer(page);
  await useMemoryTiming(other);
  await timedVisit(page);
  await injectJournalFault(page,{write:'pause',fault:'delay'});
  await denyLocks(page,false);
  await foreground(page);
  await waitForHeldWrite(page);
  await visibility(page,'hidden');
  const opening = startPeer(other);
  await waitForPendingClock(page);
  await expect(other.locator('#practice')).toBeHidden();
  await acknowledgeWrite(page);
  await opening;
  await pausedTab(other,false);
});

test('handoff: late query denial leaves online practice available through a worker',async({page})=>{
  const first = page.getByRole('button',{name:/Slot 1 .*Left hand/});
  await expect(first).toBeVisible();
  await page.evaluate(()=>{ navigator.locks.query = async()=>{ throw new DOMException('Denied','SecurityError'); }; });
  await first.click();
  await measure(page,4);
  await expect(page.locator('#practice')).not.toContainText('Use one practice tab');
});

test('handoff: query denied during Home recovery preserves a live peer and permits online practice',async({page})=>{
  const other = await practicePeer(page);
  await timedVisit(page);
  await other.addInitScript(()=>{
    const query = navigator.locks.query.bind(navigator.locks);
    let probed = false;
    navigator.locks.query = async()=>{
      if (probed) throw new DOMException('Denied','SecurityError');
      probed = true;
      return query();
    };
  });
  await startPeer(other);
  await pausedTab(page,true);
  expect(uploads).toEqual([]);
  await foreground(page);
  await pausedTab(page,false);
  await page.clock.fastForward(2000);
  await page.locator('#home-btn').click();
  await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([4]);
});

async function enableRecall(page) {
  slots=[redSlot(),null,null];
  await page.reload();
  await page.getByLabel('Interleave green practice').check();
}

test('green recall combines timed visits, freezes while off and restores the same unrated cue', async ({page}) => {
  slots = [redSlot(),null,null];
  const {open,sheet,scope,store} = await assignCoordination(page,false);
  const toggle = page.getByLabel('Interleave green practice');
  const prompt = page.locator('dialog.green-recall');
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await page.reload();
  await expect(toggle).toBeChecked();
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now()+60000)));
  async function red(count) {
    await startTimedRed(page,120000);
    for(let i=1;i<count;i++) await page.clock.fastForward(120000);
    if (count < 3) await page.locator('#home-btn').click();
    await expect(toggle).toBeVisible();
  }
  async function orange() {
    await startSeededGroup(open,sheet);
    await page.clock.fastForward(120000);
    await sheet.getByText('Finish group without rating',{exact:true}).click();
    await sheet.getByText('Home',{exact:true}).click();
  }
  await red(3);
  await orange();
  await red(1);
  await toggle.uncheck();
  await red(1);
  await orange();
  await page.reload();
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await red(1);
  await startSeededGroup(open,sheet);
  await sheet.getByText('Metronome',{exact:true}).click();
  await page.clock.fastForward(120000);
  await expect(prompt).toBeVisible();
  await expect(sheet.getByText('Metronome',{exact:true})).toHaveAttribute('aria-pressed','true');
  const cue = await prompt.locator('h2').innerText();
  expect(cue).toMatch(/^Play bars (1–5|5–10) from memory\.$/);
  const saved = await store.load(scope);
  await page.reload();
  await expect(prompt.locator('h2')).toHaveText(cue);
  await prompt.getByText('Easy').click();
  await expect(prompt).toBeHidden();
  expect(await store.load(scope)).toEqual(saved);
  await expect(toggle).toBeChecked();
  await expect(redExerciseButton(page)).toBeVisible();
});

test('green recall holds the next timed card without adding practice time',async({page})=>{
  await page.clock.install();
  await enableRecall(page);
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now()+60000)));
  for (let visit=0;visit<2;visit++) {
    await startTimedRed(page,120000);
    await page.clock.fastForward(120000);
    await page.clock.fastForward(120000);
    await expect(redExerciseButton(page)).toBeVisible();
  }
  await startTimedRed(page,120000);
  const prompt = page.locator('dialog.green-recall');
  await expect(prompt).toBeVisible();
  await page.clock.fastForward(180000);
  await prompt.getByText('Effort').click();
  await expect(prompt).toBeHidden();
  await expect(page.locator('#practice')).not.toHaveAttribute('inert','');
  await page.clock.fastForward(5000);
  await page.locator('#home-btn').click();
  await expect.poll(()=>uploads.map(row=>row.durationSeconds)).toEqual([360,360,125]);
});

const recallPrefix=(owner,generation)=>'apartmender:recall:k545-v1:'+owner+':'+(generation===undefined?'':generation+':');
const recallKey=recallPrefix(student,1);
function seedRecallTurn(input) {
  const {key,count=7,notify=true}=typeof input==='string'?{key:input}:input;
  for(let i=0;i<count;i++) localStorage.setItem(key+'set:'+crypto.randomUUID(),'1');
  if(notify) dispatchEvent(new StorageEvent('storage',{key}));
  return key;
}

test('green recall pauses for a peer turn, retries failed storage and masks on identity loss',async({page})=>{
  await page.clock.install();
  await enableRecall(page);
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now()+60000)));
  await startTimedRed(page,1000);
  const key=await page.evaluate(seedRecallTurn,recallKey);
  await page.evaluate(key=>{
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(name,value){
      if(name.startsWith(key+'rating:')) { Storage.prototype.setItem=set;throw Error('quota'); }
      return set.call(this,name,value);
    };
  },key);
  const prompt=page.locator('dialog.green-recall');
  await prompt.getByText('Easy').click();
  await expect(prompt.getByRole('alert')).toContainText('retry');
  await page.clock.fastForward(125000);
  await prompt.getByText('Retry save').click();
  await expect(prompt).toBeHidden();
  await expect(page.locator('#practice')).not.toHaveAttribute('inert','');
  await expect(page.locator('#practice-timer-value')).toHaveText('1:59');
  await page.evaluate(seedRecallTurn,recallKey);
  await page.evaluate(()=>{for(const cb of window.authListeners)cb('SIGNED_OUT',null);});
  await expect(prompt).toBeHidden();
  await expect(page.locator('#recall')).toBeHidden();
  expect(uploads).toHaveLength(0);
  await page.reload();
  await expect.poll(()=>uploads.map(row=>row.durationSeconds)).toEqual([1]);
});

for(const locks of [true,false]) test('green recall keeps a concurrent receipt and accepts one rating across two tabs, locks='+locks,async({page})=>{
  const peer=await page.context().newPage();
  if(!locks) await peer.addInitScript(()=>Object.defineProperty(navigator,'locks',{value:undefined}));
  await openStudent(peer);
  await enableRecall(page);
  await peer.reload();
  await expect(peer.getByLabel('Interleave green practice')).toBeChecked();
  const key=await page.evaluate(seedRecallTurn,recallKey);
  const dialog=tab=>tab.locator('dialog.green-recall');
  await expect(dialog(peer)).toBeVisible();
  await page.reload();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).locator('h2')).toHaveText(await dialog(peer).locator('h2').innerText());
  await Promise.all([page,peer].map((tab,index)=>tab.evaluate(({key,index})=>{
    window.ratingWrites=[];
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(name,value){
      if(name.startsWith(key+'rating:')) window.ratingWrites.push(value);
      return write.call(this,name,value);
    };
    if(index) localStorage.setItem(key+'set:late','1');
    document.querySelectorAll('dialog.green-recall button')[index]?.click();
  },{key,index})));
  for(const tab of [peer,page]) await expect(dialog(tab)).toBeHidden();
  const writes=(await Promise.all([page,peer].map(tab=>tab.evaluate(()=>window.ratingWrites)))).flat();
  expect(writes).toEqual([await page.evaluate(key=>localStorage.getItem(key+'rating:1'),key)]);
  await peer.evaluate(key=>{
    for(let n=0;n<6;n++) localStorage.setItem(key+'set:next'+n,'1');
  },key);
  await expect(dialog(page)).toBeVisible();
  await peer.close();
});

test('green recall lets a student leave a failed rating pending and return to Home',async({page})=>{
  await enableRecall(page);
  await page.evaluate(seedRecallTurn,recallKey);
  await page.reload();
  const dialog=page.locator('dialog.green-recall');
  await expect(dialog).toBeVisible();
  const cue=await dialog.locator('h2').innerText();
  await page.evaluate(()=>{Storage.prototype.setItem=()=>{throw Error('quota');};});
  await dialog.getByText('Easy').click();
  await dialog.getByText('Pause recall for this tab').click();
  await expect(redExerciseButton(page)).toBeVisible();
  await page.reload();
  await expect(dialog.locator('h2')).toHaveText(cue);
});

test('green recall defers a peer prompt until Warm Up closes and honors a failed opt-out locally',async({page})=>{
  await enableRecall(page);
  const toggle=page.getByLabel('Interleave green practice');
  await page.evaluate(()=>{
    document.querySelector('#home').hidden=true;
    document.querySelector('#warm-up').hidden=false;
  });
  await page.evaluate(seedRecallTurn,recallKey);
  const dialog=page.locator('dialog.green-recall');
  await expect(dialog).toBeHidden();
  await page.evaluate(()=>{
    document.querySelector('#warm-up').hidden=true;
    document.querySelector('#home').hidden=false;
  });
  await dialog.getByText('Easy').click();
  await expect(dialog).toBeHidden();
  await page.evaluate(()=>{
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(name,value){
      if(name.endsWith(':option')){Storage.prototype.setItem=write;throw Error('quota');}
      return write.call(this,name,value);
    };
  });
  await toggle.uncheck();
  await expect(page.locator('#recall')).toContainText('paused in this tab');
  await page.evaluate(seedRecallTurn,recallKey);
  await expect(dialog).toBeHidden();
});

for(const activity of ['warm-up','ear-training']) test('green recall is actionable when reopening a saved '+activity+' route',async({page})=>{
  await enableRecall(page);
  await page.evaluate(seedRecallTurn,recallKey);
  await page.route('**/rpc/student_'+activity.replace('-','_')+'_v1',route=>route.fulfill({json:{enabled:true}}));
  await page.evaluate(activity=>history.replaceState(null,'','#'+activity+'/student'),activity);
  await page.reload();
  const dialog=page.locator('dialog.green-recall');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#home')).toBeVisible();
  await dialog.getByText('Easy').click();
  await expect(dialog).toBeHidden();
});

for (const outcome of ['hard_revoked','missing_identity']) test('green recall cleans only the rejected generation from Weekly Summary on '+outcome,async({page})=>{
  const prefix=recallPrefix(student);
  await seedBothQueues(page);
  await page.evaluate(prefix=>{
    for(const n of [1,2]) localStorage.setItem(prefix+n+':option','{}');
  },prefix);
  await page.route('**/rpc/student_ingest_practice_session_v1',route=>route.fulfill({json:{contractVersion:1,outcome}}));
  await page.goto(site.origin+'/login/practice/weekly-summary/');
  await expect.poll(()=>page.evaluate(prefix=>[1,2].map(n=>localStorage.getItem(prefix+n+':option')),prefix)).toEqual([null,'{}']);
});

test('green recall masks an actor mismatch on activity refresh without an auth callback',async({page})=>{
  await enableRecall(page);
  const key=await page.evaluate(seedRecallTurn,recallKey);
  await expect(page.locator('dialog.green-recall')).toBeVisible();
  await page.evaluate(()=>{
    window.testUser={id:crypto.randomUUID()};
    sessionStorage.setItem('test-actor',window.testUser.id);
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('dialog.green-recall')).toBeHidden();
  await expect(page.locator('#pieces-section')).toBeHidden();
  expect(await page.evaluate(key=>localStorage.getItem(key+'rating:1'),key)).toBeNull();
});

test('green recall clears obsolete progress on verified generation change',async({page})=>{
  await enableRecall(page);
  const key=await page.evaluate(seedRecallTurn,recallKey);
  await page.route('**/rpc/student_practice_generation_v1',route=>route.fulfill({json:{contractVersion:1,outcome:'generation',credentialGeneration:2}}));
  await page.reload();
  await expect(redExerciseButton(page)).toBeVisible();
  expect(await page.evaluate(key=>Object.keys(localStorage).some(name=>name.startsWith(key)),key)).toBe(false);
});

test('green recall is blocked when Weekly Summary learns of disablement without BroadcastChannel', async({page,context})=>{
  const peer=await context.newPage();
  await openStudent(peer);
  await enableRecall(page);
  await page.evaluate(seedRecallTurn,recallKey);
  await expect(page.locator('dialog.green-recall')).toBeVisible();
  await seedBothQueues(page);
  await peer.addInitScript(()=>{ window.BroadcastChannel=undefined; });
  await peer.route(/\/rpc\/student_ingest_practice_session_v[12]$/,route=>route.fulfill({json:{
    contractVersion:route.request().postDataJSON().payload.eventVersion,outcome:'disabled'
  }}));
  await peer.goto(site.origin+'/login/practice/weekly-summary/');
  await expect(page.locator('dialog.green-recall')).toBeHidden();
  await expect(page.locator('#pieces-section')).toBeHidden();
  await peer.close();
});

test('green recall is masked during Orange identity revalidation including peer draws',async({page})=>{
  const {open,sheet}=await assignCoordination(page,false);
  await page.getByLabel('Interleave green practice').check();
  await startSeededGroup(open,sheet);
  await page.route('**/rpc/apply_orange_progress_v1',async route=>{
    await page.evaluate(()=>{window.heldAuth=new Promise(()=>{});});
    await route.fulfill({status:401,json:{}});
  });
  await sheet.getByText('Correct',{exact:true}).click();
  const cancel=page.getByText('Stop checking');
  await expect(cancel).toBeVisible();
  await page.evaluate(seedRecallTurn,recallKey);
  await expect(page.locator('dialog.green-recall')).toBeHidden();
  await cancel.click();
  await expect(page.locator('#pieces-section')).toBeHidden();
  await expect(page.locator('dialog.green-recall')).toBeHidden();
});

test('New Material shows Retry instead of day one when the saved schedule is inaccessible',async({page})=>{
  const {root,open,click} = await assignMaterial(page);
  await page.evaluate(({student,id})=>{
    localStorage.setItem('apartmender.material.v1.'+student+'.1.'+id+'.46',
      JSON.stringify({day:9,date:1,visits:1}));
    const disk = localStorage;
    Object.defineProperty(window,'localStorage',{configurable:true,get(){throw Error('denied');}});
    window.restoreProgress = ()=>Object.defineProperty(window,'localStorage',{value:disk});
  },{student,id:slots[2].instructionId});
  await open();
  await expect(root).toContainText('Saved progress unavailable');
  await expect(root.getByRole('button',{name:/Bars/})).toHaveCount(0);
  await page.evaluate(()=>window.restoreProgress());
  await click('Retry');
  await expect(root.getByRole('button',{name:/Bars 46/})).toBeDisabled();
  await expect(root).toContainText('To be classified');
  await expect(root.getByRole('button',{name:/Bars 50/})).toBeEnabled();
});

test('New Material drains a pause before another tab starts and requires Resume on return',async({page})=>{
  const other = await practicePeer(page);
  const {root,open,click} = await assignMaterial(page);
  await open();
  await click(/Bars 46/);
  await click('Start');
  await expect(root).toContainText('Pause');
  await page.clock.fastForward(3500);
  await injectJournalFault(page,{write:'pause',fault:'delay'});
  const opening = startPeer(other);
  await waitForHeldWrite(page);
  await expect(root.getByRole('button',{name:'Resume'})).toBeDisabled();
  await expect(other.locator('#practice')).toBeHidden();
  await acknowledgeWrite(page);
  await opening;
  await page.clock.fastForward(6000);
  await foreground(page);
  await pausedTab(other,true);
  await page.clock.fastForward(2000);
  await click('Resume');
  await expect(root).toContainText('Pause');
  await page.clock.fastForward(2000);
  await click('Finish visit');
  await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([5]);
});

test('New Material stops when a delayed peer visit reveals a rest day',async({page})=>{
  const peer = await practicePeer(page);
  const {root,open,click} = await assignMaterial(page,new Date('2026-12-20T12:00:00Z'));
  const key = 'apartmender.material.v1.'+student+'.1.'+slots[2].instructionId+'.46';
  const date = await page.evaluate(()=>Math.floor(Date.now()/86400000));
  await page.evaluate(({key,date})=>localStorage.setItem(key,JSON.stringify({day:2,date:date-2,visits:1})),{key,date});
  await open();
  await click(/Bars 46/);
  await click('Start');
  await expect(root).toContainText('Pause');
  await page.clock.fastForward(2400);
  await peer.evaluate(({key,date})=>localStorage.setItem(key+'.visit.late',String(date-1)),{key,date});
  await expect(root).toBeHidden();
  await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([2]);
  await open();
  await expect(root.getByRole('button',{name:/Bars 46/})).toContainText('Rest');
});

test('New Material cleans an old generation on a fresh login without the revoked tab',async({page})=>{
  const prefix = 'apartmender.material.v1.'+student+'.';
  await page.evaluate(prefix=>{
    for (const gen of [1,2]) localStorage.setItem(prefix+gen+'.zone','UTC');
  },prefix);
  await page.route('**/rpc/student_practice_generation_v1',route=>route.fulfill({json:{
    contractVersion:1,outcome:'generation',credentialGeneration:2,
  }}));
  await page.reload();
  await expect(page.getByRole('button',{name:/Slot 1 .*Left hand/})).toBeVisible();
  expect(await page.evaluate(prefix=>[1,2].map(gen=>localStorage.getItem(prefix+gen+'.zone')),prefix)).toEqual([null,'UTC']);
});

test('New Material retries a failed purge on Login without signing back in',async({page})=>{
  const key = 'apartmender.material.v1.'+student+'.1.zone';
  await page.evaluate(async({key,student})=>{
    const {clearMaterial} = await import('/login/practice/material-storage.js');
    localStorage.setItem(key,'UTC');
    Storage.prototype.removeItem = ()=>{throw Error('denied');};
    clearMaterial(student,1);
  },{key,student});
  await page.route('**/login/login.js*',route=>route.fulfill({contentType:'text/javascript',body:''}));
  await page.goto(site.origin+'/login/');
  await expect.poll(()=>page.evaluate(key=>localStorage.getItem(key),key)).toBeNull();
});

test('New Material accepts Resume just before expiry even when the checkpoint settles later',async({page})=>{
  const {root,open,click} = await assignMaterial(page,new Date('2026-12-20T12:00:00Z'));
  await open();
  await click(/Bars 46/);
  await page.clock.pauseAt(new Date('2026-12-20T12:01:00Z'));
  await click('Start');
  await expect(root).toContainText('Pause');
  await page.clock.fastForward(2500);
  await click('Pause');
  await page.clock.fastForward(dayMs-1);
  await injectJournalFault(page,{write:'unpaused',fault:'delay'});
  await click('Resume');
  await releaseDelayedWrite(page,500);
  await expect(root).toContainText('Pause');
  await page.clock.fastForward(2000);
  await click('Finish visit');
  await expect.poll(()=>uploads.map(event=>event.durationSeconds)).toEqual([4]);
});

test('New Material cannot retry an older tab’s direction after a new generation signs in',async({page})=>{
  const {root,open} = await assignMaterial(page);
  await open();
  const key = 'apartmender.material.v1.'+student+'.';
  await page.evaluate(key=>{
    const set = Storage.prototype.setItem;
    window.restoreWrites = ()=>{ Storage.prototype.setItem = set; };
    Storage.prototype.setItem = function(name,value) {
      if (name.startsWith(key+'1.')) throw Error('quota');
      return set.call(this,name,value);
    };
    localStorage.setItem(key+'2.zone','UTC');
  },key);
  await root.getByLabel('Bars 46–49 direction').selectOption('backward');
  await expect(root).toContainText('unsaved');
  const peer = await practicePeer(page);
  await peer.route('**/rpc/student_practice_generation_v1',route=>route.fulfill({json:{
    contractVersion:1,outcome:'generation',credentialGeneration:2,
  }}));
  await peer.reload();
  await expect(root).toBeHidden();
  await page.evaluate(()=>window.restoreWrites());
  await page.clock.fastForward(1000);
  expect(await peer.evaluate(key=>Object.keys(localStorage).filter(k=>k.startsWith(key)),key)).toEqual([key+'2.zone']);
});

test('New Material stops an outdated chooser when Start learns of a newer generation',async({page})=>{
  const {root,open,click} = await assignMaterial(page);
  await open();
  await root.getByLabel('Bars 46–49 direction').selectOption('backward');
  await click(/Bars 46/);
  await page.route('**/rpc/student_practice_generation_v1',route=>route.fulfill({json:{
    contractVersion:1,outcome:'generation',credentialGeneration:2,
  }}));
  await click('Start');
  await expect(root).toBeHidden();
  await expect(page.locator('#pieces-section')).toBeHidden();
  expect(await page.evaluate(student=>Object.keys(localStorage).filter(key=>key.startsWith('apartmender.material.v1.'+student+'.1.')),student)).toEqual([]);
  expect(uploads).toEqual([]);
});

test('New Material blocks an account denial even when the rejected upload predates the active generation',async({page})=>{
  const peer = await practicePeer(page);
  await page.route('**/rpc/student_practice_generation_v1',route=>route.fulfill({json:{
    contractVersion:1,outcome:'generation',credentialGeneration:2,
  }}));
  const {root,open} = await assignMaterial(page);
  await open();
  await root.getByLabel('Bars 46–49 direction').selectOption('backward');
  await peer.evaluate(async student=>{
    const {notifyPracticeTabs} = await import('/login/practice/revocation.js?material=1&recall=1');
    notifyPracticeTabs(null,student,'hard_revoked',1);
  },student);
  await expect(root).toBeHidden();
  await expect(page.locator('#pieces-section')).toBeHidden();
  const key = 'apartmender.material.v1.'+student+'.2.'+slots[2].instructionId+'.46.direction';
  expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).value,key)).toBe('backward');
});

function restoreAsAnotherStudent() {
  dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
  sessionStorage.setItem('test-actor',crypto.randomUUID());
  window.heldAuth=new Promise(()=>{});
  dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
}

test('green recall is hidden before a cached Home can restore for another student',async({page})=>{
  await enableRecall(page);
  const key=await page.evaluate(seedRecallTurn,recallKey);
  await expect(page.locator('dialog.green-recall')).toBeVisible();
  await page.evaluate(restoreAsAnotherStudent);
  expect(await page.evaluate(key=>{
    return [document.querySelector('dialog.green-recall').open, localStorage.getItem(key+'rating:1')];
  },key)).toEqual([false,null]);
});

test('green recall checks the current student before rating without an auth callback',async({page})=>{
  await enableRecall(page);
  const key=await page.evaluate(seedRecallTurn,recallKey);
  await page.evaluate(()=>sessionStorage.setItem('test-actor',crypto.randomUUID()));
  await page.locator('dialog.green-recall').getByText('Easy').click();
  await expect(page.locator('dialog.green-recall')).toBeHidden();
  expect(await page.evaluate(key=>localStorage.getItem(key+'rating:1'),key)).toBeNull();
});

test('green recall defers a peer prompt until leaving New Material',async({page})=>{
  await enableRecall(page);
  const {root,open,click}=await assignMaterial(page);
  await open();
  await click(/Bars 46/);
  await click('Start');
  await expect(root).toContainText('Pause');
  await page.evaluate(seedRecallTurn,recallKey);
  const dialog=page.locator('dialog.green-recall');
  await expect(dialog).toBeHidden();
  await page.route('**/rpc/student_practice_slots_v1',route=>route.abort());
  await click('Finish visit');
  await expect(dialog).toBeVisible();
});

test('ordinary Student Home clears on sign-out without a recall assignment',async({page})=>{
  await page.evaluate(()=>{for(const cb of window.authListeners)cb('SIGNED_OUT',null);});
  await expect(page.locator('#pieces-section')).toBeHidden();
  await expect(page.locator('[data-practice-piece]')).toHaveCount(0);
});

test('green recall allows rating retry after a transient local login error',async({page})=>{
  await enableRecall(page);
  const key=await page.evaluate(seedRecallTurn,recallKey);
  const dialog=page.locator('dialog.green-recall');
  await page.evaluate(()=>{window.heldAuth={error:{status:503}};});
  await dialog.getByText('Easy').click();
  await expect(dialog).toContainText('Could not verify this login');
  expect(await page.evaluate(key=>localStorage.getItem(key+'rating:1'),key)).toBeNull();
  await page.evaluate(()=>{delete window.heldAuth;});
  await dialog.getByText('Retry save').click();
  await expect(dialog).toBeHidden();
  await expect(redExerciseButton(page)).toBeVisible();
  expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key+'rating:1')).rating,key)).toBe('Easy');
});

test('green recall credits an Orange timeout on departure before the next render',async({page})=>{
  const {open,sheet}=await assignCoordination(page,false);
  await page.getByLabel('Interleave green practice').check();
  await startSeededGroup(open,sheet);
  await page.evaluate(seedRecallTurn,{key:recallKey,count:6,notify:false});
  const result=await page.evaluate(key=>{
    const expired=performance.now()+120000;
    performance.now=()=>expired;
    dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
    return [Object.keys(localStorage).filter(k=>k.startsWith(key+'set:')).length,document.querySelector('dialog.green-recall').open];
  },recallKey);
  expect(result).toEqual([7,false]);
});

test('green recall hides idle Home on departure before a different login returns',async({page})=>{
  await enableRecall(page);
  await page.evaluate(restoreAsAnotherStudent);
  expect(await page.evaluate(()=>{
    return [document.querySelector('#recall').hidden,document.querySelector('#pieces-section').hidden];
  })).toEqual([true,true]);
});

test('green recall erases only obsolete records on a live generation advance',async({page})=>{
  await enableRecall(page);
  const old=recallKey+'option';
  const recent=old.replace(':1:option',':2:option');
  await page.evaluate(key=>localStorage.setItem(key,'{}'),recent);
  await page.route('**/rpc/student_practice_generation_v1',route=>route.fulfill({json:{contractVersion:1,outcome:'generation',credentialGeneration:2}}));
  await redExerciseButton(page).click();
  await expect(page.locator('#pieces-section')).toBeHidden();
  expect(await page.evaluate(keys=>keys.map(k=>localStorage.getItem(k)),[old,recent])).toEqual([null,'{}']);
});

test('green recall switch cannot change another student preference without an auth callback',async({page})=>{
  await enableRecall(page);
  await page.evaluate(()=>sessionStorage.setItem('test-actor',crypto.randomUUID()));
  await page.getByLabel('Interleave green practice').uncheck();
  await expect(page.locator('#pieces-section')).toBeHidden();
  expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key+'option')).enabled,recallKey)).toBe(true);
});

async function mountTestRecall(page,owner,generation,count,verification='verified') {
  await page.evaluate(async({key,owner,generation,count,verification})=>{
    const {mountRecall}=await import('/login/practice/green-recall.js');
    const root=document.createElement('div');
    document.querySelector('#home').append(root);
    window.testVerification=verification;
    const recall=mountRecall(owner,generation,root,{onPromptChange(){},independentActivity:()=>false,verifySession:async()=>window.testVerification});
    localStorage.setItem(key+'option',JSON.stringify({enabled:true,seed:0,frozen:0}));
    recall.configure(true);
    for(let i=0;i<count;i++)recall.credit(i);
    window.testRecall=recall;
  },{key:recallPrefix(owner,generation),owner,generation,count,verification});
}

test('green recall resumes a masked continuation once when another tab rated',async({page})=>{
  await mountTestRecall(page,'fixture',1,6);
  const result=await page.evaluate(async key=>{
    const recall=window.testRecall;
    let resumed=0;
    recall.complete(()=>resumed++);
    await Promise.resolve();
    recall.mask();
    const id=JSON.parse(localStorage.getItem(key+'draw:1'));
    localStorage.setItem(key+'rating:1',JSON.stringify({turn:1,id,rating:'Easy',interval:4}));
    recall.unmask();
    await recall.reconcile();
    return [resumed,recall.active()];
  },recallPrefix('fixture',1));
  expect(result).toEqual([1,false]);
});

for (const color of ['red','orange']) test('green recall checks the student at the '+color+' deadline',async({page})=>{
  if(color==='red'){
    await page.clock.install();
    await enableRecall(page);
    await startTimedRed(page,1000);
  } else {
    const {open,sheet}=await assignCoordination(page,false);
    await page.getByLabel('Interleave green practice').check();
    await startSeededGroup(open,sheet);
  }
  await page.evaluate(seedRecallTurn,{key:recallKey,count:6,notify:false});
  await page.evaluate(()=>sessionStorage.setItem('test-actor',crypto.randomUUID()));
  await page.clock.fastForward(120000);
  await expect(page.locator('#pieces-section')).toBeHidden();
  await expect(page.locator('dialog.green-recall')).toBeHidden();
  expect(await page.evaluate(key=>Object.keys(localStorage).filter(k=>k.startsWith(key+'set:')).length,recallKey)).toBe(6);
});

test('green recall saves a verified opt-out even if an independent activity opens',async({page})=>{
  await enableRecall(page);
  await page.evaluate(()=>{window.heldAuth=new Promise(r=>{window.finishAuth=r;});});
  await page.getByLabel('Interleave green practice').uncheck();
  await page.evaluate(student=>{
    document.querySelector('#warm-up').hidden=false;
    window.finishAuth({data:{session:{user:{id:student}}}});
  },student);
  await expect.poll(()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k+'option')).enabled,recallKey)).toBe(false);
});

test('green recall restores idle Home offline only for the same login',async({page,context})=>{
  await enableRecall(page);
  await context.setOffline(true);
  await page.evaluate(()=>{
    dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
    dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
  });
  await expect(redExerciseButton(page)).toBeVisible();
  await expect(page.getByLabel('Interleave green practice')).toBeChecked();
});

test('green recall clears durable queues when the initial read had to fall back to memory',async({page})=>{
  await seedBothQueues(page);
  await page.addInitScript(()=>{
    if(sessionStorage.failedInitialRead) return;
    sessionStorage.failedInitialRead='1';
    const get=IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get=function(...args){
      if(this.name!=='students')return get.apply(this,args);
      IDBObjectStore.prototype.get=get;
      throw new Error('one failed read');
    };
  });
  await page.clock.install();
  await enableRecall(page);
  await page.route('**/rpc/student_ingest_practice_session_v2',route=>route.fulfill({json:{contractVersion:2,outcome:'hard_revoked'}}));
  await startTimedRed(page,3000);
  await page.locator('#home-btn').click();
  await expect(page.locator('#pieces-section')).toBeHidden();
  await page.unroute('**/rpc/student_ingest_practice_session_v2');
  const sent=[];
  await page.route(/\/rpc\/student_ingest_practice_session_v[12]$/,route=>{
    const event=route.request().postDataJSON().payload;
    sent.push(event.durationSeconds);
    return route.fulfill({json:{contractVersion:event.eventVersion,outcome:'accepted',eventId:event.eventId}});
  });
  await page.goto(site.origin+'/login/practice/weekly-summary/');
  await page.goto(site.origin+'/login/practice/');
  await startTimedRed(page,4000);
  await page.locator('#home-btn').click();
  await expect.poll(()=>sent).toEqual([4]);
});

test('green recall preserves a Red timeout through pagehide during a held login check',async({page})=>{
  await page.clock.install();
  await enableRecall(page);
  await startTimedRed(page,1000);
  await page.evaluate(seedRecallTurn,{key:recallKey,count:6,notify:false});
  await page.evaluate(()=>{window.heldAuth=new Promise(()=>{});});
  await page.clock.fastForward(120000);
  await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
  await page.reload();
  await expect(page.locator('dialog.green-recall h2')).toContainText('from memory');
});

for (const initial of [0,6]) test('green recall pauses on temporary login failure and credits once after revalidation '+initial,async({page})=>{
  await page.clock.install();
  await enableRecall(page);
  await startTimedRed(page,1000);
  await page.evaluate(({key,initial})=>{
    for(let i=0;i<initial;i++)localStorage.setItem(key+'set:'+i,'1');
    window.heldAuth={error:{status:503}};
  },{key:recallKey,initial});
  await page.clock.fastForward(119000);
  const dialog=page.locator('dialog.green-recall');
  await expect(dialog).toContainText('Could not verify');
  await expect(page.locator('#practice')).toHaveAttribute('inert','');
  await page.evaluate(()=>{
    delete window.heldAuth;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  if(initial===6)await expect(dialog).toContainText('from memory');
  else await expect(dialog).toBeHidden();
  expect(await page.evaluate(key=>Object.keys(localStorage).filter(k=>k.startsWith(key+'set:')).length,recallKey)).toEqual(initial+1);
});

test('green recall replay offers Retry when an accepted turn has no continuation',async({page})=>{
  await mountTestRecall(page,'replay',1,7,'retry');
  await page.evaluate(()=>window.testRecall.afterAcceptance());
  const dialog=page.locator('dialog.green-recall[open]');
  await expect(dialog).toContainText('Could not verify');
  await page.evaluate(()=>{window.testVerification='verified';});
  await dialog.getByText('Retry save').click();
  await expect(dialog).toContainText('from memory');
});

for(const activity of ['warm-up','ear-training'])test('green recall keeps Home hidden on cached '+activity+' restore',async({page})=>{
  await page.route('**/rpc/student_'+activity.replace('-','_')+'_v1',route=>route.fulfill({json:{enabled:true}}));
  await enableRecall(page);
  await page.getByRole('button',{name:activity==='warm-up'?'Warm Up':'Ear Training',exact:true}).click();
  await expect(page.locator('#home')).toBeHidden();
  await page.evaluate(()=>{
    dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
    dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
  });
  await expect(page.locator('#pieces-section')).toHaveJSProperty('hidden',false);
  await expect(page.locator('#home')).toBeHidden();
  await expect(page.locator('#'+activity)).toBeVisible();
});

test('green recall keeps Orange 4 and Red 10 available after both overlapping cues',async({page})=>{
  slots[0]=redSlot();
  const {store,scope,open,sheet}=await assignCoordination(page,false,4);
  const snapshot=await store.load(scope);
  snapshot.groups[18].graduated=true;
  snapshot.groups[18].stage='retrieve';
  snapshot.groups[18].graduationDay='2026-02-01';
  snapshot.groups[4]={...snapshot.groups[4],stage:'chain',graduated:false,start:4,streak:2};
  delete snapshot.groups[4].graduationDay;
  store.seed(scope,snapshot);
  await page.getByLabel('Interleave green practice').check();
  const cues=new Set();
  for(let turn=0;turn<2;turn++){
    await page.evaluate(seedRecallTurn,recallKey);
    const dialog=page.locator('dialog.green-recall');
    await expect(dialog).toBeVisible();
    cues.add(await dialog.locator('h2').textContent());
    await dialog.getByText('Mistake',{exact:true}).click();
    await expect(dialog).toBeHidden();
  }
  expect(cues.size).toBe(2);
  expect(await store.load(scope)).toEqual(snapshot);
  await startTimedRed(page,1000);
  await expect(page.locator('#card-meta')).toContainText('m. 10 ·');
  await page.locator('#home-btn').click();
  await startSeededGroup(open,sheet);
  await expect(sheet).toContainText('Play bars 4–4');
});

test('green recall allows permanent opt-out when rating storage is blocked',async({page})=>{
  await enableRecall(page);
  await page.evaluate(seedRecallTurn,recallKey);
  const dialog=page.locator('dialog.green-recall');
  await page.evaluate(()=>{indexedDB.open=()=>{throw Error('blocked');};});
  await dialog.getByText('Easy').click();
  await dialog.getByText('Pause recall for this tab').click();
  const toggle=page.getByLabel('Interleave green practice');
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await expect(toggle).toBeEnabled();
  await page.reload();
  await expect(toggle).not.toBeChecked();
  await expect(dialog).toBeHidden();
  await toggle.check();
  await expect(dialog).toBeVisible();
});

test('green recall preserves a completed set on logout during a held login check',async({page})=>{
  await page.clock.install();
  await enableRecall(page);
  await startTimedRed(page,1000);
  await page.evaluate(()=>{window.heldAuth=new Promise(()=>{});});
  await page.clock.fastForward(120000);
  await page.locator('#home-btn').click();
  await expect(page.locator('#logout')).toBeVisible();
  expect(await page.evaluate(key=>{
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=()=>{throw Error('quota');};
    let warned=false;
    window.confirm=()=>{warned=true;return false;};
    document.querySelector('#logout').click();
    if(!warned)throw Error('Lost pending set without warning');
    Storage.prototype.setItem=write;
    window.confirm=()=>true;
    document.querySelector('#logout').click();
    return Object.keys(localStorage).filter(k=>k.startsWith(key+'set:')).length;
  },recallKey)).toBe(1);
});

test('green recall masks a returning cue and lets the student leave a stalled check',async({page})=>{
  await enableRecall(page);
  await page.evaluate(seedRecallTurn,recallKey);
  const dialog=page.locator('dialog.green-recall');
  await expect(dialog).toContainText('from memory');
  await page.evaluate(()=>{
    window.heldAuth=new Promise(r=>{window.finishAuth=r;});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(dialog.locator('h2')).toHaveText('Checking login…');
  await expect(dialog.getByText('Easy')).toBeHidden();
  await dialog.getByText('Pause recall for this tab').click();
  await page.evaluate(student=>window.finishAuth({data:{session:{user:{id:student}}}}),student);
  await expect(redExerciseButton(page)).toBeVisible();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(dialog).toContainText('from memory');
});

test('green recall lets a student pause a held seventh set without losing it',async({page})=>{
  await page.clock.install();
  await enableRecall(page);
  await startTimedRed(page,1000);
  await page.evaluate(seedRecallTurn,{key:recallKey,count:6,notify:false});
  await page.evaluate(()=>{window.heldAuth=new Promise(()=>{});});
  await page.clock.fastForward(120000);
  const dialog=page.locator('dialog.green-recall');
  await dialog.getByText('Pause recall for this tab').click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#practice')).not.toHaveAttribute('inert','');
  await page.reload();
  await expect(dialog).toContainText('from memory');
});

for (const cutoff of [0,1]) test('green recall guards a peer turn during timed handoff and preserves credits beyond cutoff '+cutoff,async({page})=>{
  await mountTestRecall(page,'handoff',2,6);
  const result=await page.evaluate(async({key,cutoff})=>{
    const recall=window.testRecall;
    let resolve;
    window.testVerification=new Promise(r=>{resolve=r;});
    document.dispatchEvent(new Event('visibilitychange'));
    recall.credit(6);
    recall.reconcile();
    const cue=document.querySelector('dialog[open] h2').textContent;
    recall.complete();
    recall.invalidate(cutoff);
    resolve('verified');
    await Promise.resolve();
    return [cue,recall.active(),Object.keys(localStorage).filter(k=>k.startsWith(key+'set:')).length];
  },{key:recallPrefix('handoff',2),cutoff});
  expect(result).toEqual(['Checking login…',false,8]);
});

for (const outcome of [401,403,'disabled','password_change_required']) test('green recall preserves the seventh set on delayed upload '+outcome,async({page})=>{
  await page.clock.install();
  await enableRecall(page);
  let release,started;
  const pending=new Promise(r=>release=r), posted=new Promise(r=>started=r);
  await page.route('**/rpc/student_ingest_practice_session_v2',async route=>{
    started();
    await pending;
    if(outcome===401) return route.fulfill({status:401,json:{message:'Expired'}});
    if(outcome===403) return route.fulfill({status:403,json:{code:'42501'}});
    await route.fulfill({json:{contractVersion:2,outcome}});
  });
  await startTimedRed(page,3000);
  await page.locator('#home-btn').click();
  await posted;
  await expect(page.locator('#home')).toBeVisible();
  await page.evaluate(seedRecallTurn,{key:recallKey,count:6,notify:false});
  await startTimedRed(page,1000);
  await page.evaluate(()=>{window.heldAuth=new Promise(()=>{});});
  await page.clock.fastForward(120000);
  const dialog=page.locator('dialog.green-recall');
  await expect(dialog).toBeVisible();
  release();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#sync-status')).toContainText(typeof outcome==='number'?'Sign in again':'Account access has changed');
  await expect(page.locator('#pieces-section')).toBeHidden();
  expect(await page.evaluate(k=>Object.keys(localStorage).filter(key=>key.startsWith(k+'set:')).length,recallKey)).toBe(7);
});

test('green recall verifies a peer cue during focus-only timing transfer',async({page})=>{
  const peer=await practicePeer(page);
  await enableRecall(page);
  await peer.reload();
  await redExerciseButton(page).click();
  await expect(page.locator('#practice')).toBeVisible();
  await peer.evaluate(seedRecallTurn,{key:recallKey,count:6,notify:false});
  await redExerciseButton(peer).click();
  await expect(peer.locator('#practice')).toBeVisible();
  await pausedTab(page,true);
  await page.evaluate(()=>{
    sessionStorage.setItem('test-actor',crypto.randomUUID());
    window.heldAuth=new Promise(()=>{});
  });
  await peer.evaluate(seedRecallTurn,{key:recallKey,count:1,notify:false});
  await foreground(page);
  await pausedTab(peer,true);
  await expect(page.locator('dialog[open] h2')).toHaveText('Checking login…');
});

test('green recall a verified peer cutoff retires pending receipts before they can be rewritten',async({page})=>{
  const peer=await practicePeer(page);
  await page.clock.install();
  await enableRecall(page);
  await page.evaluate(seedRecallTurn,{key:recallKey,count:6,notify:false});
  await startTimedRed(page,1000);
  await page.evaluate(()=>{window.heldAuth=new Promise(()=>{});});
  await page.clock.fastForward(120000);
  const dialog=page.locator('dialog.green-recall');
  await expect(dialog).toBeVisible();
  await peer.route('**/rpc/student_practice_generation_v1',route=>route.fulfill({json:{
    contractVersion:1,outcome:'generation',credentialGeneration:2
  }}));
  await peer.reload();
  await expect(redExerciseButton(peer)).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#sync-status')).toContainText('Sign in again');
  expect(await page.evaluate(k=>Object.keys(localStorage).filter(key=>key.startsWith(k)),recallKey)).toEqual([]);
});

async function cacheUnsavedSet(page,{pauseAndReturnHome=false,storageBlocked=false,withMaterial=false,withOrange=false,generation=1}={}) {
  const recallKey=recallPrefix(student,generation);
  await enableRecall(page);
  const material=withMaterial ? await assignMaterial(page) : null;
  if(withOrange)await assignCoordination(page,false);
  else if(!withMaterial)await page.clock.install();
  await startTimedRed(page,1000);
  await page.evaluate(seedRecallTurn,{key:recallKey,count:6,notify:false});
  await page.evaluate(key=>{
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(name,value){
      if(name.startsWith(key+'set:')){window.failedSetWrite=true;throw Error('quota');}
      return write.call(this,name,value);
    };
    window.recoverStorage=()=>{Storage.prototype.setItem=write;};
  },recallKey);
  await page.clock.fastForward(120000);
  const dialog=page.locator('dialog.green-recall');
  await expect(dialog).toContainText('could not be saved');
  if(pauseAndReturnHome){
    await dialog.getByText('Pause recall for this tab').click();
    await page.locator('#home-btn').click();
    await expect(page.locator('#home')).toBeVisible();
  }
  await page.evaluate(blocked=>{
    dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
    if(!blocked)window.recoverStorage();
  },storageBlocked);
  const count=()=>page.evaluate(k=>Object.keys(localStorage).filter(key=>key.startsWith(k+'set:')).length,recallKey);
  const restore=()=>page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  async function expectSavedOnce(){
    if(!pauseAndReturnHome)await expect(dialog).toContainText('from memory');
    await expect.poll(count).toBe(7);
    if(pauseAndReturnHome)await expect(dialog).toBeHidden();
    await expectReloaded();
  }
  async function restoreUntil(endpoint,options){
    const release=await holdRequest(page,endpoint,options);
    const request=page.waitForRequest(endpoint);
    await restore();
    await request;
    return release;
  }
  async function recoverAndReload(){
    await page.evaluate(()=>window.recoverStorage());
    await expectReloaded();
  }
  async function expectReloaded(){
    await page.reload();
    await expect(dialog).toContainText('from memory');
    expect(await count()).toBe(7);
  }
  async function restoreAndWaitForAssignments(action=restore){
    const priorButton=await redExerciseButton(page).elementHandle();
    await action();
    await page.waitForFunction(button=>!button.isConnected,priorButton);
  }
  async function expectReceiptRetired(){
    await expect(page.locator('#sync-status')).toContainText('Sign in again');
    await expect(page.getByText('Recheck assignments')).toHaveCount(0);
  }
  return {count,restore,restoreUntil,expectReceiptRetired,expectSavedOnce,recoverAndReload,restoreAndWaitForAssignments,material};
}

for(const pauseAndReturnHome of [false,true])test('green recall cached receipt after storage failure, pauseAndReturnHome='+pauseAndReturnHome,async({page})=>{
  const cached=await cacheUnsavedSet(page,{pauseAndReturnHome});
  await cached.restore();
  await cached.expectSavedOnce();
});

test('green recall cached receipt stays hidden after an actor change',async({page})=>{
  const cached=await cacheUnsavedSet(page,{pauseAndReturnHome:true});
  await page.evaluate(()=>sessionStorage.setItem('test-actor',crypto.randomUUID()));
  await cached.restore();
  await expect(page.locator('#sync-status')).toContainText('Sign in again');
  expect(await cached.count()).toBe(6);
  await expect(page.locator('dialog.green-recall')).toBeHidden();
});

test('green recall cached receipt survives another departure before verification',async({page})=>{
  const cached=await cacheUnsavedSet(page,{pauseAndReturnHome:true});
  await page.evaluate(()=>{window.heldAuth=new Promise(r=>{window.finishRestore=r;});});
  await cached.restore();
  await page.evaluate(student=>{
    dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
    window.finishRestore({data:{session:{user:{id:student}}}});
  },student);
  await expect(page.locator('#pieces-section')).toBeHidden();
  expect(await cached.count()).toBe(6);
  await cached.restore();
  await cached.expectSavedOnce();
});

test('green recall cached receipt retries a temporary login error on reconnect',async({page})=>{
  const cached=await cacheUnsavedSet(page,{pauseAndReturnHome:true});
  await page.evaluate(()=>{window.heldAuth={error:{status:503}};});
  await cached.restore();
  await expect(page.getByText('Recheck assignments')).toBeVisible();
  expect(await cached.count()).toBe(6);
  await page.evaluate(()=>{delete window.heldAuth;dispatchEvent(new Event('online'));});
  await cached.expectSavedOnce();
});

async function notifyPasswordRecovery(page){
  await page.evaluate(student=>{
    for(const cb of window.authListeners)cb('PASSWORD_RECOVERY',{user:{id:student}});
  },student);
}

for(const callback of [false,true])test('green recall cached receipt waits for password recovery, callback='+callback,async({page})=>{
  const cached=await cacheUnsavedSet(page,{pauseAndReturnHome:true});
  const recovery='apartmender-auth-session-recovery-'+student;
  await page.evaluate(k=>localStorage.setItem(k,JSON.stringify({version:1,operationId:'test',phase:'setup'})),recovery);
  await cached.restore();
  const retry=page.getByText('Recheck assignments');
  await expect(retry).toBeVisible();
  await expect(page.locator('#pieces-section')).toBeHidden();
  expect(await cached.count()).toBe(6);
  if(callback)await notifyPasswordRecovery(page);
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('#sync-status')).toContainText('Sign in again');
  expect(await cached.count()).toBe(6);
  await page.evaluate(k=>localStorage.removeItem(k),recovery);
  await retry.click();
  await cached.expectSavedOnce();
});

for(const pauseAndReturnHome of [false,true])test('green recall cached receipt survives recovery during assignment refresh, Home='+pauseAndReturnHome,async({page})=>{
  const cached=await cacheUnsavedSet(page,{storageBlocked:true,pauseAndReturnHome});
  const release=await cached.restoreUntil('**/rpc/student_practice_slots_v1');
  await notifyPasswordRecovery(page);
  await page.evaluate(()=>window.recoverStorage());
  release();
  await expect(page.locator('#pieces-section')).toBeHidden();
  expect(await cached.count()).toBe(6);
  await page.getByText('Recheck assignments').click();
  await expect.poll(cached.count).toBe(7);
  await expect(page.locator('#pieces-section')).toBeHidden();
});

test('green recall cached receipt retires on an actor change during the credential read',async({page})=>{
  const cached=await cacheUnsavedSet(page,{pauseAndReturnHome:true});
  await notifyPasswordRecovery(page);
  const release=await cached.restoreUntil('**/rpc/student_practice_generation_v1');
  await page.evaluate(()=>sessionStorage.setItem('test-actor',crypto.randomUUID()));
  release();
  await expect(page.getByText('Recheck assignments')).toHaveCount(0);
  expect(await cached.count()).toBe(6);
  await expect(page.locator('#pieces-section')).toBeHidden();
});

test('green recall cached receipt retires if the assignment read confirms a different student',async({page})=>{
  const cached=await cacheUnsavedSet(page,{storageBlocked:true});
  const release=await cached.restoreUntil('**/rpc/student_practice_slots_v1');
  await page.evaluate(()=>sessionStorage.setItem('test-actor',crypto.randomUUID()));
  release();
  await cached.expectReceiptRetired();
  await page.evaluate(()=>{
    sessionStorage.removeItem('test-actor');
    window.recoverStorage();
    dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
  });
  expect(await cached.count()).toBe(6);
});

test('green recall cached receipt waits on a second departure during assignment refresh',async({page})=>{
  const cached=await cacheUnsavedSet(page,{storageBlocked:true});
  const release=await cached.restoreUntil('**/rpc/student_practice_slots_v1');
  await page.evaluate(()=>{
    sessionStorage.setItem('test-actor',crypto.randomUUID());
    window.recoverStorage();
    dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
  });
  release();
  expect(await cached.count()).toBe(6);
  await cached.restore();
  await expect(page.locator('#sync-status')).toContainText('Sign in again');
  expect(await cached.count()).toBe(6);
});

for(const action of ['toggle','slot'])test('green recall cached receipt retires when a different Student uses '+action,async({page})=>{
  const cached=await cacheUnsavedSet(page,{storageBlocked:true,pauseAndReturnHome:true});
  // Let the initial restore finish replacing the assignment buttons first.
  await cached.restoreAndWaitForAssignments();
  await page.evaluate(()=>sessionStorage.setItem('test-actor',crypto.randomUUID()));
  if(action==='toggle')await page.getByLabel('Interleave green practice').uncheck();
  else await redExerciseButton(page).click();
  await cached.expectReceiptRetired();
  expect(await cached.count()).toBe(6);
});

test('green recall cached receipt keeps a signed-out page empty until same-student retry',async({page})=>{
  const cached=await cacheUnsavedSet(page,{pauseAndReturnHome:true});
  await page.evaluate(()=>{window.heldAuth={error:{code:'session_not_found',status:401}};});
  await cached.restore();
  await expect(page.locator('#sync-status')).toContainText('Sign in again');
  await expect(page.locator('#name-display')).toHaveText('');
  await expect(page.locator('#piece-list')).toBeEmpty();
  expect(await cached.count()).toBe(6);
  await page.evaluate(()=>{delete window.heldAuth;});
  await page.getByText('Recheck assignments').click();
  await expect(page.getByText('Recheck assignments')).toHaveCount(0);
  await cached.expectSavedOnce();
});

test('green recall cached receipt survives password recovery with New Material open',async({page})=>{
  const cached=await cacheUnsavedSet(page,{pauseAndReturnHome:true,storageBlocked:true,withMaterial:true});
  await cached.restore();
  await cached.material.open();
  await expect(cached.material.root).toBeVisible();
  await notifyPasswordRecovery(page);
  await expect(cached.material.root).toBeHidden();
  expect(await cached.count()).toBe(6);
  await page.evaluate(()=>window.recoverStorage());
  await page.getByText('Recheck assignments').click();
  await cached.expectSavedOnce();
});

test('green recall cached receipt saves offline without an assignment response',async({page})=>{
  const cached=await cacheUnsavedSet(page,{pauseAndReturnHome:true,storageBlocked:true});
  const release=await cached.restoreUntil('**/rpc/student_practice_slots_v1');
  await page.evaluate(()=>window.recoverStorage());
  await page.getByText('Recheck assignments').click();
  await expect.poll(cached.count).toBe(7);
  release();
});

test('green recall cached receipt retires on a verified activity actor change',async({page})=>{
  const cached=await cacheUnsavedSet(page,{pauseAndReturnHome:true,storageBlocked:true});
  const release=await cached.restoreUntil('**/rpc/student_practice_slots_v1');
  await page.evaluate(()=>{
    window.testUser={id:crypto.randomUUID()};
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await cached.expectReceiptRetired();
  release();
  expect(await cached.count()).toBe(6);
});

test('green recall cached receipt does not hold a day-old memory timer open during login failure',async({page})=>{
  await useMemoryTiming(page);
  holdUploads=true;
  const cached=await cacheUnsavedSet(page);
  await page.clock.fastForward(dayMs);
  await page.evaluate(()=>{window.heldAuth={error:{status:503}};});
  await cached.restore();
  await expect(page.getByText('Recheck assignments')).toBeVisible();
  await page.evaluate(()=>{delete window.heldAuth;dispatchEvent(new Event('online'));});
  await expect.poll(()=>uploads.length).toBeGreaterThan(0);
  expect(uploads[0].durationSeconds).toBe(120);
  await expect.poll(cached.count).toBe(7);
});

test('green recall cached receipt retries while an older login check is stalled',async({page})=>{
  const cached=await cacheUnsavedSet(page,{pauseAndReturnHome:true});
  await page.evaluate(()=>{window.heldAuth=new Promise(()=>{});});
  await cached.restore();
  const retry=page.getByText('Recheck assignments');
  await retry.click();
  await page.evaluate(()=>{delete window.heldAuth;dispatchEvent(new Event('online'));});
  await cached.expectSavedOnce();
});

test('green recall cached receipt retires on a different signed-in actor before recheck',async({page})=>{
  const cached=await cacheUnsavedSet(page,{pauseAndReturnHome:true});
  await page.evaluate(()=>{window.heldAuth={error:{status:503}};});
  await cached.restore();
  await expect(page.getByText('Recheck assignments')).toBeVisible();
  await page.evaluate(student=>{
    for(const id of [crypto.randomUUID(),student]){
      for(const cb of window.authListeners)cb('SIGNED_IN',{user:{id}});
    }
    delete window.heldAuth;
    dispatchEvent(new Event('online'));
  },student);
  await expect(page.getByText('Recheck assignments')).toHaveCount(0);
  expect(await cached.count()).toBe(6);
});

test('green recall cached receipt saves on real reload after assignments are verified',async({page})=>{
  const cached=await cacheUnsavedSet(page,{storageBlocked:true,pauseAndReturnHome:true});
  await cached.restoreAndWaitForAssignments();
  expect(await cached.count()).toBe(6);
  await cached.recoverAndReload();
});

for(const retry of [false,true])test('green recall cached receipt saves on reload after masked generation verification, retry='+retry,async({page})=>{
  const cached=await cacheUnsavedSet(page,{storageBlocked:true,pauseAndReturnHome:true});
  await notifyPasswordRecovery(page);
  const endpoint='**/rpc/student_practice_generation_v1';
  const release=await cached.restoreUntil(endpoint,{times:1});
  await page.evaluate(()=>{window.failedSetWrite=false;});
  release();
  await page.waitForFunction(()=>window.failedSetWrite);
  await expect(page.locator('#pieces-section')).toBeHidden();
  if(!retry)return cached.recoverAndReload();
  const finish=await holdRequest(page,endpoint,{times:1});
  const request=page.waitForRequest(endpoint);
  await page.getByText('Recheck assignments').click();
  await request;
  try { await cached.recoverAndReload(); }
  finally { finish(); }
});

for(const outage of ['503','55000','visibility'])test('green recall cached receipt saves on reload after assignment outage '+outage,async({page})=>{
  const cached=await cacheUnsavedSet(page,{storageBlocked:true,pauseAndReturnHome:true});
  if(outage==='visibility'){
    await page.evaluate(()=>{
      window.unavailableReads=0;
      window.getUserFailure=()=>{
        window.unavailableReads++;
        window.failedSetWrite=false;
        return {error:{status:503}};
      };
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(()=>window.unavailableReads>0);
    const before=await page.evaluate(()=>window.unavailableReads);
    await cached.restore();
    await page.waitForFunction(n=>window.unavailableReads>n,before);
  }else{
    await page.route('**/rpc/student_practice_slots_v1',async route=>{
      await page.evaluate(()=>{window.failedSetWrite=false;});
      await route.fulfill({status:503,json:{code:outage}});
    },{times:1});
    const response=page.waitForResponse('**/rpc/student_practice_slots_v1');
    await cached.restore();
    await response;
  }
  await page.waitForFunction(()=>window.failedSetWrite);
  await cached.recoverAndReload();
});

for(const visit of ['red','orange','archived'])test('green recall cached receipt saves when a slot supersedes Home '+visit,async({page})=>{
  const cached=await cacheUnsavedSet(page,{storageBlocked:true,pauseAndReturnHome:true,withOrange:visit==='orange'});
  const release=await cached.restoreUntil('**/rpc/student_practice_slots_v1',{times:1});
  if(visit==='orange'){
    await page.getByRole('button',{name:'Coordination & Continuity'}).click();
    await expect(page.locator('#coordination').getByText('Ready',{exact:true})).toBeVisible();
  }else if(visit==='archived'){
    slots[0]=null;
    await redExerciseButton(page).click();
    await expect(page.getByText('The assignments changed. Choose a current slot.')).toBeVisible();
    slots[0]=redSlot();
  }else await startTimedRed(page);
  release();
  await cached.recoverAndReload();
});

test('green recall cached receipt honors a verified cutoff from a superseded retry',async({page})=>{
  const cached=await cacheUnsavedSet(page,{storageBlocked:true,pauseAndReturnHome:true});
  await notifyPasswordRecovery(page);
  const endpoint='**/rpc/student_practice_generation_v1';
  const {held,release}=delayedResponse(page);
  let queries=0;
  await page.route(endpoint,async route=>{
    if(++queries>1)return route.fulfill({status:503,json:{code:'503'}});
    await held;
    await route.fulfill({json:{contractVersion:1,outcome:'generation',credentialGeneration:2}});
  });
  await cached.restore();
  await expect.poll(()=>queries).toBe(1);
  await page.getByText('Recheck assignments').click();
  await expect.poll(()=>queries).toBe(2);
  release();
  await expect.poll(cached.count).toBe(0);
  await expect(page.getByText('Recheck assignments')).toHaveCount(0);
});

test('green recall cached receipt saves on unload during a stalled assignment refresh',async({page})=>{
  const cached=await cacheUnsavedSet(page,{storageBlocked:true,pauseAndReturnHome:true});
  const release=await cached.restoreUntil('**/rpc/student_practice_slots_v1',{times:1});
  try { await cached.recoverAndReload(); }
  finally { release(); }
});

test('green recall cached receipt keeps local verification while the next login lookup stalls',async({page})=>{
  const cached=await cacheUnsavedSet(page,{storageBlocked:true,pauseAndReturnHome:true});
  await page.evaluate(()=>{
    let reads=0;
    Object.defineProperty(window,'heldAuth',{get(){
      if(++reads===1)return undefined;
      window.loginStalled=true;
      return new Promise(()=>{});
    }});
  });
  await cached.restore();
  await page.waitForFunction(()=>window.loginStalled);
  await cached.recoverAndReload();
});

test('green recall cached receipt retires when a superseded check confirms another actor',async({page})=>{
  const cached=await cacheUnsavedSet(page,{pauseAndReturnHome:true});
  await page.evaluate(()=>{window.heldAuth=new Promise(r=>{window.finishRestore=r;});});
  await cached.restore();
  await page.evaluate(()=>{window.heldAuth={error:{status:503}};});
  await page.getByText('Recheck assignments').click();
  await page.evaluate(()=>window.finishRestore({data:{session:{user:{id:crypto.randomUUID()}}}}));
  await expect(page.getByText('Recheck assignments')).toHaveCount(0);
  await page.evaluate(()=>{delete window.heldAuth;dispatchEvent(new Event('online'));});
  expect(await cached.count()).toBe(6);
});

test('green recall cached receipt masks private Home when a late assignment read confirms a switch',async({page})=>{
  const cached=await cacheUnsavedSet(page,{storageBlocked:true,pauseAndReturnHome:true});
  const release=await cached.restoreUntil('**/rpc/student_practice_slots_v1',{times:1});
  await cached.restoreAndWaitForAssignments(()=>page.getByText('Recheck assignments').click());
  await page.evaluate(()=>sessionStorage.setItem('test-actor',crypto.randomUUID()));
  release();
  await expect(page.locator('#name-display')).toHaveText('');
  await expect(page.locator('#comments-section')).toBeHidden();
  await expect(page.locator('#piece-list')).toBeEmpty();
  await expect(page.getByText('Recheck assignments')).toHaveCount(0);
  expect(await cached.count()).toBe(6);
});

test('green recall cached receipt detects a different Student during password setup',async({page})=>{
  const cached=await cacheUnsavedSet(page,{pauseAndReturnHome:true});
  await page.evaluate(()=>{
    const other=crypto.randomUUID();
    sessionStorage.setItem('test-actor',other);
    localStorage.setItem('apartmender-auth-session-recovery-'+other,JSON.stringify({version:1,operationId:'test',phase:'setup'}));
  });
  await cached.restore();
  await expect(page.locator('#sync-status')).toContainText('Account has changed');
  await expect(page.getByText('Recheck assignments')).toHaveCount(0);
  await page.evaluate(()=>{sessionStorage.removeItem('test-actor');dispatchEvent(new Event('online'));});
  expect(await cached.count()).toBe(6);
});

for(const outcome of ['switch','cutoff','progress','visit','timeout','visit-cutoff'])test('green recall cached receipt honors late sheet verification after Home '+outcome,async({page})=>{
  const visit=['visit','timeout','visit-cutoff'].includes(outcome);
  const cached=await cacheUnsavedSet(page,{storageBlocked:true,pauseAndReturnHome:true,withOrange:!visit});
  if(visit)slots[2]=makeSlot(2,'left',4,6);
  await cached.restoreAndWaitForAssignments();
  const progress=outcome==='progress';
  const endpoint=visit?'**/rpc/student_open_fingering_visit_v1':progress?'**/rpc/student_orange_progress_v1':'**/rpc/student_practice_generation_v1';
  await page.route(endpoint,async route=>{
    if(outcome==='visit-cutoff'){
      const args=route.request().postDataJSON();
      return route.fulfill({json:{contractVersion:1,outcome:'opened',...slots[2],visitToken:crypto.randomUUID(),
        editionId:args.requested_edition_id,credentialGeneration:2}});
    }
    await page.evaluate(()=>{
      const held=new Promise(r=>{window.finishLookup=r;});
      Object.defineProperty(window,'heldAuth',{configurable:true,get(){
        window.checkingLogin=true;
        delete window.heldAuth;
        return held;
      }});
    });
    if(progress||visit)return route.fallback();
    await route.fulfill({json:{contractVersion:1,outcome:'generation',credentialGeneration:outcome==='cutoff'?2:1}});
  },{times:1});
  await page.getByRole('button',{name:visit?/Slot 3 .*Left hand/:'Coordination & Continuity'}).click();
  if(outcome==='visit-cutoff'){
    await expect.poll(cached.count).toBe(0);
    await page.evaluate(()=>{window.recoverStorage();dispatchEvent(new PageTransitionEvent('pagehide'));});
    expect(await cached.count()).toBe(0);
    return;
  }
  await page.waitForFunction(()=>window.checkingLogin);
  if(outcome==='cutoff')await expect.poll(cached.count).toBe(0);
  else if(outcome==='timeout')await page.clock.fastForward(16000);
  else if(visit)await restoreFromHistory(page);
  else await page.locator('#coordination').getByText('Home',{exact:true}).click();
  await expect(page.locator('#home')).toBeVisible();
  await page.evaluate(({outcome,student})=>{
    delete window.heldAuth;
    window.finishLookup({data:{session:{user:{id:outcome==='cutoff'?student:crypto.randomUUID()}}}});
  },{outcome,student});
  await expect(page.locator('#piece-list')).toBeEmpty();
  await expect(page.getByText('Recheck assignments')).toHaveCount(0);
  expect(await cached.count()).toBe(outcome==='cutoff'?0:6);
});

test('green recall cached receipt honors a newer cutoff verified during a peer check',async({page})=>{
  const endpoint='**/rpc/student_practice_generation_v1';
  let generation=2;
  await page.route(endpoint,route=>route.fulfill({json:{contractVersion:1,outcome:'generation',credentialGeneration:generation}}));
  const cached=await cacheUnsavedSet(page,{generation,storageBlocked:true,pauseAndReturnHome:true});
  await notifyPasswordRecovery(page);
  await page.evaluate(()=>{window.failedSetWrite=false;});
  await cached.restore();
  await page.waitForFunction(()=>window.failedSetWrite);
  generation=3;
  await page.evaluate(id=>dispatchEvent(new StorageEvent('storage',{
    key:'apartmender.practice-notice.'+id,
    newValue:JSON.stringify({status:'account_denied',revokedThrough:1}),
  })),student);
  await expect.poll(cached.count).toBe(0);
  await page.evaluate(()=>{
    window.recoverStorage();
    dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}));
  });
  expect(await cached.count()).toBe(0);
});
