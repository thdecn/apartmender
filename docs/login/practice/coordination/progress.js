export const groups = [[4, 4], [13, 14], [18, 21], [23, 25], [26, 28]];
export const exerciseVersion = 'mozart-k545-coordination-v1';

export function shuffled(values, random) {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function initialGroup([, end]) {
  return {stage: 'chain', start: end, streak: 0, mode: 'full', pending: null,
    pool: [], covered: [], easyDays: [], graduated: false};
}

export function readyForGreen(group, [first, end]) {
  return group.stage === 'retrieve' && group.easyDays.length >= 3 && group.covered.length === end - first;
}

export function preparePrompt(group, [first, end], random) {
  if (group.stage !== 'retrieve' || group.pending !== null) return;
  if (first === end || group.mode === 'full') {
    group.pending = first;
    return;
  }
  if (!group.pool.length) {
    group.pool = shuffled(Array.from({length: end - first}, (_, i) => first + i + 1), random);
  }
  group.pending = group.pool.pop();
}

// Mutate a candidate snapshot. The caller publishes it only after the store
// acknowledges the write. Return true when this visit to the group is over.
export function rate(group, bounds, rating, day) {
  const [first, end] = bounds;
  if (group.graduated) throw new Error('Already graduated');
  if (rating === 'Graduate' && readyForGreen(group, bounds)) {
    group.graduated = true;
    group.graduationDay = day;
    return true;
  }
  if (group.stage === 'chain') {
    if (rating === 'Mistake') { group.streak = 0; return false; }
    if (rating !== 'Correct') throw new Error('Choose a chaining rating');
    group.streak++;
    if (group.streak < 5) return false;
    group.streak = 0;
    if (group.start > first) { group.start--; return false; }
    group.stage = 'retrieve';
    return true;
  }
  if (group.pending === null) throw new Error('Missing retrieval prompt');
  const start = group.pending;
  if (rating === 'Mistake') {
    Object.assign(group, initialGroup(bounds), {start});
    return false;
  }
  if (!['Easy', 'Effort'].includes(rating)) throw new Error('Choose a retrieval rating');
  if (start === first) {
    if (rating === 'Effort') group.easyDays = [];
    else if (!group.easyDays.includes(day)) group.easyDays.push(day);
    group.mode = first === end ? 'full' : 'internal';
  } else {
    if (!group.covered.includes(start)) group.covered.push(start);
    group.mode = 'full';
  }
  group.pending = null;
  return true;
}
