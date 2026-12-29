import { ranges } from './progress.js';
import { practiceAccessLost } from '../practice-start.js?passages=1';

function acknowledged(snapshot, operation) {
  const {revision, appliedRevision, outcome} = snapshot;
  if (outcome === 'stale') return revision !== operation.expected_revision;
  if (!Number.isSafeInteger(appliedRevision) || appliedRevision !== operation.expected_revision + 1) return false;
  return outcome === 'applied' ? revision === appliedRevision
    : outcome === 'replayed' && revision >= appliedRevision;
}

export function coordinationStore({browserData, journal, signal, onAccessLost, onUnavailable}) {
  const conflicts = new Map();
  async function request(scope, operation) {
    signal.throwIfAborted();
    if (operation) {
      const current = await browserData.readPracticeGeneration(scope.student);
      signal.throwIfAborted();
      if (practiceAccessLost(current.outcome)) onAccessLost(current.outcome);
      if (current.outcome !== 'generation_loaded') throw Error('Generation unavailable');
      if (!journal.matches(current.credentialGeneration)) {
        onAccessLost('unauthenticated');
        throw Error('Generation changed');
      }
    }
    const result = await browserData.coordinationProgress(scope.student, scope.exerciseVersion, operation, signal);
    signal.throwIfAborted();
    if (practiceAccessLost(result.outcome)) onAccessLost(result.outcome);
    if (result.outcome === 'assignment_unavailable') onUnavailable();
    if (result.outcome === 'rejected') return result;
    const {data} = result;
    if (!Number.isSafeInteger(data?.revision) || !(data.bpm > 0) ||
        !ranges.every(({first}) => data.groups?.[first]) ||
        (operation && !acknowledged(data,operation))) {
      throw Error('Progress unavailable');
    }
    return data;
  }

  async function apply(scope, operation, existingKey) {
    signal.throwIfAborted();
    const key = existingKey ?? journal.save(scope.exerciseVersion, operation);
    const result = await request(scope, operation);
    // Keep stale attempts through interrupted loads until the Student
    // acknowledges the conflict. Never rebase a rating onto another prompt.
    if (['stale','rejected'].includes(result.outcome)) {
      journal.quarantine(key, operation, result.outcome);
      conflicts.set(key, operation);
    } else journal.forget(key);
    return result;
  }

  async function load(scope) {
    for (const {key, operation, reason} of journal.entries(scope.exerciseVersion)) {
      if (reason) conflicts.set(key, operation);
      else await apply(scope, operation, key);
    }
    return request(scope);
  }
  function conflictNotice() {
    return [...conflicts.values()].map(({action, group_first, tempo}) => {
      const target = group_first ? 'group starting at bar ' + group_first : tempo + ' BPM';
      return 'Not counted: ' + action + ' (' + target + ').';
    }).join(' ');
  }
  return {load, apply, conflictNotice,
    acknowledge() {
      for (const key of conflicts.keys()) journal.forget(key);
      conflicts.clear();
    }};
}
