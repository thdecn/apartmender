import { clockRequest } from './clock-lock.js';

// Only break ties between rounded timestamps. No account or visit data.
function focusSequence() {
  const key = 'apartmender-clock-order';
  let last = 0;
  try {
    const saved = Number(localStorage.getItem(key));
    if (Number.isSafeInteger(saved) && saved >= 0) last = saved;
    localStorage.setItem(key, String(last + 1));
    return last + 1;
  } catch { return last + 0.5; }
}

export function foregroundTiming(locks, adviseSingleTab) {
  let onOwnershipChanged, turn;
  const owns = () => Boolean(turn?.running);

  function checkpoint(previous) {
    if (previous.running) {
      previous.running = false;
      previous.saving = onOwnershipChanged?.(false);
    }
    return previous.saving;
  }

  async function relinquish(previous) {
    if (turn !== previous) return;
    turn = undefined;
    previous.resolveAcquired(false);
    try { await checkpoint(previous); }
    finally { previous.release(); }
  }

  // Messaging is advisory for online, memory-only tabs that cannot use
  // the profile lock manager. Never bypass a working lock.
  let channel;
  function announce() {
    try { channel?.postMessage({order:turn.revision.order, limited:!!turn.limited}); }
    catch { /* Single-tab guidance remains visible without messaging. */ }
  }
  try {
    channel = new BroadcastChannel('apartmender-practice-foreground');
    channel.onmessage = ({data}) => {
      if (!turn || (!turn.limited && !data?.limited)) return;
      if (data?.order >= turn.revision.order) void relinquish(turn);
      else if (data?.order < turn.revision.order) announce();
    };
  } catch { /* Messaging is unavailable in some privacy modes. */ }

  function foreground() {
    if (!onOwnershipChanged) return false;
    if (document.visibilityState !== 'visible') {
      // A background tab may be suspended after its visibility checkpoint.
      // Relinquish now so another tab need not wake this page.
      if (turn) void relinquish(turn);
      return false;
    }
    // Translate each window's monotonic clock to the shared time origin.
    // Identity stays distinct even when the browser rounds timestamps.
    const revision = {id:crypto.randomUUID(), sequence:focusSequence(), order:performance.timeOrigin + performance.now()};
    if (turn) {
      // A pause sent before this focus may still be in transit.
      turn.revision = revision;
      announce();
      turn.claim?.(revision);
      return turn.acquired;
    }
    const next = {revision};
    turn = next;
    announce();
    next.done = new Promise(resolve => { next.release = resolve; });
    next.acquired = new Promise(resolve => { next.resolveAcquired = resolve; });
    function start() {
      if (turn !== next) return;
      next.running = true;
      onOwnershipChanged(true);
      next.resolveAcquired(true);
    }
    const pause = () => relinquish(next);
    function limited() {
      if (turn !== next || next.limited) return;
      next.limited = true;
      next.claim = undefined;
      adviseSingleTab();
      announce();
      if (!next.running) start();
    }
    function useWorker() {
      try {
        const url = new URL('./clock-worker.js', import.meta.url);
        const worker = new Worker(url, {type:'module'});
        worker.onerror = limited;
        worker.onmessage = ({data}) => {
          if (turn !== next || next.limited) return;
          if (data === 'unavailable') limited();
          else if (data === 'ready') {
            next.claim = revision => worker.postMessage(revision);
            next.claim(next.revision);
          } else if (data === 'start') start();
          else if (data.pause === next.revision.id) void pause();
        };
        next.done.then(() => worker.terminate());
      } catch { limited(); }
    }
    if (locks?.request) {
      // A privacy setting can change after the initial probe. Drain the
      // window claim before trying the same profile lock in a worker.
      let retire;
      const done = new Promise(resolve => { retire = resolve; });
      next.done.then(retire);
      async function unavailable() {
        if (turn !== next || next.retiring) return;
        next.retiring = true;
        next.claim = undefined;
        try { await checkpoint(next); }
        finally { retire(); }
        if (turn === next) useWorker();
      }
      next.claim = clockRequest(locks, {start, pause, done, unavailable});
      next.claim(next.revision);
    } else useWorker();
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
      if (previous) void Promise.allSettled([drained,previous.saving]).then(previous.release);
    },
  };
}
