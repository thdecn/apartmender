export const coordinationDeck = {slug:'mozart-k545-1-orange', position:2};
export const exerciseVersion = 'mozart-k545-coordination-v1';
export const ranges = [
  {first: 4, last: 4}, {first: 13, last: 14}, {first: 18, last: 21},
  {first: 23, last: 25}, {first: 26, last: 28},
];

export const writtenBars = ranges.flatMap(({first,last}) =>
  Array.from({length:last-first+1}, (_,index) => first+index));

export function shuffled(values, random) {
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

export const ratingLabels = {
  correct: 'Correct', mistake: 'Mistake', effort: 'Effort', easy: 'Easy', graduate: 'Graduate',
};

// A retrieval mistake returns to repair. Chaining finishes on the
// fifth correct play from the beginning of the group.
export function finishesGroup(snapshot, range, action) {
  const group = snapshot.groups[range.first];
  return action !== 'mistake' && (group.stage === 'retrieve' ||
    (group.start === range.first && group.streak === 4));
}

// Only the progress store draws a prompt. Browsing never changes its target.
export function describeGroup(snapshot, range) {
  const group = snapshot.groups[range.first];
  const ratings = [];
  if (!group.graduated) {
    if (group.stage === 'chain') ratings.push('correct', 'mistake');
    else if (group.pending !== null) {
      ratings.push('mistake', 'effort', 'easy');
      if (group.easyDays.length >= 3 && group.covered.length === range.last - range.first) {
        ratings.push('graduate');
      }
    }
  }
  return {...range, start: group.pending ?? group.start, ratings,
    task: group.stage === 'chain' ? group.streak + '/5 correct' : 'Retrieve from memory'};
}
