// Best-effort screen wake lock, owned by one mounted activity lifecycle.
export function createScreenAwake(navigator) {
  let wanted = false, disposed = false, pending = false, revision = 0, held = null;
  function release(lock) {
    if (!lock) return;
    try { Promise.resolve(lock.release()).catch(() => {}); } catch { /* Already released/unavailable. */ }
  }
  async function acquire() {
    if (disposed || !wanted || held || pending || typeof navigator?.wakeLock?.request !== "function") return;
    pending = true;
    const request = revision;
    try {
      const lock = await navigator.wakeLock.request("screen");
      if (disposed || !wanted || request !== revision) { release(lock); return; }
      held = lock;
      lock.addEventListener("release", () => { if (held === lock) held = null; });
    } catch { /* Browser permission/battery policy must not prevent Warm Up. */ }
    finally {
      pending = false;
      // A late response cannot keep an exited/hidden activity awake. If it
      // became eligible again while waiting, acquire a fresh owned sentinel.
      if (!disposed && wanted && request !== revision) void acquire();
    }
  }
  function setActive(active) {
    if (disposed || wanted === active) return;
    wanted = active;
    revision++;
    if (wanted) void acquire();
    else { const previous = held; held = null; release(previous); }
  }
  return Object.freeze({ setActive, dispose() {
    setActive(false);
    disposed = true;
    revision++;
  } });
}
