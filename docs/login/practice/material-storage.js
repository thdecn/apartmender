import { safeLocalStorage } from './weekly-summary-cache.js';

const volatile = new Map();
const lastRead = new Map();
const memoryOnly = new Set();
const prefix = student => 'apartmender.material.v1.' + student + '.';

export function materialStorage(student, generation) {
  const scope = prefix(student) + generation + '.';
  return {
    getItem(key) {
      if (volatile.has(scope + key)) return volatile.get(scope + key);
      if (memoryOnly.has(scope)) return lastRead.get(scope + key) ?? null;
      const storage = safeLocalStorage();
      if (!storage) {
        // Stay in memory for this page. Never overwrite unknown disk state
        // when a browser grants storage again after a denied read.
        memoryOnly.add(scope);
        return lastRead.get(scope + key) ?? null;
      }
      const value = storage.getItem(scope + key); // On a failed read require a retry.
      lastRead.set(scope + key, value);
      return value;
    },
    setItem(key, value) {
      try {
        if (memoryOnly.has(scope)) return volatile.set(scope + key, value);
        safeLocalStorage().setItem(scope + key, value);
        lastRead.set(scope + key, value);
        volatile.delete(scope + key);
      } catch { volatile.set(scope + key, value); }
    },
  };
}

export function clearMaterial(student, through) {
  const start = prefix(student);
  const expired = key => key.startsWith(start) && Number(key.slice(start.length).split('.')[0]) <= through;
  for (const cache of [volatile, lastRead, memoryOnly]) {
    for (const key of cache.keys()) if (expired(key)) cache.delete(key);
  }
  try {
    if (typeof window === 'undefined') return true;
    const storage = window.localStorage;
    for (const key of Object.keys(storage)) if (expired(key)) storage.removeItem(key);
    return true;
  } catch { return false; }
}
