import { ranges } from './progress.js';
import { practiceAccessLost } from '../practice-start.js?passages=1';

export function coordinationStore({browserData, journal, signal, onAccessLost, onUnavailable}) {
  const conflicts = [];
  async function request(scope, operation) {
    signal.throwIfAborted();
    const result = await browserData.coordinationProgress(scope.student, scope.exerciseVersion, operation, signal);
    signal.throwIfAborted();
    if (practiceAccessLost(result.outcome)) onAccessLost(result.outcome);
    if (result.outcome === 'assignment_unavailable') onUnavailable();
    const {data} = result;
    if (!Number.isSafeInteger(data?.revision) || !(data.bpm > 0) ||
        !ranges.every(({first}) => data.groups?.[first]) ||
        (operation && !['applied','replayed','stale'].includes(data.outcome))) {
      throw Error('Progress unavailable');
    }
    return data;
  }

  async function apply(scope, operation) {
    signal.throwIfAborted();
    const forget = journal.save(scope.exerciseVersion, operation);
    const result = await request(scope, operation);
    // Keep stale attempts through interrupted loads until the Student
    // acknowledges the conflict. Never rebase a rating onto another prompt.
    if (result.outcome === 'stale') conflicts.push(forget);
    else forget();
    return result;
  }

  async function load(scope) {
    for (const saved of journal.entries(scope.exerciseVersion)) await apply(scope, saved);
    return request(scope);
  }
  return {load, apply, hasConflict:() => conflicts.length > 0,
    acknowledge:() => conflicts.splice(0).forEach(forget => forget())};
}
