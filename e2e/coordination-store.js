import { ranges, shuffled } from '../docs/login/practice/coordination/progress.js';

function freshGroup(start) {
  return {stage:'chain', start, streak:0, mode:'full', pending:null,
    pool:[], covered:[], easyDays:[], graduated:false};
}

function transition(group, action, day, random) {
  const {first, last} = group;
  if (action === 'open') {
    if (group.stage !== 'retrieve' || group.pending !== null) return;
    if (group.mode === 'full') { group.pending = first; return; }
    if (!group.pool.length) {
      group.pool = shuffled(Array.from({length:last-first}, (_, index) => first+index+1), random);
    }
    group.pending = group.pool.shift();
  } else if (action === 'graduate') {
    group.graduated = true;
    group.graduationDay = day;
  } else if (group.stage === 'chain') {
    group.streak = action === 'correct' ? group.streak + 1 : 0;
    if (group.streak === 5) {
      group.streak = 0;
      if (group.start > first) group.start--;
      else group.stage = 'retrieve';
    }
  } else if (action === 'mistake') {
    Object.assign(group, freshGroup(group.pending), {pool:group.pool});
  } else {
    if (group.pending === first) {
      if (action === 'effort') group.easyDays = [];
      else if (!group.easyDays.includes(day)) group.easyDays.push(day);
      group.mode = first === last ? 'full' : 'internal';
    } else {
      if (!group.covered.includes(group.pending)) group.covered.push(group.pending);
      group.mode = 'full';
    }
    group.pending = null;
  }
}

// Simulate the versioned, account-bound action API, including lost responses.
export function memoryStore(random = () => 0.999) {
  const accounts = new Map(), writes = [];
  function account({student, exerciseVersion}) {
    const key = student + '/' + exerciseVersion;
    if (!accounts.has(key)) accounts.set(key, {
      snapshot:{revision:0, bpm:50, groups:Object.fromEntries(ranges.map(({first,last}) => [first,freshGroup(last)]))},
      receipts:new Map(),
    });
    return accounts.get(key);
  }
  return {
    writes,
    async load(scope) { return structuredClone(account(scope).snapshot); },
    seed(scope, snapshot) { account(scope).snapshot = structuredClone(snapshot); },
    async apply(scope, operation) {
      const {snapshot, receipts} = account(scope);
      const {action, group_first:first, operation_id:id} = operation;
      const receipt = receipts.get(id);
      if (receipt) {
        if (receipt.request !== JSON.stringify(operation)) throw Error('Operation changed on retry');
        return {...structuredClone(snapshot), outcome:'replayed', appliedRevision:receipt.revision};
      }
      if (operation.expected_revision !== snapshot.revision) return {...structuredClone(snapshot), outcome:'stale'};
      if (action === 'ready') snapshot.bpm = operation.tempo;
      else {
        const range = ranges.find(item => item.first === first);
        const group = {...snapshot.groups[first], ...range};
        transition(group, action, operation.performed_at.slice(0,10), random);
        const {first:ignoredFirst, last:ignoredLast, ...state} = group;
        snapshot.groups[first] = state;
      }
      snapshot.revision++;
      writes.push(operation);
      receipts.set(id,{request:JSON.stringify(operation),revision:snapshot.revision});
      return {...structuredClone(snapshot), outcome:'applied', appliedRevision:snapshot.revision};
    },
  };
}
