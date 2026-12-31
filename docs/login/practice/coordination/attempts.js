import {clearGenerations} from '../saved-generation.js';
import { safeLocalStorage } from '../weekly-summary-cache.js';

const memory = new Map();
// A failed retry or quarantine write can leave an earlier durable copy.
const durable = new Set();
const studentPrefix = student => 'apartmender:attempt:' + student + ':';

function keys(prefix, failed = () => {}) {
  const all = new Set(memory.keys());
  try {
    for (const key of Object.keys(typeof window === "undefined" ? {} : window.localStorage)) all.add(key);
  } catch { failed(); }
  return [...all].filter(key => key.startsWith(prefix));
}

function write(key, saved) {
  try {
    safeLocalStorage().setItem(key, saved);
    durable.add(key);
    memory.delete(key);
  } catch { memory.set(key, saved); }
}

function forget(key) {
  if (memory.delete(key) && !durable.has(key)) return true;
  try {
    if (typeof window !== "undefined") window.localStorage.removeItem(key);
    durable.delete(key);
    return true;
  }
  catch { return false; }
}

export function hasMemoryAttempts(student, generation) {
  const prefix = studentPrefix(student) + (generation === undefined ? '' : generation + ':');
  return [...memory.keys()].some(key => key.startsWith(prefix));
}

export function clearAttempts(student, through = Infinity) {
  const owner = studentPrefix(student);
  let cleared = true;
  const entries = keys(owner, () => { cleared = false; });
  return clearGenerations(entries,owner,through,forget) && cleared;
}

// Persist before sending. A second tab must never overwrite an attempt.
// With storage blocked, keep the same UUID across visits on this page.
export function attemptJournal(student, generation) {
  const prefix = studentPrefix(student) + generation + ':';
  // Older clients retire the ordinary attempt after replay. Keep a second
  // copy outside their exercise filter until a recall-aware reader credits it.
  const backup = key => prefix + 'credit:' + key.slice(prefix.length);
  const primary = key => key.replace(prefix + 'credit:',prefix);
  clearAttempts(student,generation - 1);
  // A device without storage can practice in memory. Once storage has
  // worked, a failed read must not let Ready supersede an earlier rating.
  let storageAvailable = !!safeLocalStorage();
  function pendingKeys() {
    let unreadable = false;
    const pending = keys(prefix, () => { unreadable = true; });
    if (unreadable && storageAvailable) return null;
    storageAvailable ||= !!safeLocalStorage();
    return pending;
  }
  return {
    generation,
    discardIfObsolete(current) {
      if (current > generation) keys(prefix).forEach(forget);
      return current !== generation;
    },
    entries(exercise, {includeCredit = false} = {}) {
      const pending = pendingKeys();
      if (!pending) throw Error('Cannot read pending attempts');
      const attempts = new Set((includeCredit ? pending.map(primary) : pending).filter(key => key.startsWith(prefix + exercise + ':')));
      return [...attempts].map(key => {
        if (!pending.includes(key)) key = backup(key);
        if (!memory.has(key)) durable.add(key);
        const saved = memory.get(key) ?? window.localStorage.getItem(key);
        if (!saved) return null;
        const entry = {key, ...JSON.parse(saved)};
        if (primary(key) !== key) entry.creditOnly = true;
        return entry;
      }).filter(Boolean);
    },
    forget(key, {includeCredit = false} = {}) {
      // Unversioned cached stores only know the ordinary operation.
      if (!includeCredit) return forget(key);
      const original = primary(key);
      const saved = new Set(pendingKeys() ?? [original,backup(original)]);
      return [original,backup(original)].every(item => !saved.has(item) || forget(item));
    },
    quarantine(key, operation, reason) {
      const original = primary(key);
      write(original, JSON.stringify({operation, reason}));
      forget(backup(original));
    },
    memoryOnly() { return hasMemoryAttempts(student, generation); },
    pending() { return pendingKeys()?.length !== 0; },
    save(exercise, operation, {creditOnAcceptance} = {}) {
      const key = prefix + exercise + ':' + operation.operation_id;
      const saved = JSON.stringify({operation, creditOnAcceptance});
      write(key, saved);
      if (creditOnAcceptance) write(backup(key), saved);
      storageAvailable ||= !memory.has(key);
      return key;
    },
  };
}
