import {withRatingTransaction} from './rating-lock.js';
import {recallView} from './recall-view.js';
import {trial} from './recall-schedule.js';
import {recallJournal} from './recall-journal.js';

const ids = trial.map(item => item.id);
export function mountRecall(student, generation, root, {onPromptChange, independentActivity, verifySession}) {
  let pool = [], journal, continuation, retryAction;
  const pendingCredits = new Set();
  let suspended = false, masked = false;
  const view = recallView(root,rate,dismiss);
  view.pause.onclick = () => {
    suspended = true;
    saveBeforeDeparture();
    retryAction = undefined;
    view.suspend('Recall paused in this tab. Turn off the switch to disable future prompts. Unsaved progress may be lost.', true);
    dismiss();
  };
  function dismiss() {
    if (!view.active() && !continuation) return;
    view.hide();
    const resume = continuation;
    continuation = undefined;
    resume?.();
    if (!resume && pool.length) onPromptChange(false);
  }
  function applyAction(action) {
    root.hidden = !pool.length;
    if (!pool.length) {
      continuation = retryAction = undefined;
      return dismiss();
    }
    if (suspended || ((masked || independentActivity()) && action?.enabled === undefined)) return;
    if (!action && retryAction?.rating) {
      void rate(retryAction);
      return;
    }
    try {
      journal ??= recallJournal(student, generation, window.localStorage);
      const state = journal.update(pool,action ?? retryAction);
      retryAction = undefined;
      if (!masked && !independentActivity()) view.render(state);
    } catch {
      if (view.active()) {
        retryAction = action ?? retryAction;
        view.failure('Recall could not be saved. Check browser storage and retry.', () => applyAction());
        return;
      }
      if (action?.enabled !== undefined) {
        suspended = true;
        view.suspend('Preference not saved. Recall paused in this tab. Try again or reload.');
        return;
      }
      view.unavailable();
      dismiss();
    }
  }
  let visibilityEpoch = 0, checkingReturn = false;
  async function withSession(handle, requireForeground = true) {
    const current = journal, epoch = visibilityEpoch;
    const identity = await verifySession();
    const isCurrent = () => current === journal && (!requireForeground || epoch === visibilityEpoch);
    if (identity !== 'blocked' && isCurrent()) return handle(identity === 'verified', isCurrent);
  }
  function rate(action) {
    return withSession(async (verified, isCurrent) => {
      if (!view.active()) return;
      if (!verified) {
        view.failure('Could not verify this login. Retry to save your rating.', () => rate(action));
        return;
      }
      try {
        await withRatingTransaction(() => {
          if (isCurrent() && view.active()) applyAction(action);
        });
      } catch {
        if (isCurrent() && view.active()) {
          view.failure('Could not reserve this rating. Retry or pause recall.', () => rate(action));
        }
      }
    });
  }
  view.toggle.onchange = () => {
    const enabled = view.toggle.checked;
    view.toggle.disabled = true;
    return withSession(verified => {
      if (!pool.length) return;
      view.toggle.disabled = false;
      if (!verified) return view.preferenceRetry(!enabled);
      suspended = false;
      notifyIfOpened(() => applyAction({enabled}));
    }, false);
  };
  function notifyIfOpened(render) {
    const wasOpen = view.active();
    render();
    if (!wasOpen && view.active()) onPromptChange(true);
  }
  function flushCredits() {
    for (const receipt of pendingCredits) {
      journal.credit(receipt);
      pendingCredits.delete(receipt);
    }
  }
  // An assignment may finish while another activity is opening. Saving the
  // completed set does not require the prompt to be visible.
  function checkForPrompt() {
    if ((!pool.length && !pendingCredits.size) || suspended) return;
    return withSession(showPrompt);
  }
  function showPrompt(verified) {
    if (suspended) return;
    let message;
    if (verified) {
      checkingReturn = false;
      try { flushCredits(); }
      catch { message = 'Recall could not be saved. Check browser storage and retry.'; }
    } else if (pendingCredits.size || continuation || view.active()) {
      message = 'Could not verify this login. Retry to save progress.';
    } else return;
    if (!pool.length || masked || independentActivity()) return;
    notifyIfOpened(() => {
      if (message) view.failure(message,checkForPrompt);
      else applyAction();
    });
  }
  function reconcile() {
    // Two windows can trade timing ownership without a visibility change.
    // Hold a due turn synchronously, but verify the login before revealing it.
    if (!masked && !independentActivity() && recall.enabled()) {
      if (view.active()) view.checking();
      else {
        try {
          if (journal.promptDue(pendingCredits.size)) notifyIfOpened(() => view.checking());
        } catch { /* The verified read below will offer recovery. */ }
      }
    }
    return checkForPrompt();
  }
  const home = root.closest('#home');
  new MutationObserver(() => {
    if (!home.hidden && !view.active()) void checkForPrompt();
  }).observe(home, {attributes:true, attributeFilter:['hidden']});
  window.addEventListener('storage', event => {
    if (event.key === null || (journal && event.key.startsWith(journal.key))) void checkForPrompt();
  });
  document.addEventListener('visibilitychange', () => {
    checkingReturn = true;
    visibilityEpoch++;
    if (view.active()) view.checking();
    if (!document.hidden) void checkForPrompt();
  });
  function checkCompletionAndMaybePause(resume, receipt) {
    if (!pool.length || suspended || !recall.enabled()) return false;
    if (receipt) pendingCredits.add(receipt);
    if (masked || independentActivity()) return false;
    let holdClock = true;
    try { holdClock = journal.promptDue(pendingCredits.size); }
    catch { /* Let the verified write present recovery controls. */ }
    if (holdClock) {
      if (resume) continuation = resume;
      view.checking();
    }
    void checkForPrompt();
    return holdClock;
  }
  function saveBeforeDeparture() {
    try { flushCredits(); return true; }
    catch { return false; }
  }
  const recall = {
    saveBeforeDeparture,
    hasPending: () => pendingCredits.size > 0,
    active: () => view.active(),
    enabled: () => {
      try { return Boolean(!suspended && pool.length && journal?.enabled()); }
      catch { return view.toggle.checked; }
    },
    credit(receipt) {
      if (!pool.length || !journal) throw Error('Recall unavailable');
      journal.credit(receipt);
    },
    reconcile, checkForPrompt,
    invalidate(through) {
      // A stale upload can block this page without revoking its newer work.
      // Keep any failed write bound to the original journal for logout retry.
      if (through < generation && !saveBeforeDeparture()) {
        visibilityEpoch++;
        recall.configure(false);
        return;
      }
      pendingCredits.clear();
      journal = undefined;
      recall.configure(false);
    },
    depart() {
      // The deadline may have been observed by either pagehide listener.
      // Keep receipts with their original journal, never show a cue here.
      saveBeforeDeparture();
      recall.configure(false);
    },
    configure(eligible, currentGeneration = generation) {
      if (currentGeneration !== generation) {
        pendingCredits.clear();
        continuation = retryAction = undefined;
        generation = currentGeneration;
        journal = undefined;
      }
      pool = eligible ? ids : [];
      root.hidden = !eligible;
      if (eligible && (checkingReturn || pendingCredits.size)) void checkForPrompt();
      else notifyIfOpened(() => applyAction());
    },
    mask() { masked = true; view.hide(); },
    unmask() { masked = false; reconcile(); },
    complete: resume => checkCompletionAndMaybePause(resume, crypto.randomUUID()),
    afterAcceptance: resume => checkCompletionAndMaybePause(resume),
  };
  return recall;
}
