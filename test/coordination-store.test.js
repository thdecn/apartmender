import {fakeStorage} from '../e2e/recall-storage.js';
import { clearRevokedPractice, resumePracticeCleanup, studentRevocation } from '../docs/login/practice/revocation.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { attemptJournal, clearAttempts } from '../docs/login/practice/coordination/attempts.js?recall=1';
import { coordinationStore } from '../docs/login/practice/coordination/store.js';
import { exerciseVersion } from '../docs/login/practice/coordination/progress.js';
import { memoryStore } from '../e2e/coordination-store.js';

test('revocation removes only that Student’s attempts and a new credential generation cannot replay them', () => {
  for (const student of ['first','other']) {
    attemptJournal(student,1).save(exerciseVersion,{operation_id:'pending'});
  }
  assert.equal(attemptJournal('first',2).pending(),false);
  assert.equal(attemptJournal('first',1).pending(),false);
  assert.equal(attemptJournal('other',1).pending(),true);
  clearAttempts('other');
  assert.equal(attemptJournal('other',1).pending(),false);
});

test('a stale attempt survives failed refresh and reopening until the conflict is acknowledged', async () => {
  const scope = {student:'returning',exerciseVersion};
  const journal = attemptJournal(scope.student,1);
  journal.save(exerciseVersion,{operation_id:'pending',expected_revision:1});
  const backend = memoryStore();
  let failed = false;
  function open() {
    return coordinationStore({journal,signal:new AbortController().signal,browserData:{
      async readPracticeGeneration() { return {outcome:'generation_loaded',credentialGeneration:1}; },
      async coordinationProgress(student, exercise, operation) {
        if (operation) return {data:await backend.apply(scope,operation)};
        if (!failed) { failed = true; return {outcome:'retry'}; }
        return {data:await backend.load(scope)};
      },
    }});
  }
  await assert.rejects(open().load(scope), /Progress unavailable/);
  const reopened = open();
  await reopened.load(scope);
  assert.match(reopened.conflictNotice(),/Not counted/);
  assert.equal(journal.entries(exerciseVersion)[0].reason,'stale');
  assert.equal(journal.pending(),true);
  const remove = journal.forget;
  journal.forget = () => false;
  reopened.acknowledge();
  assert.match(reopened.conflictNotice(),/Not counted.*cleanup failed/);
  assert.equal(journal.pending(),true);
  journal.forget = remove;
  reopened.acknowledge();
  assert.equal(reopened.conflictNotice(),'');
  assert.equal(journal.pending(),false);
});

test('a later generation prevents replay before the progress RPC is issued', async () => {
  const scope = {student:'reactivated',exerciseVersion};
  const journal = attemptJournal(scope.student,1);
  journal.save(exerciseVersion,{operation_id:'previous'});
  let denied;
  const store = coordinationStore({journal,signal:new AbortController().signal,onAccessLost:status => { denied = status; },
    browserData:{
      async readPracticeGeneration() { return {outcome:'generation_loaded',credentialGeneration:2}; },
      async coordinationProgress() { assert.fail('obsolete operation sent'); },
    }});
  await assert.rejects(store.load(scope), /Generation changed/);
  assert.equal(denied,'unauthenticated');
  assert.equal(journal.pending(),false);
});

test('an incomplete receipt cannot drop a pending rating', async () => {
  const scope = {student:'receipt',exerciseVersion}, journal = attemptJournal(scope.student,1);
  const snapshot = await memoryStore().load(scope);
  const receipt = {...snapshot,outcome:'applied',revision:1};
  const operation = {action:'correct',operation_id:'retry',group_first:18,expected_revision:0};
  const store = coordinationStore({journal,signal:new AbortController().signal,browserData:{
    async readPracticeGeneration() { return {outcome:'generation_loaded',credentialGeneration:1}; },
    async coordinationProgress() { return {data:receipt}; },
  }});
  await assert.rejects(store.apply(scope,operation),/Progress unavailable/);
  receipt.appliedRevision = 1;
  receipt.groups[18] = {};
  await assert.rejects(store.apply(scope,operation),/Progress unavailable/);
  assert.deepEqual(journal.entries(exerciseVersion)[0].operation,operation);
  clearAttempts(scope.student);
});

