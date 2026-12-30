import { safeLocalStorage } from './weekly-summary-cache.js';

const volatile = new Map();
const prefix = student => 'apartmender.material.v1.' + student + '.';

export function materialStorage(student, generation) {
  const scope = prefix(student) + generation + '.';
  return {
    getItem(key) {
      if (volatile.has(scope + key)) return volatile.get(scope + key);
      try { return safeLocalStorage()?.getItem(scope + key) ?? null; }
      catch { return null; }
    },
    setItem(key, value) {
      try {
        safeLocalStorage().setItem(scope + key, value);
        volatile.delete(scope + key);
      } catch { volatile.set(scope + key, value); }
    },
  };
}

export function clearMaterial(student, through) {
  const start = prefix(student);
  const expired = key => key.startsWith(start) && Number(key.slice(start.length).split('.')[0]) <= through;
  for (const key of volatile.keys()) if (expired(key)) volatile.delete(key);
  try {
    if (typeof window === 'undefined') return true;
    const storage = window.localStorage;
    for (const key of Object.keys(storage)) if (expired(key)) storage.removeItem(key);
    return true;
  } catch { return false; }
}
