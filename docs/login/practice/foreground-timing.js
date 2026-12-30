import { claimClock } from './clock-lock.js';

export function foregroundTiming(locks) {
  let onOwnershipChanged, turn;
  const owns = () => Boolean(turn?.running);

  async function relinquish(previous) {
    if (turn !== previous) return;
    turn = undefined;
    previous.ready(false);
    try {
      if (previous.running) await onOwnershipChanged?.(false);
    } finally { previous.release(); }
  }

  function foreground() {
    if (!onOwnershipChanged || document.visibilityState !== 'visible') return false;
    if (turn) return turn.acquired;
    const next = {};
    turn = next;
    next.done = new Promise(resolve => { next.release = resolve; });
    next.acquired = new Promise(resolve => { next.ready = resolve; });
    function start() {
      if (turn !== next) return;
      next.running = true;
      onOwnershipChanged(true);
      next.ready(true);
    }
    const pause = () => relinquish(next);
    if (locks?.request) {
      claimClock(locks, start, pause, next.done);
    } else {
      try {
        const worker = new SharedWorker(new URL('./clock-worker.js', import.meta.url), {type:'module'});
        worker.onerror = pause;
        worker.port.onmessage = event => event.data === 'start' ? start() : pause();
        next.done.then(() => {
          worker.port.postMessage('released');
          worker.port.close();
        });
      } catch { void pause(); }
    }
    return next.acquired;
  }

  window.addEventListener('focus', foreground);
  document.addEventListener('visibilitychange', foreground);
  window.addEventListener('pagehide', () => { if (turn) void relinquish(turn); });

  return {
    owns,
    async enter(changed, signal) {
      onOwnershipChanged = changed;
      const abort = () => { if (turn) void relinquish(turn); };
      signal?.addEventListener('abort', abort, {once:true});
      try { return await foreground(); }
      finally { signal?.removeEventListener('abort', abort); }
    },
    leave(drained) {
      onOwnershipChanged = undefined;
      const previous = turn;
      turn = undefined;
      if (previous) void drained.then(previous.release);
    },
  };
}