test('a late denial cannot widen cleanup to a recovered Student or a different account', async () => {
  for (const outcome of ['account_denied','retry','generation_loaded']) {
    const recovered = attemptJournal('returned',2);
    recovered.save(exerciseVersion,{operation_id:'recent'});
    const old = attemptJournal('returned',1);
    old.save(exerciseVersion,{operation_id:'old'});
    const cleared = [];
    let reads = 0;
    await clearRevokedPractice('returned',1,[{clear:async through => cleared.push(through)}],{
      sessionIdentity:async () => ({userId:++reads === 1 || outcome !== 'retry' ? 'returned' : 'different'}),
      readPracticeGeneration:async () => ({outcome,credentialGeneration:outcome === 'generation_loaded' ? 2 : undefined}),
      signOut:async () => assert.fail('newer account signed out'),
    });
    assert.deepEqual(cleared,[1]);
    assert.equal(old.pending(),false);
    assert.equal(recovered.pending(),true);
    clearAttempts('returned');
  }
});

test('failed cleanup retries the same cutoff without touching another Student', async () => {
  const calls = [];
  await clearRevokedPractice('old',1,[{clear:async through => {
    calls.push(through);
    if (calls.length === 1) throw Error('unavailable');
  }}],{sessionIdentity:async () => ({userId:'other'})});
  assert.deepEqual(calls,[1,1]);
});

test('revocation retries a blocked attempt removal', async () => {
  const key = 'apartmender:attempt:blocked:1:pending:1';
  let failed = false;
  const storage = {[key]:'{}',removeItem(key) {
    if (!failed) { failed = true; throw Error('unavailable'); }
    delete this[key];
  }};
  globalThis.window = {localStorage:storage};
  try {
    await clearRevokedPractice('blocked',1,[],{sessionIdentity:async () => ({userId:'other'})});
    assert.equal(failed,true);
    assert.equal(storage[key],undefined);
  } finally { delete globalThis.window; }
});

test('a stalled recovery lookup cannot navigate away from a newer memory-only rating', async () => {
  const recovered = attemptJournal('offline',2);
  recovered.save(exerciseVersion,{operation_id:'recent'});
  let checks = 0;
  await clearRevokedPractice('offline',1,[],{
    sessionIdentity:async () => ({userId:'offline'}),
    readPracticeGeneration:async () => { checks++; return {outcome:'practice_unavailable'}; },
    signOut:async () => assert.fail('lost newer attempt'),
  });
  assert.equal(checks,2);
  assert.equal(recovered.memoryOnly(),true);
  clearAttempts('offline');
});

test('unreadable storage blocks a new Ready until earlier attempts can be reconciled', () => {
  const storage = {
    setItem(key,value) { this[key] = value; },
    getItem(key) { return this[key]; },
    removeItem(key) { delete this[key]; },
  };
  let blocked = false;
  globalThis.window = {get localStorage() {
    if (blocked) throw Error('unavailable');
    return storage;
  }};
  try {
    const journal = attemptJournal('offline-return',1);
    const operation = {operation_id:'pending',action:'correct'};
    const key = journal.save(exerciseVersion,operation);
    blocked = true;
    assert.equal(journal.pending(),true);
    assert.throws(()=>journal.entries(exerciseVersion),/Cannot read/);
    blocked = false;
    assert.deepEqual(journal.entries(exerciseVersion),[{key,operation}]);
    journal.forget(key);
    assert.equal(journal.pending(),false);
  } finally { delete globalThis.window; }
});

