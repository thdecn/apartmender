// Passage identity is independent of the overlapping timed assignments.
export function passage(first, last = first) {
  return {id:first + ':' + last, cue:first === last ? 'bar ' + first : 'bars ' + first + '–' + last};
}
export const trial = [passage(1,5), passage(5,10)];
const previous = (history,id) => history.findLast(item => item.id === id);
export const ratings = ['Mistake', 'Effort', 'Easy'];

export function choose(pool, history, random = Math.random) {
  if (pool.length < 2) return pool[0];
  const last = history.at(-1);
  const eligible = pool.filter(id => last?.rating !== 'Mistake' || last.id !== id);
  const due = id => {
    const prior = previous(history,id);
    return prior ? prior.turn + prior.interval : 1;
  };
  const cutoff = Math.max(history.length + 1, Math.min(...eligible.map(due)));
  const options = eligible.filter(id => due(id) <= cutoff);
  return options[Math.floor(random() * options.length)];
}

export function record(history, id, rating) {
  const prior = previous(history,id);
  let interval = 2;
  if (rating === 'Effort') interval = Math.ceil((prior?.interval ?? 1) / 2);
  if (rating === 'Easy') {
    interval = history.some(item => item.id === id && item.rating === 'Easy') ? prior.interval + 1 : 4;
  }
  return {id, turn:history.length + 1, rating, interval, at:new Date().toISOString()};
}
