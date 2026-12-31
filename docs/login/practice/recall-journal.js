import {choose, record, ratings} from './recall-schedule.js';

const cadence = 7;
// Mulberry32, indexed by turn so concurrent readers agree without limiting
// which sequences of eligible passages can appear.
function drawOffset(seed, turn) {
  let value = Math.floor(seed * 2**32) + Math.imul(turn,0x6D2B79F5);
  value = Math.imul(value ^ value >>> 15, value | 1);
  value ^= value + Math.imul(value ^ value >>> 7, value | 61);
  return ((value ^ value >>> 14) >>> 0) / 2**32;
}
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
    if (pool.length && action.earned) credit(action.receipt);
    const history = [];
    const completed = enabled ? total() : frozen;
    for (let turn=1;turn<=Math.floor(completed/cadence);turn++) {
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
        const random = () => drawOffset(seed, turn);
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
      return {enabled,count:completed - turn*cadence,history,pending:{id,token}};
    }
    return {enabled,count:completed - history.length*cadence,history};
  }
  return {key,update,credit,enabled:()=>preference().enabled};
}

// No private data is written here. Overlapping read/write transactions
// serialize every rating, even when only one tab can use Web Locks.
export function withRatingTransaction(save) {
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