test('cleanup retry removes a confirmed attempt without replaying it or reporting lost credit',async () => {
  const scope = {student:'cleanup',exerciseVersion}, journal = attemptJournal(scope.student,1);
  const backend = memoryStore();
  const store = coordinationStore({journal,signal:new AbortController().signal,browserData:{
    async readPracticeGeneration() { return {outcome:'generation_loaded',credentialGeneration:1}; },
    async coordinationProgress(student, exercise, operation) { return {data:await backend.apply(scope,operation)}; },
  }});
  const remove = journal.forget;
  journal.forget = () => false;
  await store.apply(scope,{operation_id:'confirmed',expected_revision:0,action:'ready',tempo:50});
  assert.match(store.conflictNotice(),/^Local cleanup failed/);
  journal.forget = remove;
  store.acknowledge();
  assert.equal(store.conflictNotice(),'');
  assert.equal(journal.pending(),false);
  assert.equal(backend.writes.length,1);
});

test('successful offline replay needs no disk cleanup on a memory-only device',async () => {
  globalThis.window = {get localStorage() { throw Error('unavailable'); }};
  const scope = {student:'no-storage',exerciseVersion};
  try {
    const journal = attemptJournal(scope.student,1), backend = memoryStore();
    journal.save(exerciseVersion,{operation_id:'pending',action:'correct',expected_revision:0,
      group_first:18,performed_at:'2026-12-29T12:00:00Z'});
    const store = coordinationStore({journal,signal:new AbortController().signal,browserData:{
      async readPracticeGeneration() { return {outcome:'generation_loaded',credentialGeneration:1}; },
      async coordinationProgress(student, exercise, operation) {
        return {data:operation ? await backend.apply(scope,operation) : await backend.load(scope)};
      },
    }});
    assert.equal((await store.load(scope)).groups[18].streak,1);
    assert.equal(store.conflictNotice(),'');
    assert.equal(journal.pending(),false);
  } finally { delete globalThis.window; }
});

test('memory-only quarantine still removes an earlier durable copy',() => {
  const storage = {setItem(key,value){this[key]=value;},removeItem(key){delete this[key];}};
  globalThis.window = {localStorage:storage};
  try {
    const journal = attemptJournal('mixed-storage',1), operation = {operation_id:'pending'};
    const key = journal.save(exerciseVersion,operation);
    storage.setItem = () => { throw Error('quota'); };
    journal.quarantine(key,operation,'stale');
    assert.equal(journal.forget(key),true);
    assert.equal(storage[key],undefined);
  } finally { delete globalThis.window; }
});

async function earlyFinish(student) {
  const scope={student,exerciseVersion}, journal=attemptJournal(student,1);
  const backend=memoryStore(), receipts=[];
  const data=await backend.load(scope);
  data.groups[4].streak=4;
  backend.seed(scope,data);
  function open(creditRecall,afterApply) {
    return coordinationStore({journal,signal:new AbortController().signal,recall:{credit:creditRecall,afterAcceptance(){}},browserData:{
      async readPracticeGeneration(){return {outcome:'generation_loaded',credentialGeneration:1};},
      async coordinationProgress(student,exercise,operation){
        if(!operation) return {data:await backend.load(scope)};
        const result=await backend.apply(scope,operation);
        afterApply?.();
        return {data:result};
      }
    }});
  }
  return {scope,journal,backend,receipts,open};
}

test('replay of an accepted early completion recovers its receipt exactly once',async()=>{
  const {scope,journal,backend,receipts,open:connect}=await earlyFinish('early');
  let drop=true;
  const open=()=>connect(id=>{
    if(receipts.length<2){receipts.push('retry');throw Error('quota');}
    receipts.push(id);
  },()=>{if(drop){drop=false;throw Error('offline');}});
  const operation={operation_id:'finish',group_first:4,expected_revision:0,action:'correct',performed_at:new Date().toISOString()};
  await assert.rejects(open().apply(scope,operation,{creditOnAcceptance:true}),/offline/);
  const blocked=open();
  await blocked.load(scope);
  assert.equal(blocked.recallDeferred(),true);
  assert.equal((await blocked.apply(scope,{operation_id:'next',expected_revision:1,action:'ready',tempo:50})).outcome,'applied');
  assert.equal(journal.pending(),true);
  await open().load(scope);
  await open().load(scope);
  assert.deepEqual(receipts,['retry','retry','finish']);
  assert.deepEqual(backend.writes.map(row=>row.operation_id),['finish','next']);
});

