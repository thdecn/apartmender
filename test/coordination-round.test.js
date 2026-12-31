import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { exerciseVersion, ranges } from '../docs/login/practice/coordination/progress.js';
import { openRound, limitMs } from '../docs/login/practice/coordination/round.js';
import { memoryStore } from '../e2e/coordination-store.js';

const scope = {student:'one', exerciseVersion};
async function fixture(only, overrides = {}) {
  const store = memoryStore();
  const initial = await store.load(scope);
  if (only) {
    for (const range of ranges) initial.groups[range.first].graduated = range.first !== only;
    Object.assign(initial.groups[only],overrides);
    store.seed(scope,initial);
  }
  let time = 0;
  const wait = ms => { time += ms; };
  const open = (student = scope.student, signal = new AbortController().signal) =>
    openRound({student, store, signal, now:() => time, random:() => 0.999,
      timestamp:() => new Date(Date.UTC(2026,0,1)+time).toISOString()});
  return {store, wait, open, saved:() => store.load(scope),
    async visit() { const round = await open(); await round.ready(); return round; },
    async play(round, action) { wait(1000); await round.rate(action); }};
}

for (const {first,last} of ranges) test('chain and retrieve from bar '+first,async()=>{
  const practice = await fixture(first);
  const round = await practice.visit();
  for (let bar=last;bar>=first;bar--) {
    await practice.play(round,'correct');
    await practice.play(round,'mistake');
    for(let streak=0;streak<5;streak++) {
      const {group,browsing} = round.snapshot();
      assert.equal(browsing,bar);
      assert.equal(group.task,streak+'/5 correct');
      assert.deepEqual(group.ratings,['correct','mistake']);
      await practice.play(round,'correct');
    }
  }
  assert.equal(round.snapshot().phase,'complete');
  const starts = [];
  for(let day=0;day<4;day++){
    if(day>=2) practice.wait(86400000);
    const full = await practice.visit();
    assert.equal(full.snapshot().group.start,first);
    assert.ok(!full.snapshot().group.ratings.includes('graduate'));
    await practice.play(full,'easy');
    if(first!==last){
      const internal = await practice.visit();
      starts.push(internal.snapshot().group.start);
      await practice.play(internal,'effort');
    }
  }
  assert.equal(new Set(starts.slice(0,last-first)).size,last-first);
  const ready = await practice.visit();
  assert.ok(ready.snapshot().group.ratings.includes('graduate'));
  await practice.play(ready,'effort');
  assert.deepEqual((await practice.saved()).groups[first].easyDays,[]);
});

test('server prompt survives reentry and repair keeps the remaining internal order',async()=>{
  const practice = await fixture(18,{stage:'retrieve',start:18,mode:'internal',pool:[20,21,19],
    covered:[19,20,21],easyDays:['2025-12-29','2025-12-30','2025-12-31']});
  const first = await practice.visit();
  assert.equal(first.snapshot().group.start,20);
  practice.wait(limitMs);
  await first.skipFinal();
  const repair = await practice.visit();
  assert.equal(repair.snapshot().group.start,20);
  await practice.play(repair,'mistake');
  const saved = (await practice.saved()).groups[18];
  assert.deepEqual(saved.pool,[21,19]);
  assert.deepEqual(saved.covered,[]);
  assert.deepEqual(saved.easyDays,[]);
  for(const start of [20,19,18]){
    assert.equal(repair.snapshot().group.start,start);
    for(let count=0;count<5;count++) await practice.play(repair,'correct');
  }
  for(const start of [18,21,18,19]){
    const visit = await practice.visit();
    assert.equal(visit.snapshot().group.start,start);
    await practice.play(visit,'easy');
  }
});

