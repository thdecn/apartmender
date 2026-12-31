import {trial, ratings} from './recall-schedule.js';
import {recallJournal} from './recall-journal.js';

const ids = trial.map(item => item.id);
export function mountRecall(student, generation, root, peerChanged) {
  let pool = [], journal, continuation, retryAction;
  let suspended = false;
  const dialog = document.createElement('dialog');
  dialog.className = 'green-recall';
  dialog.oncancel = event => event.preventDefault();
  const cue = document.createElement('h2');
  const controls = document.createElement('div');
  const warning = document.createElement('p');
  warning.setAttribute('role','status');
  const label = document.createElement('label');
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  label.append(toggle, ' Interleave green practice');
  const guidance = document.createElement('p');
  guidance.textContent = 'Play once from memory, in rhythm, at a tempo you choose.';
  root.append(label, guidance, warning);
  const alert = document.createElement('p');
  alert.setAttribute('role','alert');
  const retry = document.createElement('button');
  retry.textContent = 'Retry save';
  retry.className = 'text-btn';
  const pause = document.createElement('button');
  pause.className = 'text-btn';
  pause.textContent = 'Pause recall for this tab';
  pause.onclick = () => {
    suspended = true;
    retryAction = undefined;
    toggle.checked = false;
    warning.textContent = 'Recall paused in this tab. Saved prompts remain pending. Unsaved progress may be lost.';
    dismiss();
  };
  dialog.append(cue, controls, alert, retry, pause);
  document.body.append(dialog);

  function dismiss() {
    if (!dialog.open) return;
    dialog.close();
    cue.textContent = '';
    controls.replaceChildren();
    const resume = continuation;
    continuation = undefined;
    resume?.();
    if (!resume && pool.length) peerChanged(false);
  }
  function refresh(action) {
    root.hidden = !pool.length;
    if (!pool.length) {
      continuation = retryAction = undefined;
      retry.onclick = null;
      return dismiss();
    }
    if (suspended) return;
    if (!action && retryAction?.rating) {
      void rate(retryAction);
      return;
    }
    try {
      journal ??= recallJournal(student, generation, window.localStorage);
      const state = journal.update(pool,action ?? retryAction);
      retryAction = undefined;
      toggle.checked = state.enabled;
      toggle.disabled = false;
      warning.textContent = alert.textContent = '';
      pause.hidden = retry.hidden = true;
      retry.onclick = null;
      controls.hidden = false;
      if (!state.enabled || !state.pending) return dismiss();
      const {id,token} = state.pending;
      cue.textContent = 'Play ' + trial.find(item => item.id === id).cue + ' from memory.';
      controls.replaceChildren(...ratings.map(rating => {
        const button = document.createElement('button');
        button.textContent = rating;
        button.type = 'button';
        button.className = 'text-btn';
        button.onclick = () => rate({rating,token});
        return button;
      }));
      if (!dialog.open) dialog.showModal();
    } catch {
      if (dialog.open || (action?.completed && toggle.checked && !toggle.disabled)) {
        retryAction = action ?? retryAction;
        if (!dialog.open) dialog.showModal();
        alert.textContent = 'Recall could not be saved. Check browser storage and retry.';
        controls.hidden = true;
        pause.hidden = retry.hidden = false;
        retry.onclick = () => refresh();
        return;
      }
      toggle.disabled = true;
      warning.textContent = 'Recall progress unavailable. Check browser storage and reload to retry.';
      dismiss();
    }
  }
  async function rate(action) {
    const current = journal;
    const save = () => {
      if (current === journal && dialog.open) refresh(action);
    };
    // Two simultaneous ratings share a turn. Recheck its token in the lock.
    try {
      if (navigator.locks) return await navigator.locks.request(current.key, save);
    } catch { /* Try an exclusive IndexedDB transaction below. */ }
    try { await withRatingTransaction(save); }
    catch {
      if (current !== journal || !dialog.open) return;
      alert.textContent = 'Could not reserve this rating. Retry or pause recall.';
      pause.hidden = retry.hidden = false;
      retry.onclick = () => rate(action);
    }
  }
  toggle.onchange = () => {
    suspended = false;
    refresh({enabled:toggle.checked});
  };
  function reconcile() {
    if (!pool.length) return;
    const wasOpen = dialog.open;
    refresh();
    if (!wasOpen && dialog.open) peerChanged(true);
  }
  window.addEventListener('storage', event => {
    if (event.key === null || (journal && event.key.startsWith(journal.key))) reconcile();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) reconcile();
  });
  return {
    active: () => dialog.open,
    enabled: () => {
      try { return Boolean(!suspended && pool.length && journal?.enabled()); }
      catch { return toggle.checked; }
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
        journal = undefined;
      }
      pool = eligible ? ids : [];
      refresh();
    },
    complete(resume, receipt) {
      if (!pool.length || suspended) return false;
      // Early Orange receipts are durable before the attempt is removed.
      refresh(receipt ? {} : {completed:true, receipt:crypto.randomUUID()});
      if (dialog.open && resume) continuation = resume;
      return dialog.open;
    },
  };
}

// No private data is written here. Overlapping read/write transactions
// provide mutual exclusion when Web Locks are unavailable.
function withRatingTransaction(save) {
  return new Promise((resolve,reject) => {
    const request = indexedDB.open('apartmender-recall-lock',1);
    request.onerror = request.onblocked = reject;
    request.onupgradeneeded = () => request.result.createObjectStore('lock');
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction('lock','readwrite');
        tx.oncomplete = resolve;
        tx.onabort = reject;
        tx.objectStore('lock').get(0).onsuccess = save;
      } catch (error) { reject(error); }
      finally { db.close(); }
    };
  });
}
