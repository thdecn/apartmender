import {choose, record, ratings} from './recall-schedule.js';

const prefix = student => 'apartmender:recall:k545-v1:' + student + ':';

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
        !Number.isInteger(state.count) || state.count < 0 || (state.count >= 7 && !state.pending) ||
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
      // A late Orange acknowledgement can arrive during an earlier draw.
      // Keep that set for the next turn and deduplicate replayed receipts.
      if (action.completed && (!action.receipt || !state.receipts?.includes(action.receipt))) {
        if (action.receipt) (state.receipts ??= []).push(action.receipt);
        state.count++;
      }
      if (state.pending && state.pending.token === action.token && ratings.includes(action.rating)) {
        state.history.push(record(state.history, state.pending.id, action.rating));
        delete state.pending;
      }
      const replace = state.pending && !pool.includes(state.pending.id);
      if (replace || (!state.pending && state.count >= 7)) {
        if (!replace) state.count -= 7;
        state.pending = {id:choose(pool,state.history), token:crypto.randomUUID()};
      }
    }
    const after = JSON.stringify(state);
    if (before !== after) storage.setItem(key, after);
    return state;
  }
  return {key,update,read};
}
