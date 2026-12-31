import {withRatingTransaction} from './rating-lock.js';
import {recallView} from './recall-view.js';
import {trial} from './recall-schedule.js';
import {recallJournal, clearRecall} from './recall-journal.js';

const ids = trial.map(item => item.id);
export function mountRecall(student, generation, root, peerChanged, independentActivity, verifySession) {
  clearRecall(student, generation - 1);
  let pool = [], journal, continuation, retryAction;
  let suspended = false, masked = false;
  const view = recallView(root,rate,dismiss);
  view.pause.onclick = () => {
    suspended = true;
    retryAction = undefined;
    view.suspend('Recall paused in this tab. Saved prompts remain pending. Unsaved progress may be lost.');
    dismiss();
  };
  function dismiss() {
    if (!view.active()) return;
    view.hide();
    const resume = continuation;
    continuation = undefined;
    resume?.();
    if (!resume && pool.length) peerChanged(false);
  }
  function applyAction(action) {
    root.hidden = !pool.length;
    if (!pool.length) {
      continuation = retryAction = undefined;
      return dismiss();
    }
    if (suspended || masked || independentActivity()) return;
    if (!action && retryAction?.rating) {
      void rate(retryAction);
      return;
    }
    try {
      journal ??= recallJournal(student, generation, window.localStorage);
      const state = journal.update(pool,action ?? retryAction);
      retryAction = undefined;
      view.render(state);
    } catch {
      if (view.active() || (action?.earned)) {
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
  async function rate(action) {
    const current = journal;
    const save = () => {
      if (current === journal && view.active()) applyAction(action);
    };
    try {
      const identity = await verifySession();
      if (!identity || current !== journal || !view.active()) return;
      if (identity === 'retry') {
        view.failure('Could not verify this login. Retry to save your rating.', () => rate(action));
        return;
      }
      await withRatingTransaction(save);
    }
    catch {
      if (current !== journal || !view.active()) return;
      view.failure('Could not reserve this rating. Retry or pause recall.', () => rate(action));
    }
  }
  view.toggle.onchange = () => {
    suspended = false;
    applyAction({enabled:view.toggle.checked});
  };
  function reconcile() {
    if (!pool.length) return;
    const wasOpen = view.active();
    applyAction();
    if (!wasOpen && view.active()) peerChanged(true);
  }
  const home = root.closest('#home');
  new MutationObserver(() => {
    if (!home.hidden && !view.active()) reconcile();
  }).observe(home, {attributes:true, attributeFilter:['hidden']});
  window.addEventListener('storage', event => {
    if (event.key === null || (journal && event.key.startsWith(journal.key))) reconcile();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) reconcile();
  });
  function hold(resume, action) {
    if (!pool.length || suspended) return false;
    // A deadline observed while leaving still counts without opening a dialog.
    if (action?.earned && (masked || independentActivity())) {
      try { journal.credit(action.receipt); }
      catch { retryAction = action; }
      return false;
    }
    applyAction(action);
    if (view.active() && resume) continuation = resume;
    return view.active();
  }
  const recall = {
    active: () => view.active(),
    enabled: () => {
      try { return Boolean(!suspended && pool.length && journal?.enabled()); }
      catch { return view.toggle.checked; }
    },
    credit(receipt) {
      if (!pool.length || !journal) throw Error('Recall unavailable');
      journal.credit(receipt);
    },
    reconcile,
    configure(eligible, currentGeneration = generation) {
      if (currentGeneration !== generation) {
        continuation = retryAction = undefined;
        generation = currentGeneration;
        clearRecall(student, generation - 1);
        journal = undefined;
      }
      pool = eligible ? ids : [];
      applyAction();
    },
    mask() { masked = true; view.hide(); },
    unmask() { masked = false; reconcile(); },
    complete: resume => hold(resume, {earned:recall.enabled(), receipt:crypto.randomUUID()}),
    afterAcceptance: resume => hold(resume),
  };
  return recall;
}
