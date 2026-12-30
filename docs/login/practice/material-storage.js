import { safeLocalStorage } from './weekly-summary-cache.js';

const pending = new Map();
const lastRead = new Map();
const prefix = student => 'apartmender.material.v1.' + student + '.';

// A changed durable value wins over an older failed write. Unknown disk
// state must never be overwritten by a fallback session.
function flush(key) {
  const change = pending.get(key);
  if (!change || change.before === undefined) return;
  try {
    const disk = safeLocalStorage();
    const current = disk.getItem(key);
    if (current === change.before) {
      disk.setItem(key, change.value);
      lastRead.set(key, change.value);
    } else lastRead.set(key, current);
    pending.delete(key);
  } catch { /* Retry on the next read, visit or departure. */ }
}

export function unsavedMaterial(student) {
  let unsaved = false;
  for (const key of pending.keys()) {
    if (!key.startsWith(prefix(student))) continue;
    flush(key);
    if (pending.has(key) && !key.endsWith('.zone')) unsaved = true;
  }
  return unsaved;
}

export function materialStorage(student, generation) {
  const scope = prefix(student) + generation + '.';
  return {
    getItem(name) {
      const key = scope + name;
      flush(key);
      if (pending.has(key)) return pending.get(key).value;
      const disk = safeLocalStorage();
      if (!disk) return lastRead.get(key) ?? null;
      const value = disk.getItem(key); // On a failed read require a retry.
      lastRead.set(key, value);
      return value;
    },
    setItem(name, value) {
      const key = scope + name;
      if (!lastRead.has(key) && !pending.has(key)) this.getItem(name);
      pending.set(key, {before:lastRead.get(key), value});
      flush(key);
    },
  };
}

export function clearMaterial(student, through) {
  const start = prefix(student);
  const expired = key => key.startsWith(start) && Number(key.slice(start.length).split('.')[0]) <= through;
  for (const cache of [pending, lastRead]) {
    for (const key of cache.keys()) if (expired(key)) cache.delete(key);
  }
  try {
    if (typeof window === 'undefined') return true;
    const storage = window.localStorage;
    for (const key of Object.keys(storage)) if (expired(key)) storage.removeItem(key);
    return true;
  } catch { return false; }
}
