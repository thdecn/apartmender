import { revocationHandler } from '../docs/login/practice/revocation.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { attemptJournal, clearAttempts } from '../docs/login/practice/coordination/attempts.js';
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
  reopened.acknowledge();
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

test('definitive revocation clears old queues once and leaves a new account alone', async () => {
  const journal = attemptJournal('old',1);
  journal.save(exerciseVersion,{operation_id:'old-attempt'});
  const calls = [];
  const revoke = revocationHandler('old', {
    sessionIdentity:async () => ({userId:'new'}),
    signOut:async () => assert.fail('new account signed out'),
  },[{clear:async () => calls.push('clear')}],() => calls.push('hide'));
  await Promise.all([revoke(1),revoke(1)]);
  assert.deepEqual(calls,['hide','clear']);
  assert.equal(journal.pending(),false);
});

test('a late revocation cannot purge or sign out a recovered generation', async () => {
  const recovered = attemptJournal('returned',2);
  recovered.save(exerciseVersion,{operation_id:'recent'});
  const revoke = revocationHandler('returned',{sessionIdentity:async () => ({userId:'returned'}),
    readPracticeGeneration:async () => ({credentialGeneration:2})},[],() => assert.fail('newer account hidden'),() => 2);
  await revoke(1);
  assert.equal(recovered.pending(),true);
  clearAttempts('returned');
});

test('legacy status-only signals hide the page and revalidate before pruning', async () => {
  const events = [];
  let receive;
  const channel = {addEventListener(_,fn) { receive = fn; }};
  const data = {
    sessionIdentity:async () => ({userId:'returning'}),
    readPracticeGeneration:async () => ({credentialGeneration:3}),
    signOut:async () => assert.fail('newer account signed out'),
  };
  revocationHandler('returning',data,[{clear:async cutoff => events.push(cutoff)}],
    () => events.push('hidden'),() => 3,channel);
  receive({data:{status:'hard_revoked'}});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events,['hidden',2]);
});

test('summary and startup reject stale revocation before blocking the recovered view or peers', async () => {
  const erased = [];
  const channel = {addEventListener() {},postMessage() { assert.fail('stale revocation sent'); }};
  const revoke = revocationHandler('returning',{
    sessionIdentity:async () => ({userId:'returning'}),
    readPracticeGeneration:async () => ({credentialGeneration:2}),
    signOut:async () => assert.fail('newer account signed out'),
  },[{clear:async generation => erased.push(generation)}],() => assert.fail('summary hidden'),undefined,channel);
  await revoke(1);
  assert.deepEqual(erased,[1]);
});

test('failed cleanup stays retryable and cached peers receive only non-destructive blocks', async () => {
  const sent = [];
  const channel = {addEventListener() {},postMessage(data) { sent.push(data); }};
  let count = 0;
  const revoke = revocationHandler('old',{sessionIdentity:async () => ({userId:'other'})},
    [{clear:async () => { if (++count < 3) throw Error('unavailable'); }}],() => {},() => 1,channel);
  await revoke(1);
  await revoke(1);
  assert.equal(count,3);
  assert.deepEqual(sent[0],{status:'account_denied',revokedThrough:1});
});

test('a current denial of an older event also revokes the active generation', async () => {
  const actions = [];
  let reads = 0;
  const revoke = revocationHandler('old',{
    sessionIdentity:async () => ({userId:++reads === 1 ? 'old' : 'different'}),
    readPracticeGeneration:async () => ({outcome:'account_denied'}),
  },[{clear:async through => actions.push(through)}],() => actions.push('hide'),() => 2);
  await revoke(1);
  assert.deepEqual(actions,['hide',2]);
});

test('legacy offline notice blocks access without erasing unverified attempts', async () => {
  const actions = [];
  let reads = 0;
  const revoke = revocationHandler('old',{
    sessionIdentity:async () => ({userId:++reads === 1 ? 'old' : 'different'}),
    readPracticeGeneration:async () => ({outcome:'retry'}),
  },[{clear:async through => actions.push(through)}],() => actions.push('hide'),() => 2);
  await revoke(undefined,true);
  assert.deepEqual(actions,['hide']);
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
    const revoke = revocationHandler('blocked',{sessionIdentity:async () => ({userId:'other'})},[],() => {});
    await revoke(1);
    assert.equal(failed,true);
    assert.equal(storage[key],undefined);
  } finally { delete globalThis.window; }
});
