import { openCoordinationSheet } from './sheet.js';
import { coordinationStore } from './store.js';

// Keep the host busy until the sheet and its single instruction have closed.
export async function coordinationVisit({piece, lifecycle, browserData, student, controller, journal, onAccessLost, checkDeniedSlot}) {
  const {signal} = controller;
  const root = document.querySelector('#coordination');
  const home = document.querySelector('#home');
  let leave, opening, total = 0, lastActive, finishing, denied = false;
  const done = new Promise(resolve => { leave = resolve; });
  const unwatch = browserData.watchPracticeIdentity(student, () => onAccessLost('identity_changed'));
  const store = coordinationStore({browserData, journal, signal, onAccessLost,
    onUnavailable: () => {
      denied = true;
      leave();
    }});
  function start() {
    opening = lifecycle.open(piece);
    return opening;
  }
  let checkpoints = Promise.resolve();
  function checkpoint(activeMs, pausedAt) {
    if (activeMs > total || lastActive === undefined) lastActive = Date.now();
    total = activeMs;
    const at = lastActive;
    checkpoints = checkpoints.then(() => lifecycle.pause(activeMs,{lastActiveAt:at,pausedAt:pausedAt ?? at})).catch(() => {
      lifecycle.onUnavailable('Timing checkpoint failed. Return Home and check your connection.');
      leave();
    });
  }
  async function finalize() {
    await checkpoints;
    if (await opening) await lifecycle.finish(total, {closedSheet:true, endedAt:lastActive ?? Date.now()});
  }
  function finish() {
    finishing ??= finalize().catch(() => {
      lifecycle.onUnavailable('Timing could not be saved. Reopen Practice to recover the last checkpoint.');
      leave();
    });
    return finishing;
  }
  async function resume() {
    await checkpoints;
    if (signal.aborted || !await lifecycle.resume()) { leave(); return false; }
    return true;
  }
  signal.addEventListener('abort', leave, {once:true});
  home.hidden = true;
  root.hidden = false;
  root.textContent = 'Loading practice…';
  try {
    const back = document.createElement('button');
    back.textContent = 'Home';
    back.onclick = leave;
    root.append(back);
    const mounted = openCoordinationSheet(root, {student, store, signal, start, checkpoint, resume,
      onHome:leave, onComplete:finish, timeUnsaved:lifecycle.timeUnsaved});
    await Promise.race([mounted, done]);
    await done;
  } catch {
    if (!signal.aborted) lifecycle.onUnavailable('Progress unavailable. Reconnect and reopen to retry pending saves.');
  } finally {
    controller.abort();
    signal.removeEventListener('abort', leave);
    root.replaceChildren();
    root.hidden = true;
    const finished = finish();
    try {
      if (denied) await checkDeniedSlot(piece);
    } finally {
      unwatch();
      home.hidden = false;
      await finished;
    }
  }
}
