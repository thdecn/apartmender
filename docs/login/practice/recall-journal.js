import {choose, record, ratings} from './recall-schedule.js';

// A golden-ratio step rotates the shared random offset between turns.
const goldenRatioStep = 0.618033988749895;
const prefix = student => 'apartmender:recall:k545-v1:' + student + ':';

export function clearRecall(student, through) {
  try {
    if (typeof window === "undefined") return true;
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(prefix(student)) && Number(key.slice(prefix(student).length).split(":")[0]) <= through) {
        window.localStorage.removeItem(key);
      }
    }
    return true;
  } catch { return false; }
}

// One key per completion and per rated turn. A replay during setup cannot
// overwrite a rating in another tab, even without browser timing ownership.
export function recallJournal(student, generation, storage) {
  const key = prefix(student) + generation + ':';
  const sets = key + 'set:';
  const read = name => JSON.parse(storage.getItem(key + name));
  const write = (name,value) => storage.setItem(key + name, JSON.stringify(value));
  const total = () => Object.keys(storage).filter(name => name.startsWith(sets)).length;
  const preference = () => read('option') ?? {enabled:false, frozen:0};
  function credit(receipt) {
    storage.setItem(sets + receipt, '1');
  }
  function update(pool, action = {}) {
    let option = preference();
    if (action.enabled !== undefined) {
      option = {enabled:action.enabled, frozen:total(), seed:option.seed ?? Math.random()};
      write('option',option);
    }
    const {enabled,seed,frozen} = option;
    if (enabled && pool.length && action.completed) credit(action.receipt ?? crypto.randomUUID());
    const history = [];
    const completed = enabled ? total() : frozen;
    for (let turn=1;turn<=Math.floor(completed/7);turn++) {
      const result = read('rating:'+turn);
      if (result) {
        if (result.turn !== turn || !ratings.includes(result.rating) || !Number.isSafeInteger(result.interval)) {
          throw Error('Unreadable recall progress');
        }
        history.push(result);
        continue;
      }
      const draw = 'draw:'+turn;
      let id = read(draw);
      if (enabled && pool.length && !pool.includes(id)) {
        // Simultaneous readers draw the same passage from the saved seed.
        const random = () => ((seed + turn * goldenRatioStep) % 1);
        id = choose(pool,history,random);
        write(draw,id);
      }
      const token = turn + '/' + id;
      if (enabled && pool.includes(id) && action.token === token && ratings.includes(action.rating)) {
        const item = record(history,id,action.rating);
        write('rating:'+turn,item);
        history.push(item);
        continue;
      }
      return {enabled,count:completed - turn*7,history,pending:{id,token}};
    }
    return {enabled,count:completed - history.length*7,history};
  }
  return {key,update,credit,enabled:()=>preference().enabled};
}
