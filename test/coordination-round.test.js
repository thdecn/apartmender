import test from 'node:test';
import assert from 'node:assert/strict';
import {groups, initialGroup, preparePrompt, rate, readyForGreen} from '../docs/login/practice/coordination/progress.js';
import {openRound} from '../docs/login/practice/coordination/round.js';

for (const bounds of groups) test('backward chain and retrieve ' + bounds.join('–'), () => {
  const [first,end] = bounds, g = initialGroup(bounds);
  for (let bar = end; bar >= first; bar--) {
    rate(g,bounds,'Correct'); rate(g,bounds,'Mistake');
    assert.equal(g.streak,0);
    for (let i=0;i<5;i++) {
      assert.equal(g.start,bar); assert.equal(g.streak,i);
      assert.equal(rate(g,bounds,'Correct'),bar===first && i===4);
    }
  }
  assert.equal(g.stage,'retrieve');
  const visited = [];
  for (const day of ['Sat','Sat','Sun','Mon']) {
    preparePrompt(g,bounds,()=>0); assert.equal(g.pending,first);
    assert.equal(rate(g,bounds,'Easy',day),true);
    if(first!==end) {
      preparePrompt(g,bounds,()=>0); visited.push(g.pending);
      assert.equal(rate(g,bounds,'Effort',day),true);
    }
    assert.equal(readyForGreen(g,bounds),day==='Mon');
  }
  assert.equal(new Set(visited.slice(0,end-first)).size,end-first);
  assert.equal(g.graduated,false);
  preparePrompt(g,bounds,()=>0);
  rate(g,bounds,'Effort','Tue'); assert.equal(readyForGreen(g,bounds),false);
  if(first!==end){preparePrompt(g,bounds,()=>0);rate(g,bounds,'Easy','Tue');}
  for(const day of ['Wed','Thu','Fri']){
    preparePrompt(g,bounds,()=>0);rate(g,bounds,'Easy',day);
    if(first!==end){preparePrompt(g,bounds,()=>0);rate(g,bounds,'Easy',day);}
  }
  rate(g,bounds,'Graduate','Fri'); assert.equal(g.graduationDay,'Fri');
});

test('retrieval mistake at 20 repairs from 20 and clears only this group evidence',()=>{
  const b=[18,21], g={...initialGroup(b), stage:'retrieve',pending:20,covered:[19,20,21],easyDays:['Mon','Tue','Wed']};
  rate(g,b,'Mistake'); assert.deepEqual(g,{...initialGroup(b),start:20});
  for(const from of [20,19,18]){
    assert.equal(g.start,from); for(let i=0;i<5;i++)rate(g,b,'Correct');
  }
  preparePrompt(g,b,()=>0);assert.equal(g.pending,18);
});

function fixture() {
  const rows = new Map(), writes = [];
  let time=0;
  const store = {
    async load({student}) {return structuredClone(rows.get(student) ?? {revision:0,progress:null});},
    async save({student},progress,revision,id) {
      const row=rows.get(student); if(row?.id===id) return row.revision;
      assert.equal(row?.revision ?? 0,revision);
      rows.set(student,{revision:revision+1,progress:structuredClone(progress),id});
      writes.push(id);return revision+1;
    },
  };
  return {rows,store,writes,wait(ms){time+=ms;},open(student='A',signal=new AbortController().signal){
    return openRound({student,store,signal,practiceDay:()=> '2026-12-28',random:()=>0.999,now:()=>time});
  }};
}

test('round timing, pending final rating, one visit per group and explicit resume',async()=>{
  const f=fixture(),r=await f.open();f.wait(5000);r.adjust(5);r.adjust(5);await r.ready();
  for(const [index,bounds] of groups.entries()){
    assert.deepEqual(r.snapshot().bounds,bounds); assert.equal(r.snapshot().bpm,60);
    f.wait(3000);r.pause();f.wait(5000);assert.equal(r.snapshot().elapsed,3000);r.resume();
    f.wait(120000);assert.equal(r.snapshot().phase,'final');assert.equal(r.snapshot().elapsed,120000);
    if(index===1) await r.skipFinal(); else await Promise.all([r.rate('Correct'),r.rate('Correct')]);
  }
  assert.equal(r.snapshot().phase,'complete');assert.equal(r.snapshot().totalMs,600000);
  assert.equal(f.rows.get('A').progress.groups[4].streak,1);
  assert.equal(f.rows.get('A').progress.groups[13].streak,0);
});

test('restore stage independently of tempo, browsing, interruption and account',async()=>{
  const f=fixture();
  const g=Object.fromEntries(groups.map(b=>[b[0],initialGroup(b)]));
  for (const b of [4,13]) g[b].graduated=true;
  f.rows.set('A',{revision:1,progress:{bpm:50,groups:g}});
  const abort=new AbortController(), r=await f.open('A',abort.signal);
  await r.ready();for(let i=0;i<7;i++)await r.rate('Correct');
  r.browse(1); assert.equal(r.snapshot().browsing,21);
  r.pause();r.resume();assert.equal(r.snapshot().browsing,20);abort.abort();await r.rate('Correct');
  const next=await f.open();next.adjust(5);next.adjust(5);await next.ready();
  assert.equal(next.snapshot().browsing,20);assert.equal(next.snapshot().group.streak,2);
  await next.rate('Correct');assert.equal(next.snapshot().group.streak,3);
  const reopened=await f.open();assert.equal(reopened.snapshot().bpm,60);reopened.adjust(-5);assert.equal(reopened.snapshot().bpm,55);
  const other=await f.open('B');await other.ready();assert.equal(other.snapshot().bpm,50);assert.equal(other.snapshot().group.streak,0);
});

test('unacknowledged writes retry the same operation once and account abort ends the round',async()=>{
  const f=fixture(), abort=new AbortController(), r=await f.open('A',abort.signal);
  await r.ready();const save=f.store.save;let fail=true;
  f.store.save=async(...args)=>{const rev=await save(...args);if(fail){fail=false;throw Error('lost response');}return rev;};
  await assert.rejects(r.rate('Correct'));assert.equal(r.snapshot().retry,true);
  await r.retry();assert.equal(r.snapshot().group.streak,1);assert.equal(f.writes.length,2);
  abort.abort();assert.equal(r.snapshot().phase,'closed');
});

test('graduated groups produce the completed state without changing the saved tempo',async()=>{
  const f=fixture();f.rows.set('A',{revision:8,progress:{bpm:65,groups:Object.fromEntries(groups.map(b=>[b[0],{...initialGroup(b),graduated:true}]))}});
  const r=await f.open();await r.ready();assert.equal(r.snapshot().phase,'complete');assert.equal(r.snapshot().totalMs,0);
});
