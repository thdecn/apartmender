import { ranges } from './progress.js';
import { practiceAccessLost } from '../practice-start.js?passages=1';

export function coordinationStore({browserData, journal, signal, onAccessLost, onUnavailable}) {
  const conflicts = new Set();
  async function request(scope, operation) {
    signal.throwIfAborted();
    const result = await browserData.coordinationProgress(scope.student, scope.exerciseVersion, operation, signal);
    signal.throwIfAborted();
    if (practiceAccessLost(result.outcome)) onAccessLost(result.outcome);
    if (result.outcome === 'assignment_unavailable') onUnavailable();
    if (result.outcome === 'rejected') return result;
    const {data} = result;
    if (!Number.isSafeInteger(data?.revision) || !(data.bpm > 0) ||
        !ranges.every(({first}) => data.groups?.[first]) ||
        (operation && !['applied','replayed','stale'].includes(data.outcome))) {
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
      journal.quarantine(key);
      conflicts.add(key);
    } else journal.forget(key);
    return result;
  }

  async function load(scope) {
    for (const {key, operation} of journal.entries(scope.exerciseVersion)) {
      if (operation === null) conflicts.add(key);
      else await apply(scope, operation, key);
    }
    return request(scope);
  }
  return {load, apply, hasConflict:() => conflicts.size > 0,
    acknowledge() { conflicts.forEach(journal.forget); conflicts.clear(); }};
}
