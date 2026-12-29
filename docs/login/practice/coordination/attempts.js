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

function write(key, saved) {
  try {
    safeLocalStorage().setItem(key, saved);
    memory.delete(key);
  } catch { memory.set(key, saved); }
}

function forget(key) {
  memory.delete(key);
  try { safeLocalStorage()?.removeItem(key); }
  catch { /* A surviving receipt will be retried with its original UUID. */ }
}

export const revokesPractice = status => status === 'hard_revoked' || status === 'missing_identity';

export function practiceChannel(student) {
  try { return new BroadcastChannel('apartmender-practice-access:' + student); }
  catch { return null; }
}

export function clearAttempts(student) {
  keys(studentPrefix(student)).forEach(forget);
}

// Persist before sending. A second tab must never overwrite an attempt.
// With storage blocked, keep the same UUID across visits on this page.
export function attemptJournal(student, generation) {
  const owner = studentPrefix(student);
  const prefix = owner + generation + ':';
  for (const key of keys(owner)) {
    const savedGeneration = Number(key.slice(owner.length).split(':',1)[0]);
    if (Number.isSafeInteger(savedGeneration) && savedGeneration < generation) forget(key);
  }
  return {
    generation,
    discardIfObsolete(current) {
      if (current > generation) keys(prefix).forEach(forget);
      return current !== generation;
    },
    entries(exercise) {
      return keys(prefix + exercise + ':').map(key => {
        const saved = memory.get(key) ?? safeLocalStorage()?.getItem(key);
        return saved && {key, ...JSON.parse(saved)};
      }).filter(Boolean);
    },
    forget,
    quarantine(key, operation, reason) { write(key, JSON.stringify({operation, reason})); },
    pending() { return keys(prefix).length > 0; },
    save(exercise, operation) {
      const key = prefix + exercise + ':' + operation.operation_id;
      write(key, JSON.stringify({operation}));
      return key;
    },
  };
}