test('final double taps cannot rate the next group, skip adds no rating, total capped',async()=>{
  const practice=await fixture(), round=await practice.open();
  practice.wait(5000);
  round.adjust(5); round.adjust(5);
  await round.ready();
  for(const [index,range] of ranges.entries()){
    assert.equal(round.snapshot().group.first,range.first);
    assert.equal(round.snapshot().bpm,60);
    practice.wait(3000-round.snapshot().elapsed); round.pause(); practice.wait(5000);
    assert.equal(round.snapshot().elapsed,3000);
    round.resume(); practice.wait(limitMs);
    assert.equal(round.snapshot().phase,'final');
    if(index===1) await round.skipFinal();
    else await Promise.all([round.rate('correct'),round.rate('correct')]);
    practice.wait(10); await round.rate('correct');
  }
  assert.equal(round.snapshot().phase,'complete');
  assert.equal(round.snapshot().totalMs,600000);
  assert.deepEqual(Object.values((await practice.saved()).groups).map(group=>group.streak),[1,0,1,1,1]);
});

test('restore stage across tempo, browsing, pause, midnight and account switch',async()=>{
  const practice=await fixture(18), owner=new AbortController();
  const round=await practice.open('one',owner.signal);
  await round.ready();
  for(let count=0;count<7;count++) await practice.play(round,'correct');
  round.browse(1);
  assert.equal(round.snapshot().browsing,21);
  assert.equal(round.snapshot().group.start,20);
  round.pause(); round.resume();
  assert.equal(round.snapshot().browsing,20);
  owner.abort(); await round.rate('correct');
  practice.wait(86400000);
  const next=await practice.open();
  next.adjust(5);next.adjust(5);await next.ready();
  assert.equal(next.snapshot().browsing,20);
  assert.equal(next.snapshot().group.task,'2/5 correct');
  await practice.play(next,'correct');
  assert.equal(next.snapshot().group.task,'3/5 correct');
  const reopened=await practice.open();
  assert.equal(reopened.snapshot().bpm,60);
  reopened.adjust(-5);assert.equal(reopened.snapshot().bpm,55);
  const other=await practice.open('two');await other.ready();
  assert.equal(other.snapshot().bpm,50);
  assert.equal(other.snapshot().group.task,'0/5 correct');
});

test('graduating the last group immediately shows completion and reopening makes no writes',async()=>{
  const practice=await fixture(4,{stage:'retrieve',easyDays:['2025-12-29','2025-12-30','2025-12-31']});
  const round=await practice.visit();
  await practice.play(round,'graduate');
  assert.equal(round.snapshot().phase,'complete');
  assert.equal(round.snapshot().allGraduated,true);
  assert.equal((await practice.saved()).groups[4].graduationDay,'2026-01-01');
  const reopened=await practice.visit();
  assert.equal(reopened.snapshot().allGraduated,true);
  assert.equal(reopened.snapshot().totalMs,0);
  assert.equal(practice.store.writes.length,3);
});

function loseResponse(store, action) {
  const apply = store.apply;
  store.apply = async (account, operation) => {
    const result = await apply(account,operation);
    if (operation.action === action) {
      store.apply = apply;
      throw new Error('lost response');
    }
    return result;
  };
}

test('retries use identical timestamps and IDs, require resume, never repeat a rating',async()=>{
  const practice=await fixture(), round=await practice.visit();
  loseResponse(practice.store,'correct');
  await assert.rejects(practice.play(round,'correct'));
  practice.wait(9000);
  await round.retry();
  assert.equal(round.snapshot().phase,'paused');
  assert.equal(round.snapshot().group.task,'1/5 correct');
  round.resume();practice.wait(limitMs);
  loseResponse(practice.store,'open');
  await assert.rejects(round.rate('correct'));
  await round.retry();
  assert.equal(round.snapshot().group.first,13);
  assert.equal(round.snapshot().phase,'paused');
  assert.equal((await practice.saved()).groups[4].streak,2);
  assert.deepEqual(practice.store.writes.map(write=>write.action),['ready','open','correct','correct','open']);
});

