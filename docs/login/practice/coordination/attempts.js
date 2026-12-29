import { safeLocalStorage } from '../weekly-summary-cache.js';

const memory = new Map();
const studentPrefix = student => 'apartmender:attempt:' + student + ':';

function keys(prefix) {
  const all = new Set(memory.keys());
  try {
    for (const key of Object.keys(safeLocalStorage() ?? {})) all.add(key);
  } catch { /* Continue with this page's attempts. */ }
  return [...all].filter(key => key.startsWith(prefix));
}

function forget(key) {
  memory.delete(key);
  try { safeLocalStorage()?.removeItem(key); }
  catch { /* A surviving receipt will be retried with its original UUID. */ }
}

export function clearAttempts(student) {
  keys(studentPrefix(student)).forEach(forget);
}

// Persist before sending. A second tab must never overwrite an attempt.
// With storage blocked, keep the same UUID across visits on this page.
export function attemptJournal(student, generation) {
  const prefix = studentPrefix(student) + generation + ':';
  return {
    entries(exercise) {
      return keys(prefix + exercise + ':').map(key => {
        const saved = memory.get(key) ?? safeLocalStorage()?.getItem(key);
        return saved && JSON.parse(saved);
      }).filter(Boolean);
    },
    pending() { return keys(prefix).length > 0; },
    save(exercise, operation) {
      const key = prefix + exercise + ':' + operation.operation_id;
      const saved = JSON.stringify(operation);
      try { safeLocalStorage().setItem(key, saved); }
      catch { memory.set(key, saved); }
      return () => forget(key);
    },
  };
}
