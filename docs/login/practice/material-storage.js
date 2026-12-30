import { safeLocalStorage } from './weekly-summary-cache.js';

// Each completion has its own key. Two tabs can flush in either order without
// replacing one another's visits or counting a retried write twice.
const pending = new Map();
const prefix = student => 'apartmender.material.v1.' + student + '.';
const cleanup = new Map();
const cleanupKey = student => 'apartmender.material-cleanup.' + student;

function disk() {
  const storage = safeLocalStorage();
  if (!storage) throw Error('Progress unavailable');
  return storage;
}

function flush(key) {
  if (!pending.has(key)) return;
  try {
    const storage = disk();
    const value = pending.get(key);
    if (storage.getItem(key) !== value) storage.setItem(key, value);
    pending.delete(key);
  } catch { /* Retry on the next read, visit or departure. */ }
}

export function retryMaterialWrites(student) {
  retryCleanup(student);
  let unsaved = false;
  for (const key of pending.keys()) {
    if (!key.startsWith(prefix(student))) continue;
    flush(key);
    if (pending.has(key) && !key.endsWith('.zone')) unsaved = true;
  }
  return unsaved;
}

export function materialStorage(student, generation) {
  retryCleanup(student);
  const scope = prefix(student) + generation + '.';
  return {
    getItem(name) {
      const key = scope + name;
      flush(key);
      return pending.get(key) ?? disk().getItem(key);
    },
    setItem(name, value) {
      const key = scope + name;
      pending.set(key, value);
      flush(key);
    },
    dates(name) {
      const start = scope + name + '.visit.';
      const storage = disk();
      const keys = new Set([...Object.keys(storage), ...pending.keys()]);
      const dates = [];
      for (const key of keys) {
        if (!key.startsWith(start)) continue;
        const value = pending.get(key) ?? storage.getItem(key);
        if (!value || !Number.isSafeInteger(Number(value))) throw Error('Invalid visit');
        dates.push(Number(value));
      }
      return dates.sort((a,b) => a-b);
    },
  };
}

export function forgetMaterialMemory(student, through) {
  const start = prefix(student);
  const expired = key => key.startsWith(start) && Number(key.slice(start.length).split('.')[0]) <= through;
  for (const key of pending.keys()) if (expired(key)) pending.delete(key);
  return expired;
}

function retryCleanup(student) {
  let through = cleanup.get(student) ?? 0;
  try { through = Math.max(through, Number(window.sessionStorage.getItem(cleanupKey(student))) || 0); }
  catch { /* The in-memory cutoff remains available. */ }
  if (through) clearMaterial(student, through);
}

export function clearMaterial(student, through) {
  through = Math.max(through, cleanup.get(student) ?? 0);
  const expired = forgetMaterialMemory(student, through);
  if (typeof window === 'undefined') return true;
  try {
    const storage = disk();
    for (const key of Object.keys(storage)) if (expired(key)) storage.removeItem(key);
    cleanup.delete(student);
    try { window.sessionStorage.removeItem(cleanupKey(student)); } catch {}
    return true;
  } catch {
    // Preserve the cutoff even if a revoked tab navigates away before retry.
    if (!cleanup.has(student) && window.setTimeout) {
      const retry = () => {
        if (cleanup.has(student) && !clearMaterial(student,cleanup.get(student))) window.setTimeout(retry,5000);
      };
      window.setTimeout(retry,1000);
    }
    cleanup.set(student, through);
    try { window.sessionStorage.setItem(cleanupKey(student),String(through)); } catch {}
    return false;
  }
}
