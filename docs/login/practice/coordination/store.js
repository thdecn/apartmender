import { ranges } from './progress.js';
import { practiceAccessLost } from '../practice-start.js?passages=1';

function practiceDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

function distinct(values, valid) {
  return Array.isArray(values) && values.every(valid) && new Set(values).size === values.length;
}

function validGroup(group, {first, last}) {
  const bar = value => Number.isInteger(value) && value >= first && value <= last;
  const internal = value => bar(value) && value > first;
  if (!group || !bar(group.start) || !Number.isInteger(group.streak) || group.streak < 0 || group.streak > 4 ||
      !['chain','retrieve'].includes(group.stage) || !['full','internal'].includes(group.mode) ||
      !distinct(group.pool,internal) || !distinct(group.covered,internal) || !distinct(group.easyDays,practiceDay) ||
      typeof group.graduated !== 'boolean') return false;
  if (group.graduated ? !practiceDay(group.graduationDay) : group.graduationDay !== undefined) return false;
  if (group.pending === null) return true;
  return group.stage === 'retrieve' && (group.mode === 'full' ? group.pending === first : internal(group.pending));
}

function validProgress(snapshot) {
  return Number.isSafeInteger(snapshot?.revision) && snapshot.revision >= 0 &&
    Number.isSafeInteger(snapshot.bpm) && snapshot.bpm > 0 && snapshot.bpm % 5 === 0 &&
    !Array.isArray(snapshot.groups) && ranges.every(range => validGroup(snapshot.groups?.[range.first],range));
}

function acknowledged(snapshot, operation) {
  const {revision, appliedRevision, outcome} = snapshot;
  if (outcome === 'stale') return revision !== operation.expected_revision;
  if (!Number.isSafeInteger(appliedRevision) || appliedRevision !== operation.expected_revision + 1) return false;
  return outcome === 'applied' ? revision === appliedRevision
    : outcome === 'replayed' && revision >= appliedRevision;
}

function checkAccess(result, signal, onAccessLost) {
  signal.throwIfAborted();
  if (practiceAccessLost(result.outcome)) onAccessLost(result.outcome);
}

export async function verifiedGeneration(browserData, student, signal, onAccessLost) {
  const result = await browserData.readPracticeGeneration(student, signal);
  checkAccess(result, signal, onAccessLost);
  return result.outcome === 'generation_loaded' ? result.credentialGeneration : null;
}

export function coordinationStore({browserData, journal, signal, onAccessLost, onUnavailable, maskForAuth, recall, observeGeneration}) {
  const journalOptions = {includeCredit:Boolean(recall)};
  const conflicts = new Map();
  const cleanup = new Set();
  // These attempts already have a server receipt. Keep the original UUID
  // for replay on reopen, but never block ordinary practice on recall storage.
  const deferred = new Set();
  function removeAttempt(key) {
    if (journal.forget(key,journalOptions)) {
      cleanup.delete(key);
      conflicts.delete(key);
    } else cleanup.add(key);
  }
  async function request(scope, operation) {
    signal.throwIfAborted();
    if (operation) {
      const generation = await verifiedGeneration(browserData, scope.student, signal, onAccessLost);
      if (generation === null) throw Error('Generation unavailable');
      observeGeneration?.(generation);
      if (journal.discardIfObsolete(generation)) {
        onAccessLost('unauthenticated');
        throw Error('Generation changed');
      }
    }
    let restore;
    const result = await browserData.coordinationProgress(scope.student, scope.exerciseVersion, operation, signal,
      () => { restore = maskForAuth?.(); });
    checkAccess(result, signal, onAccessLost);
    if (result.outcome === 'assignment_unavailable') {
      onUnavailable();
      throw Error('Assignment unavailable');
    }
    if (restore && !signal.aborted) {
      if (result.outcome === 'auth_unavailable') onAccessLost('unauthenticated');
      else restore();
      signal.throwIfAborted();
    }
    if (result.outcome === 'rejected') return result;
    const {data} = result;
    if (!validProgress(data) || (operation && !acknowledged(data,operation))) {
      throw Error('Progress unavailable');
    }
    return data;
  }

  async function apply(scope, operation, {existingKey, creditOnAcceptance, creditOnly} = {}) {
    signal.throwIfAborted();
    // Ready runs under timing ownership. Another tab may have queued a
    // rating since setup loaded. Reopen to replay it before advancing.
    if (!existingKey && operation.action === 'ready' && journal.entries(scope.exerciseVersion,journalOptions)
      .some(entry => !deferred.has(entry.key) && entry.operation.operation_id !== operation.operation_id)) {
      return {outcome:'reopen'};
    }
    const key = existingKey ?? journal.save(scope.exerciseVersion, operation, {creditOnAcceptance});
    const result = await request(scope, operation);
    // Keep stale attempts through interrupted loads until the Student
    // acknowledges the conflict. Never rebase a rating onto another prompt.
    if (['stale','rejected'].includes(result.outcome)) {
      if (creditOnly) {
        removeAttempt(key);
        return result;
      }
      journal.quarantine(key, operation, result.outcome);
      conflicts.set(key, operation);
    } else {
      if (creditOnAcceptance && recall) {
        // A failed receipt write leaves the accepted operation retryable.
        for (let attempt = 1; attempt <= 2; attempt++) {
          try { recall.credit(operation.operation_id); break; }
          catch {
            if (attempt === 2) {
              deferred.add(key);
              return result;
            }
          }
        }
        deferred.delete(key);
        if (existingKey || result.appliedRevision !== result.revision) recall.afterAcceptance();
      }
      removeAttempt(key);
    }
    return result;
  }

  async function load(scope) {
    for (const {key, operation, reason, creditOnAcceptance, creditOnly} of journal.entries(scope.exerciseVersion,journalOptions)) {
      // A cached client may have dismissed a rejection. Only replay a lone
      // receipt once its revision has passed, so it cannot become a new edit.
      if (creditOnly) {
        const snapshot = await request(scope);
        if (!validProgress(snapshot)) throw Error('Progress unavailable');
        if (snapshot.revision <= operation.expected_revision) {
          removeAttempt(key);
          continue;
        }
      }
      if (reason) conflicts.set(key, operation);
      else await apply(scope, operation, {existingKey:key, creditOnAcceptance, creditOnly});
    }
    return request(scope);
  }
  function conflictNotice() {
    const notices = [...conflicts.values()].map(({action, group_first, tempo}) => {
      const target = group_first ? 'group starting at bar ' + group_first : tempo + ' BPM';
      return 'Not counted: ' + action + ' (' + target + ').';
    });
    if (cleanup.size) notices.push('Local cleanup failed. Select Dismiss notice to retry.');
    return notices.join(' ');
  }
  return {load, apply, conflictNotice, recallDeferred:() => deferred.size > 0, memoryOnly:journal.memoryOnly,
    acknowledge() {
      for (const key of new Set([...conflicts.keys(), ...cleanup])) removeAttempt(key);
    }};
}
