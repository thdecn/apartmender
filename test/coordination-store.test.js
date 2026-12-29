import test from 'node:test';
import assert from 'node:assert/strict';
import { attemptJournal, clearAttempts } from '../docs/login/practice/coordination/attempts.js';
import { coordinationStore } from '../docs/login/practice/coordination/store.js';
import { exerciseVersion } from '../docs/login/practice/coordination/progress.js';
import { memoryStore } from '../e2e/coordination-store.js';

test('revocation removes only that Student’s attempts and a new credential generation cannot replay them', () => {
  for (const student of ['first','other']) {
    attemptJournal(student,1).save(exerciseVersion,{operation_id:'pending'});
    assert.equal(attemptJournal(student,2).pending(),false);
  }
  clearAttempts('first');
  assert.equal(attemptJournal('first',1).pending(),false);
  assert.equal(attemptJournal('other',1).pending(),true);
  clearAttempts('other');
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
