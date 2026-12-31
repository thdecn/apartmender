import test from 'node:test';
import assert from 'node:assert/strict';
import {choose,record,trial as passages} from '../docs/login/practice/recall-schedule.js';
import {clearRecall,recallJournal} from '../docs/login/practice/recall-journal.js';
const trial=passages.map(item=>item.id);

import {fakeStorage} from '../e2e/recall-storage.js';
function device() {
  const storage = fakeStorage();
  return (student='a',generation=1) => recallJournal(student,generation,storage);
}
function seven(journal, pool) {
  for (let n=0;n<6;n++) assert.equal(journal.update(pool,{earned:true,receipt:crypto.randomUUID()}).pending,undefined);
  return journal.update(pool,{earned:true,receipt:crypto.randomUUID()}).pending;
}

test('overlapping passages retain independent intervals in turns',()=>{
  assert.deepEqual(passages.map(item=>item.cue),['bars 1–5','bars 5–10']);
  const history=[];
  function rate(id,rating) {
    const item = record(history,id,rating);
    history.push(item);
    return item.interval;
  }
  const [a,b]=trial;
  for (const interval of [4,5,6,7]) assert.equal(rate(a,'Easy'),interval);
  assert.equal(rate(b,'Effort'),1);
  assert.equal(rate(b,'Effort'),1);
  assert.equal(rate(b,'Easy'),4);
  for (const interval of [4,2,1]) assert.equal(rate(a,'Effort'),interval);
  assert.equal(rate(b,'Mistake'),2);
  assert.equal(choose(trial,history,()=>0.99),a);
});

test('draws randomly when due, otherwise earliest allowed, even after Mistake',()=>{
  const [a,b]=trial;
  assert.equal(choose([],[]),undefined);
  assert.equal(choose(trial,[],()=>0),a);
  assert.equal(choose(trial,[],()=>0.99),b);
  const history=[record([],a,'Easy')];
  history.push(record(history,b,'Mistake'));
  assert.equal(choose(trial,history),a);
  history.push(record(history,a,'Easy'));
  assert.equal(choose(trial,history),b);
  history.push(record(history,b,'Easy'));
  assert.equal(choose(trial,history,()=>0),a);
  assert.equal(choose(trial,history,()=>0.9),b);
});

for (const rating of ['Easy','Effort','Mistake']) test('one passage repeats after seven sets even after '+rating,()=>{
  const journal=device()();
  const pool=['4'];
  journal.update(pool,{enabled:true});
  const pending=seven(journal,pool);
  const state=journal.update(pool,{token:pending.token,rating});
  assert.equal(state.history.length,1);
  assert.ok(Date.parse(state.history[0].at));
  assert.equal(seven(journal,pool).id,'4');
});

test('empty pool freezes progress, changed eligibility replaces pending once, stale ratings cannot overwrite',()=>{
  const open=device(), journal=open();
  journal.update(trial,{enabled:true});
  for(let n=0;n<9;n++) assert.equal(journal.update([],{earned:true,receipt:crypto.randomUUID()}).count,0);
  const first=seven(journal,['4']);
  assert.deepEqual(open().update([]).pending,first);
  const next=open().update(trial).pending;
  assert.ok(trial.includes(next.id));
  assert.deepEqual(open().update(trial,{token:first.token,rating:'Easy'}).pending,next);
  for (let i=0;i<2;i++) open().update(trial,{token:next.token,rating:'Effort'});
  assert.equal(open().update(trial).history.length,1);
  for (const other of [open('b'),open('a',2)]) assert.deepEqual(other.update(trial),{count:0,enabled:false,history:[]});
});

test('generation cutoff leaves other Students and newer recall intact',t=>{
  const data = fakeStorage();
  t.after(()=>delete globalThis.window);
  globalThis.window={localStorage:data};
  const journals=[['a',1],['b',1],['a',2]].map(([student,generation])=>recallJournal(student,generation,data));
  for (const journal of journals) journal.update(trial,{enabled:true});
  assert.equal(clearRecall('a',1),true);
  assert.deepEqual(journals.map(j=>j.update(trial).enabled),[false,true,true]);
});

