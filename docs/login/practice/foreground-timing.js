import { clockRequest } from './clock-lock.js';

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

  function cancelPending() {
    if (turn && !turn.running) void relinquish(turn);
  }

  // Only an anonymous sequence number crosses window and worker boundaries.
  // When site storage is blocked, Web Locks still serialize the clocks.
  function focusOrder() {
    try {
      const key = 'apartmender-clock-order';
      const order = (Number(localStorage.getItem(key)) || 0) + 1;
      localStorage.setItem(key, String(order));
      return order;
    } catch { return -(Math.random() + 1); }
  }

  function foreground() {
    if (!onOwnershipChanged) return false;
    if (document.visibilityState !== 'visible') {
      cancelPending();
      return false;
    }
    const revision = focusOrder();
    if (turn) {
      // A pause sent before this focus may still be in transit.
      turn.revision = revision;
      turn.claim?.(revision);
      return turn.acquired;
    }
    const next = {revision};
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
      next.claim = clockRequest(locks, {start, pause, done:next.done});
      next.claim(next.revision);
    } else {
      try {
        const url = new URL('./clock-worker.js', import.meta.url);
        let worker;
        try { worker = new SharedWorker(url, {type:'module'}); }
        catch { worker = new Worker(url, {type:'module'}); }
        const port = worker.port ?? worker;
        worker.onerror = pause;
        port.onmessage = ({data}) => {
          if (turn !== next) return;
          if (data === 'ready') {
            next.claim = revision => port.postMessage(revision);
            next.claim(next.revision);
          } else if (data === 'start') start();
          else if (data.pause === next.revision) void pause();
        };
        next.done.then(() => {
          if (worker.port) {
            port.postMessage('released');
            port.close();
          } else worker.terminate();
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