for(const replay of [false,true]) test('newer device progress wins on '+(replay?'replay':'stale'),async()=>{
  const practice=await fixture(), old=await practice.visit();
  if(replay) {
    loseResponse(practice.store,'correct');
    await assert.rejects(practice.play(old,'correct'));
  }
  const newer=await practice.visit();
  await practice.play(newer,'correct');
  if(replay) await old.retry();
  else await practice.play(old,'correct');
  assert.equal(old.snapshot().phase,'changed');
  assert.equal(old.snapshot().group.task,newer.snapshot().group.task);
  const count=practice.store.writes.length;
  await practice.play(old,'correct');
  assert.equal(practice.store.writes.length,count);
});

test('orange cards stay aligned with the shared Warm Up assets and viewports',async()=>{
  const orange='docs/cards/mozart-k545-1-orange/', warm='docs/warm-up/mozart-k545-1-allegro/';
  const views=JSON.parse(await readFile(orange+'views.json'));
  const {cards}=JSON.parse(await readFile(warm+'display-bounds.json'));
  const bars=[4,13,14,18,19,20,21,23,24,25,26,27,28];
  assert.deepEqual(ranges.map(({first,last})=>[first,last]),[[4,4],[13,14],[18,21],[23,25],[26,28]]);
  assert.deepEqual(Object.keys(views).map(Number),bars);
  for(const bar of bars){
    const bytes=await readFile(orange+views[bar].file);
    const shared=cards.find(card=>card.measure===bar);
    if(!shared) continue;
    assert.deepEqual(views[bar].box,shared.box);
    assert.equal(createHash('sha256').update(bytes).digest('hex'),shared.sha256);
    assert.deepEqual(bytes,await readFile(warm+'m'+String(bar).padStart(2,'0')+'.png'));
  }
});

test('an interruption before the first prompt checkpoints setup only once', async () => {
  const {store} = await fixture(18);
  const checkpoints = [];
  const round = await openRound({student:scope.student,store,signal:new AbortController().signal,
    checkpoint:ms => checkpoints.push(ms)});
  const starting = round.ready();
  round.pause();
  round.pause();
  await starting;
  assert.equal(round.snapshot().phase,'paused');
  assert.deepEqual(checkpoints,[0]);
});

test('a final prompt cannot take a rating after a day away', async () => {
  const {store} = await fixture(18);
  let time = 0, expired = false;
  const round = await openRound({student:scope.student,store,signal:new AbortController().signal,
    now:() => time,wallTime:() => time,onExpire:() => { expired = true; }});
  await round.ready();
  time = limitMs;
  assert.equal(round.snapshot().phase,'final');
  round.pause();
  time += 86400001;
  await round.rate('correct');
  assert.equal(expired,true);
  assert.equal(round.snapshot().canRate,false);
  assert.equal((await store.load(scope)).groups[18].streak,0);
});

test('pausing during a rating save starts a new pause without adding active time', async () => {
  const {store} = await fixture(18);
  let time = 0;
  const checkpoints = [];
  const round = await openRound({student:scope.student,store,signal:new AbortController().signal,
    now:() => time,wallTime:() => time,checkpoint:(ms,{pausedAt,reason}) => checkpoints.push([ms,pausedAt,reason])});
  await round.ready();
  time = 3000;
  const saving = round.rate('correct');
  time += 2000;
  round.pause('portrait');
  await saving;
  time += 1000;
  round.restorePause();
  assert.deepEqual(checkpoints,[[3000,null,undefined],[3000,5000,'portrait'],[3000,5000,'portrait']]);
  time += 86398000;
  round.resume();
  assert.equal(round.snapshot().phase,'playing');
});