test('a cached client retiring the ordinary attempt leaves its replayable recall receipt',async t=>{
  const storage=fakeStorage();
  globalThis.window={localStorage:storage};
  t.after(()=>delete globalThis.window);
  const {scope,journal,backend,receipts,open}=await earlyFinish('cached');
  const operation={operation_id:'retired',group_first:4,expected_revision:0,action:'correct',performed_at:new Date().toISOString()};
  const key=journal.save(exerciseVersion,operation,{creditOnAcceptance:true});
  await backend.apply(scope,JSON.parse(storage.getItem(key)).operation);
  // A cached store reads and retires only the primary operation.
  assert.equal(journal.entries(exerciseVersion).length,1);
  journal.forget(key);
  assert.equal(journal.entries(exerciseVersion).length,0);
  let fail=true;
  const store=open(id=>{if(fail){fail=false;throw Error('quota');}receipts.push(id);});
  await store.load(scope);
  assert.deepEqual(receipts,['retired']);
  assert.equal(backend.writes.length,1);
  assert.equal(journal.pending(),false);
});

test('cleanup survives navigation and never widens the rejected generation',async()=>{
  const storage=fakeStorage(), sessionStorage=fakeStorage();
  const old='apartmender:recall:k545-v1:old:1:option';
  const recent='apartmender:recall:k545-v1:old:2:option';
  storage[old]=storage[recent]='{}';
  const remove=storage.removeItem;
  storage.removeItem=()=>{throw Error('interrupted');};
  globalThis.window={localStorage:storage,sessionStorage};
  try {
    let signedOut=false;
    await clearRevokedPractice('old',1,[],{
      sessionIdentity:async()=>({userId:'old'}),
      readPracticeGeneration:async()=>({outcome:'account_denied'}),
      signOut:async()=>{signedOut=true;},
    });
    assert.equal(signedOut,true);
    globalThis.window.sessionStorage=fakeStorage(); // A fresh tab only inherits durable storage.
    storage.removeItem=remove;
    const calls=[];
    await resumePracticeCleanup(student=>[{clear:async cutoff=>calls.push([student,cutoff])}]);
    await resumePracticeCleanup(()=>assert.fail('already cleared'));
    assert.deepEqual(calls,[['old',1]]);
    assert.equal(storage[old],undefined);
    assert.equal(storage[recent],'{}');
  } finally {delete globalThis.window;}
});

test('peer confirmation protects newer volatile work after rejection',async()=>{
  const old=attemptJournal('peer',1), recent=attemptJournal('peer',2);
  old.save(exerciseVersion,{operation_id:'prior'});
  recent.save(exerciseVersion,{operation_id:'current'});
  const data={sessionIdentity:async()=>({userId:'peer'}),readPracticeGeneration:async()=>({outcome:'retry'})};
  const revocation=studentRevocation({student:'peer',recorders:[],browserData:data});
  await revocation.verifyPeer(1);
  assert.equal(old.pending(),true);
  data.readPracticeGeneration=async()=>({outcome:'account_denied'});
  await revocation.verifyPeer(1);
  assert.equal(old.pending(),false);
  assert.equal(recent.pending(),true);
  clearAttempts('peer');
});

test('a summary purge failure keeps the rejection retryable after navigation',async()=>{
  const storage=fakeStorage(),sessionStorage=fakeStorage();
  const key='apartmender-weekly-summary-v1:old';
  storage[key]='cached';
  const remove=storage.removeItem;
  storage.removeItem=function(name){if(name===key)throw Error('locked'); remove.call(this,name);};
  globalThis.window={localStorage:storage,sessionStorage};
  try {
    await clearRevokedPractice('old',1,[],{sessionIdentity:async()=>({userId:'other'})});
    assert.equal(storage[key],'cached');
    storage.removeItem=remove;
    await resumePracticeCleanup(()=>[]);
    assert.equal(storage[key],undefined);
  } finally {delete globalThis.window;}
});

