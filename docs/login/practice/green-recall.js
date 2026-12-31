import {withRatingTransaction} from './rating-lock.js';
import {recallView} from './recall-view.js';
import {trial} from './recall-schedule.js';
import {recallJournal} from './recall-journal.js';

const ids = trial.map(item => item.id);
export function mountRecall(student, generation, root, {onPromptChange, independentActivity, verifySession}) {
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
      if (identity === 'blocked' || current !== journal || !view.active()) return;
      if (identity === 'retry') {
        view.failure('Could not verify this login. Retry to save your rating.', () => rate(action));
        return;
      }
      if (identity === 'verified') await withRatingTransaction(save);
    }
    catch {
      if (current !== journal || !view.active()) return;
      view.failure('Could not reserve this rating. Retry or pause recall.', () => rate(action));
    }
  }
  view.toggle.onchange = async () => {
    const current = journal;
    const enabled = view.toggle.checked;
    view.toggle.disabled = true;
    const identity = await verifySession();
    if (identity === 'blocked' || current !== journal || !pool.length) return;
    view.toggle.disabled = false;
    if (identity === 'retry') {
      view.preferenceRetry(!enabled);
      return;
    }
    suspended = false;
    applyAction({enabled});
  };
  async function checkForPrompt() {
    if (!pool.length || suspended || masked || independentActivity()) return;
    const current = journal;
    if (await verifySession() === 'verified' && current === journal) reconcile();
  }
  function reconcile() {
    if (!pool.length) return;
    const wasOpen = view.active();
    applyAction();
    if (!wasOpen && view.active()) onPromptChange(true);
  }
  const home = root.closest('#home');
  new MutationObserver(() => {
    if (!home.hidden && !view.active()) void checkForPrompt();
  }).observe(home, {attributes:true, attributeFilter:['hidden']});
  window.addEventListener('storage', event => {
    if (event.key === null || (journal && event.key.startsWith(journal.key))) void checkForPrompt();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void checkForPrompt();
  });
  async function verifyCompletion(current, action) {
    const identity = await verifySession();
    if (identity === 'blocked' || current !== journal || !pool.length) return;
    if (identity === 'retry') {
      view.failure('Could not verify this login. Retry to save progress.', () => verifyCompletion(current, action));
      return;
    }
    const wasOpen = view.active();
    applyAction(action);
    if (!wasOpen && view.active()) onPromptChange(true);
  }
  function hold(resume, action) {
    if (!pool.length || suspended) return false;
    // A deadline observed while leaving still counts without opening a dialog.
    if (action?.earned && (masked || independentActivity())) {
      try { journal.credit(action.receipt); }
      catch { retryAction = action; }
      return false;
    }
    if (!action?.earned && !recall.enabled()) return false;
    // Ordinary sets must not interrupt timing while the local login resolves.
    // Only hold the clock at a potential prompt boundary.
    try {
      if (!journal.promptDue(action?.earned ? 1 : 0)) {
        void verifyCompletion(journal,action);
        return false;
      }
    } catch { /* Let the verified write present recovery controls. */ }
    if (resume) continuation = resume;
    view.checking();
    void verifyCompletion(journal,action);
    return true;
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
    reconcile, checkForPrompt,
    configure(eligible, currentGeneration = generation) {
      if (currentGeneration !== generation) {
        continuation = retryAction = undefined;
        generation = currentGeneration;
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