test('a late callback after midnight retains the prior day at the actual cutoff', async () => {
  const {store} = await fixture(4,{stage:'retrieve',easyDays:['2026-12-28','2026-12-29']});
  let time = 0, checkpoint;
  const start = Date.parse('2026-12-29T23:57:59.950Z');
  const round = await openRound({student:scope.student,store,signal:new AbortController().signal,
    now:() => time,wallTime:() => start + time,checkpoint:(ms,detail) => { checkpoint = {ms,...detail}; }});
  await round.ready();
  time = limitMs + 100;
  assert.equal(round.snapshot().phase,'final');
  assert.equal(checkpoint.ms,limitMs);
  assert.equal(new Date(checkpoint.lastActiveAt).toISOString(),'2026-12-29T23:59:59.950Z');
  await round.rate('easy');
  assert.equal(store.writes.at(-1).performed_at,'2026-12-29T23:59:59.950Z');
  assert.deepEqual((await store.load(scope)).groups[4].easyDays,['2026-12-28','2026-12-29']);
});

test('early group completion holds the next group without counting recall time',async()=>{
  let now=0, release, completed=0;
  const round = await openRound({student:scope.student,store:memoryStore(),signal:new AbortController().signal,
    now:()=>now,random:()=>0.99,completeSet(resume){completed++; release=resume; return true;}});
  await round.ready();
  for(let n=0;n<5;n++) { now+=1000; await round.rate('correct'); }
  assert.equal(round.snapshot().phase,'recall');
  now+=200000;
  release();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(round.snapshot().phase,'playing');
  assert.equal(round.snapshot().totalMs,5000);
  now+=limitMs;
  await round.skipFinal();
  assert.equal(round.snapshot().phase,'final');
  release();
  await round.skipFinal();
  assert.equal(round.snapshot().index,2);
  assert.equal(completed,2);
});

test('a fifth Correct crossing the cutoff earns just one timeout credit',async()=>{
  const store=memoryStore(), progress=await store.load(scope);
  progress.groups[4].streak=4;
  store.seed(scope,progress);
  let credits=0, release;
  const times=[];
  const apply=store.apply;
  store.apply=(scope,operation,meta)=>{
    if(meta.creditOnAcceptance) credits++;
    return apply(scope,operation);
  };
  const round=await openRound({student:scope.student,store,signal:new AbortController().signal,
    now:()=>times.shift()??0,random:()=>0.99,recallEnabled:()=>true,completeSet(resume){credits++;release=resume;return true;}});
  await round.ready();
  times.push(limitMs-0.1,limitMs-0.1,limitMs-0.1,limitMs);
  const result=round.rate('correct');
  round.snapshot();
  await result;
  assert.equal(round.snapshot().phase,'recall');
  release();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(round.snapshot().index,1);
  assert.equal(credits,1);
});

for(const event of ['pause','abort']) test('Orange cutoff is frozen once on '+event,async()=>{
  let credits=0, time=0;
  const controller=new AbortController();
  const round=await openRound({student:scope.student,store:memoryStore(),signal:controller.signal,
    now:()=>time,completeSet(){credits++;}});
  await round.ready();
  time=limitMs;
  if(event==='abort') controller.abort();
  else { round.pause(); round.resume(); await round.skipFinal(); }
  assert.equal(credits,1);
});

test('Orange expires a continuous recall pause before opening another group',async()=>{
  let time=0, release, expired=false;
  const checkpoints=[];
  const round=await openRound({student:scope.student,store:memoryStore(),signal:new AbortController().signal,
    now:()=>time,wallTime:()=>time,random:()=>0.99,onExpire:()=>{expired=true;},
    checkpoint:(elapsed,detail)=>checkpoints.push({elapsed,...detail}),
    completeSet(resume){release=resume;return true;}});
  await round.ready();
  for(let n=0;n<5;n++){time+=1000;await round.rate('correct');}
  assert.deepEqual(checkpoints.at(-1),{elapsed:5000,lastActiveAt:5000,pausedAt:5000,reason:'recall'});
  time+=86400000;
  release();
  assert.equal(expired,true);
  assert.equal(round.snapshot().phase,'closed');
});
