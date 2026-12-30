// The foreground lock is a notification, never permission to start counting.
// Stealing it rejects the old request. The separate, non-stealable clock lock
// remains held until that tab has stopped and drained its checkpoint writes.
export function foregroundTiming(locks) {
  const name = 'apartmender-clock';
  let active, turn;
  const owns = () => Boolean(turn?.running);

  async function relinquish(previous) {
    if (turn !== previous) return;
    turn = undefined;
    previous.ready(false);
    try {
      if (previous.running) await active?.(false);
    } finally { previous.release(); }
  }

  function foreground() {
    if (!active || document.visibilityState !== 'visible') return false;
    if (turn) return turn.acquired;
    const next = {};
    turn = next;
    next.done = new Promise(resolve => { next.release = resolve; });
    next.acquired = new Promise(resolve => { next.ready = resolve; });
    function start() {
      if (turn !== next) return;
      next.running = true;
      active(true);
      next.ready(true);
      return next.done;
    }
    if (locks?.request) {
      locks.request(name + ':foreground', {steal:true}, () => {
        if (turn !== next) return;
        locks.request(name, start).catch(() => relinquish(next));
        return next.done;
      }).catch(() => relinquish(next));
    } else {
      // The unsupported-browser recorder is memory-only. Signal other
      // fallback tabs without storing any Practice data.
      next.id = crypto.randomUUID();
      try { localStorage.setItem(name, next.id); } catch { /* isolated storage */ }
      start();
    }
    return next.acquired;
  }

  window.addEventListener('storage', event => {
    if (turn?.id && event.key === name && localStorage.getItem(name) !== turn.id) void relinquish(turn);
  });
  window.addEventListener('focus', foreground);
  document.addEventListener('visibilitychange', foreground);
  window.addEventListener('pagehide', () => { if (turn) void relinquish(turn); });

  return {
    owns,
    async enter(changed, signal) {
      active = changed;
      const abort = () => { if (turn) void relinquish(turn); };
      signal?.addEventListener('abort', abort, {once:true});
      try { return await foreground(); }
      finally { signal?.removeEventListener('abort', abort); }
    },
    leave() {
      active = undefined;
      if (turn) void relinquish(turn);
    },
  };
}
