import { safeLocalStorage } from './weekly-summary-cache.js';

const pending = new Map();
const lastRead = new Map();
const prefix = student => 'apartmender.material.v1.' + student + '.';

// Replay dated completions against current storage, never a stale snapshot.
// Retain operations until a read and write both succeed.
function flush(key) {
  const changes = pending.get(key);
  if (!changes) return;
  try {
    const disk = safeLocalStorage();
    const current = disk.getItem(key);
    const value = changes.reduce((previous, apply) => apply(previous), current);
    if (value !== current) disk.setItem(key, value);
    lastRead.set(key, value);
    pending.delete(key);
  } catch { /* Retry on the next read, visit or departure. */ }
}

export function retryMaterialWrites(student) {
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
      if (!pending.has(key)) {
        const disk = safeLocalStorage();
        if (disk) lastRead.set(key, disk.getItem(key));
      }
      return (pending.get(key) ?? []).reduce((value, apply) => apply(value), lastRead.get(key) ?? null);
    },
    setItem(name, value) {
      this.update(name, () => value);
    },
    update(name, apply) {
      const key = scope + name;
      const changes = pending.get(key) ?? [];
      changes.push(apply);
      pending.set(key, changes);
      flush(key);
    },
  };
}

export function forgetMaterialMemory(student, through) {
  const start = prefix(student);
  const expired = key => key.startsWith(start) && Number(key.slice(start.length).split('.')[0]) <= through;
  for (const cache of [pending, lastRead]) {
    for (const key of cache.keys()) if (expired(key)) cache.delete(key);
  }
  return expired;
}

export function clearMaterial(student, through) {
  const expired = forgetMaterialMemory(student, through);
  try {
    if (typeof window === 'undefined') return true;
    const storage = window.localStorage;
    for (const key of Object.keys(storage)) if (expired(key)) storage.removeItem(key);
    return true;
  } catch { return false; }
}
