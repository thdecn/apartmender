import { resumeCheckpoint, timingCheckpoint, writeCheckpoint } from "../../../practice-pause.js";
import { openCoordinationSheet } from './sheet.js?handoff=1&recovery=1&recall=1';
import { coordinationStore } from './store.js?recall=1';

// Keep the host busy until the sheet and its single instruction have closed.
export async function coordinationVisit({piece, lifecycle, browserData, student, controller, openJournal, onAccessLost, checkDeniedSlot}) {
  const {signal} = controller;
  // A cached Practice entry predates the shared identity watcher.
  const unwatch = lifecycle.watchesIdentity ? null :
    browserData.watchPracticeIdentity(student, () => onAccessLost('identity_changed'));
  const root = document.querySelector('#coordination');
  const home = document.querySelector('#home');
  let leave, opening, finishing, denied = false;
  const done = new Promise(resolve => { leave = resolve; });
  function start(changed) {
    opening = lifecycle.open(piece, signal, async owns => {
      await changed(owns);
      await checkpoints;
      await finishing;
    });
    return opening;
  }
  let dismissAuth;
  let checkpoints = Promise.resolve();
  let latestCheckpoint = {elapsed:0};
  function checkpoint(elapsed, detail) {
    const snapshot = timingCheckpoint(elapsed, detail);
    latestCheckpoint = snapshot;
    checkpoints = checkpoints.then(() => writeCheckpoint(lifecycle, snapshot)).catch(() => {
      lifecycle.onUnavailable('Timing checkpoint failed. Return Home and check your connection.');
      leave();
    });
  }
  let homeAt;
  function returnHome(homeRequest) {
    // Expiry calls onHome without a user action.
    if (homeRequest) homeAt = Date.now();
    leave();
  }
  async function finalize() {
    await checkpoints;
    if (await opening) await lifecycle.finish(latestCheckpoint.elapsed, {closedSheet:true, endedAt:homeAt ?? latestCheckpoint.lastActiveAt ?? Date.now()});
  }
  function finish() {
    finishing ??= finalize().catch(() => {
      lifecycle.onUnavailable('Timing could not be saved. Reopen Practice to recover the last checkpoint.');
      leave();
    });
    return finishing;
  }
  async function resume(eligibleAt) {
    // Home must drain Resume (including its retry) before another visit can open.
    const checkpointAtResume = latestCheckpoint;
    const result = checkpoints.then(() => !signal.aborted && resumeCheckpoint(lifecycle, eligibleAt, checkpointAtResume));
    checkpoints = result.catch(() => {}); // The sheet reports failures and allows retry.
    if (!await result || signal.aborted) { leave(); return false; }
    return true;
  }
  signal.addEventListener('abort', leave, {once:true});
  home.hidden = true;
  root.hidden = false;
  root.textContent = 'Loading practice… ' + lifecycle.loadingNotice();
  try {
    const back = document.createElement('button');
    back.textContent = 'Home';
    back.onclick = leave;
    root.append(back);
    const journal = await Promise.race([openJournal(signal), done]);
    if (!journal || signal.aborted) return;
    const store = coordinationStore({browserData, journal, signal, onAccessLost,
      recall:lifecycle.recall, observeGeneration:lifecycle.observeGeneration,
      maskForAuth() {
        root.hidden = true;
        dismissAuth = lifecycle.accessScreen(leave);
        return () => {
          dismissAuth();
          dismissAuth = undefined;
          root.hidden = false;
        };
      },
      onUnavailable: () => {
        denied = true;
        leave();
      }});
    const mounted = openCoordinationSheet(root, {student, store, signal, start, checkpoint, resume,
      recall:lifecycle.recall, onHome:returnHome, onComplete:finish, timeNotice:lifecycle.timeNotice});
    await Promise.race([mounted, done]);
    await done;
  } catch {
    if (!signal.aborted) lifecycle.onUnavailable('Progress unavailable. Reconnect and reopen to retry pending saves.');
  } finally {
    // A checkpoint failure or expiry can end the visit during a 401
    // check. Only a verified replacement or slot recheck can restore Home.
    if (dismissAuth) {
      dismissAuth();
      if (!denied && !signal.aborted) onAccessLost('unauthenticated');
    }
    controller.abort();
    signal.removeEventListener('abort', leave);
    root.replaceChildren();
    root.hidden = true;
    const finished = finish();
    try {
      if (denied) await checkDeniedSlot(piece);
    } finally {
      await finished;
      unwatch?.();
      home.hidden = false;
    }
  }
}
