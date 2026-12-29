import { ranges } from './progress.js';

// Journal before sending. Even a tab closed during a write can retry the exact
// operation. Distinct keys prevent a second tab from overwriting an attempt.
export function coordinationStore({browserData, storage, signal, onAccessLost, onConflict, onUnavailable}) {
  const prefix = scope => 'apartmender:attempt:' + scope.student + ':' + scope.exerciseVersion + ':';

  async function request(scope, operation) {
    signal.throwIfAborted();
    const result = await browserData.coordinationProgress(scope.student, scope.exerciseVersion, operation, signal);
    signal.throwIfAborted();
    if (['identity_changed','password_completion_required','unauthenticated'].includes(result.outcome)) {
      onAccessLost(result.outcome);
    }
    const {data, error} = result;
    if (error?.code === '42501') onUnavailable();
    if (result.status === 401) onAccessLost('unauthenticated');
    if (error || !Number.isSafeInteger(data?.revision) || !(data.bpm > 0) ||
        !ranges.every(({first}) => data.groups?.[first]) ||
        (operation && !['applied','replayed','stale'].includes(data.outcome))) {
      throw Error('Progress unavailable');
    }
    return data;
  }

  async function apply(scope, operation) {
    const key = prefix(scope) + operation.operation_id;
    storage.setItem(key, JSON.stringify(operation));
    const result = await request(scope, operation);
    if (result.outcome === 'stale') onConflict();
    storage.removeItem(key);
    return result;
  }

  async function load(scope) {
    const keys = Object.keys(storage).filter(key => key.startsWith(prefix(scope)));
    for (const key of keys) {
      const saved = storage.getItem(key);
      if (saved) await apply(scope, JSON.parse(saved));
    }
    return request(scope);
  }
  return {load, apply};
}
