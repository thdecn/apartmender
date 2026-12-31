// Passage identity is independent of the overlapping timed assignments.
export const trial = ['1–5', '5–10'];
const ratings = ['Mistake', 'Effort', 'Easy'];
const prefix = student => 'apartmender:recall:k545-v1:' + student + ':';

export function choose(pool, history, random = Math.random) {
  if (pool.length < 2) return pool[0];
  const last = history.at(-1);
  const eligible = pool.filter(id => last?.rating !== 'Mistake' || last.id !== id);
  const due = id => {
    const prior = history.findLast(item => item.id === id);
    return prior ? prior.turn + prior.interval : 1;
  };
  const cutoff = Math.max(history.length + 1, Math.min(...eligible.map(due)));
  const options = eligible.filter(id => due(id) <= cutoff);
  return options[Math.floor(random() * options.length)];
}

export function record(history, id, rating) {
  const prior = history.findLast(item => item.id === id);
  let interval = 2;
  if (rating === 'Effort') interval = Math.ceil((prior?.interval ?? 1) / 2);
  if (rating === 'Easy') {
    interval = history.some(item => item.id === id && item.rating === 'Easy') ? prior.interval + 1 : 4;
  }
  return {id, turn:history.length + 1, rating, interval, at:new Date().toISOString()};
}

export function clearRecall(student, through) {
  try {
    if (typeof window === "undefined") return true;
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(prefix(student)) && Number(key.slice(prefix(student).length)) <= through) {
        window.localStorage.removeItem(key);
      }
    }
    return true;
  } catch { return false; }
}

// Store the pending draw and counter together before exposing the prompt.
// A second tab returning to a completed turn must never rate a later draw.
export function recallJournal(student, generation, storage) {
  const key = prefix(student) + generation;
  function read() {
    const data = storage.getItem(key);
    if (data === null) return {enabled:false, count:0, history:[]};
    const state = JSON.parse(data);
    if ((state.pending !== undefined && (!state.pending?.token || typeof state.pending.id !== 'string')) ||
        !Array.isArray(state.history) || typeof state.enabled !== 'boolean' ||
        !Number.isInteger(state.count) || state.count < 0 || state.count >= 7 ||
        !state.history.every(item => ratings.includes(item?.rating) && Number.isSafeInteger(item.interval))) {
      throw Error('Unreadable recall progress');
    }
    return state;
  }
  function update(pool, action = {}) {
    const state = read();
    const before = JSON.stringify(state);
    if (action.enabled !== undefined) state.enabled = action.enabled;
    if (state.enabled && pool.length) {
      const replace = state.pending && !pool.includes(state.pending.id);
      if (replace || (action.completed && !state.pending && ++state.count === 7)) {
        state.count = 0;
        state.pending = {id:choose(pool,state.history), token:crypto.randomUUID()};
      }
      if (state.pending && state.pending.token === action.token && ratings.includes(action.rating)) {
        state.history.push(record(state.history, state.pending.id, action.rating));
        delete state.pending;
      }
    }
    const after = JSON.stringify(state);
    if (before !== after) storage.setItem(key, after);
    return state;
  }
  return {key,update,read};
}

export function mountRecall(student, generation, root) {
  let pool = [], journal, continuation;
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
  root.append(label, warning);
  dialog.append(cue, controls);
  document.body.append(dialog);

  function dismiss() {
    dialog.close();
    cue.textContent = '';
    controls.replaceChildren();
    const resume = continuation;
    continuation = undefined;
    resume?.();
  }
  function refresh(action) {
    root.hidden = !pool.length;
    if (!pool.length) return dismiss();
    try {
      journal ??= recallJournal(student, generation, window.localStorage);
      const state = journal.update(pool,action);
      toggle.checked = state.enabled;
      toggle.disabled = false;
      warning.textContent = '';
      if (!state.enabled || !state.pending) return dismiss();
      const {id,token} = state.pending;
      cue.textContent = 'Play ' + (id.includes('–') ? 'bars ' : 'bar ') + id + ' from memory.';
      controls.replaceChildren(...ratings.map(rating => {
        const button = document.createElement('button');
        button.textContent = rating;
        button.type = 'button';
        button.className = 'text-btn';
        button.onclick = () => refresh({rating, token});
        return button;
      }));
      if (!dialog.open) dialog.showModal();
    } catch {
      toggle.disabled = true;
      warning.textContent = 'Recall progress unavailable. Check browser storage and reload to retry.';
      dismiss();
    }
  }
  toggle.onchange = () => refresh({enabled:toggle.checked});
  window.addEventListener('storage', event => {
    if (event.key === journal?.key || event.key === null) {
      if (dialog.open || !root.closest('[hidden]')) refresh();
      else if (journal && pool.length) {
        try { toggle.checked = journal.read().enabled; } catch { toggle.disabled = true; }
      }
    }
  });
  return {
    active: () => dialog.open,
    configure(eligible, current = generation) {
      if (current !== generation) {
        generation = current;
        journal = undefined;
      }
      pool = eligible ? trial : [];
      refresh();
    },
    complete(resume) {
      if (!pool.length) return false;
      refresh({completed:true});
      if (dialog.open) continuation = resume;
      return dialog.open;
    },
  };
}