test('late confirmations during a pending turn carry over once',()=>{
  const journal=device()();
  journal.update(trial,{enabled:true});
  const pending=seven(journal,trial);
  const event={earned:true,receipt:'accepted'};
  assert.deepEqual(journal.update(trial,event).pending,pending);
  journal.update(trial,{token:pending.token,rating:'Easy'});
  assert.equal(journal.update(trial,event).count,1);
});

test('a receipt earned before disabling waits until reactivation and survives a concurrent rating',()=>{
  const open=device(), live=open(), replay=open();
  live.update(trial,{enabled:true});
  for(let n=0;n<6;n++) live.update(trial,{earned:true,receipt:crypto.randomUUID()});
  live.update(trial,{enabled:false});
  replay.credit('early');
  assert.equal(live.update(trial).count,6);
  const {pending}=live.update(trial,{enabled:true});
  replay.credit('early');
  replay.credit('other');
  live.update(trial,{token:pending.token,rating:'Easy'});
  assert.equal(replay.update(trial).count,1);
  assert.equal(replay.update(trial).history.length,1);
});

test('retrying a failed seventh draw credits the original timed set only once',()=>{
  let failed=false;
  const storage={
    ...fakeStorage(),
    setItem(key,value){
      if(!failed && key.includes(':draw:')) { failed=true; throw Error('quota'); }
      this[key]=value;
    },
  };
  const journal=recallJournal('a',1,storage);
  journal.update(trial,{enabled:true});
  for(let n=0;n<6;n++) journal.credit(n);
  const event={earned:true,receipt:'seventh'};
  assert.throws(()=>journal.update(trial,event),/quota/);
  const {pending}=journal.update(trial,event);
  assert.equal(journal.update(trial,{token:pending.token,rating:'Easy'}).count,0);
});

test('repeated Effort leaves every three-draw sequence possible',()=>{
  const results=new Set();
  for(let n=0;n<100;n++){
    const storage=fakeStorage();
    const journal=recallJournal('a',1,storage);
    storage[journal.key+'option']=JSON.stringify({seed:n/100,enabled:true});
    const sequence=[];
    for(let i=0;i<3;i++){
      const {id,token}=seven(journal,trial);
      sequence.push(id);
      journal.update(trial,{token,rating:'Effort'});
    }
    results.add(sequence.join());
  }
  assert.equal(results.size,8);
});

test('a timed credit earned before a failed write survives a peer disabling recall',()=>{
  const storage=fakeStorage();
  const live=recallJournal('a',1,storage), peer=recallJournal('a',1,storage);
  live.update(trial,{enabled:true});
  for(let i=0;i<6;i++) live.credit(i);
  const event={earned:live.enabled(),receipt:'seventh'};
  const write=storage.setItem;
  storage.setItem=()=>{throw Error('quota');};
  assert.throws(()=>live.update(trial,event));
  storage.setItem=write;
  peer.update(trial,{enabled:false});
  assert.equal(live.update(trial,event).count,6);
  assert.ok(peer.update(trial,{enabled:true}).pending);
});

test('blocked deletion of one preference does not preserve other private records',t=>{
  const data=fakeStorage();
  globalThis.window={localStorage:data};
  t.after(()=>delete globalThis.window);
  const journal=recallJournal('a',1,data);
  journal.update(trial,{enabled:true});
  seven(journal,trial);
  const remove=data.removeItem;
  data.removeItem=function(key){
    if(key.endsWith(':option')) throw Error('denied');
    remove.call(this,key);
  };
  assert.equal(clearRecall('a',1),false);
  assert.deepEqual(Object.keys(data).filter(key=>key.startsWith(journal.key)),[journal.key+'option']);
  data.removeItem=remove;
  assert.equal(clearRecall('a',1),true);
});