test('mixed-cache revocation clears old and current memory journals through the rejected cutoff',async()=>{
  const legacy=await import('../docs/login/practice/coordination/attempts.js');
  const old=legacy.attemptJournal('mixed',1);
  old.save(exerciseVersion,{operation_id:'legacy'});
  const live=attemptJournal('mixed',1);
  live.save(exerciseVersion,{operation_id:'live'});
  let signedOut=false;
  globalThis.window={localStorage:fakeStorage(),sessionStorage:fakeStorage(),location:{replace(){}}};
  try {
    await clearRevokedPractice('mixed',1,[],{
      sessionIdentity:async()=>({userId:'mixed'}),
      readPracticeGeneration:async()=>({outcome:'account_denied'}),
      signOut:async()=>{signedOut=true;},
    },()=>legacy.hasMemoryAttempts('mixed'));
    assert.equal(old.pending(),false);
    assert.equal(live.pending(),false);
    assert.equal(signedOut,true);
  } finally {delete globalThis.window;}
});

test('a dismissed cached rejection cannot become an accepted fifth Correct later',async t=>{
  const storage=fakeStorage();
  globalThis.window={localStorage:storage};
  t.after(()=>delete globalThis.window);
  const {scope,journal,backend,receipts,open}=await earlyFinish('dismissed');
  const operation={operation_id:'rejected',group_first:4,expected_revision:0,action:'correct',performed_at:new Date().toISOString()};
  const key=journal.save(exerciseVersion,operation,{creditOnAcceptance:true});
  // Old clients quarantine and dismiss only the primary, leaving credit: intact.
  storage.setItem(key,JSON.stringify({operation,reason:'rejected'}));
  storage.removeItem(key);
  const store=open(id=>receipts.push(id));
  const result=await store.load(scope);
  assert.equal(result.groups[4].streak,4);
  assert.equal(backend.writes.length,0);
  assert.deepEqual(receipts,[]);
  assert.equal(journal.pending(),false);
});

test('an offline peer rechecks the rejected generation on reconnect',async t=>{
  const events=new EventTarget();
  const previous=globalThis.addEventListener;
  globalThis.addEventListener=events.addEventListener.bind(events);
  t.after(()=>{if(previous)globalThis.addEventListener=previous;else delete globalThis.addEventListener;});
  let online=false;
  const cleared=[];
  const revocation=studentRevocation({student:'offline',recorders:[{clear:async through=>cleared.push(through)}],browserData:{
    sessionIdentity:async()=>({userId:'offline'}),
    readPracticeGeneration:async()=>online?{outcome:'generation_loaded',credentialGeneration:3}:{outcome:'practice_unavailable'}
  }});
  await revocation.verifyPeer(1);
  assert.deepEqual(cleared,[]);
  online=true;
  events.dispatchEvent(new Event('online'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(cleared,[1]);
});

test('duplicate peer notice retries a deferred sign-out without repeating cleanup',async t=>{
  let redirects=0;
  globalThis.window={localStorage:fakeStorage(),sessionStorage:fakeStorage(),location:{replace(){redirects++;}}};
  t.after(()=>delete globalThis.window);
  let reads=0, signs=0, clears=0;
  const revocation=studentRevocation({student:'delayed',recorders:[{clear:async()=>clears++}],browserData:{
    sessionIdentity:async()=>({userId:'delayed'}),
    readPracticeGeneration:async()=>({outcome:[2,3].includes(++reads)?'practice_unavailable':'account_denied'}),
    signOut:async()=>({outcome:++signs===1?'logout_failed':'signed_out'})
  }});
  await revocation.verifyPeer(1);
  assert.equal(signs,0);
  await revocation.verifyPeer(1);
  assert.equal(signs,1);
  assert.equal(redirects,0);
  await revocation.verifyPeer(1);
  assert.equal(signs,2);
  assert.equal(redirects,1);
  assert.equal(clears,1);
});
