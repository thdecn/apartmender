// Local calendar dates, including days with a daylight saving transition.
export function calendarDay(now = new Date()) {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000;
}

const practiceDays = [1,2,3,5,7,9];

export function schedule(last, today) {
  if (!last) return {day:1, visits:0};
  if (!practiceDays.includes(last.day) || !Number.isInteger(last.date) ||
      !Number.isSafeInteger(last.visits) || last.visits < 1) throw Error('Invalid schedule');
  if (last.day === 9) return {day:9, complete:true};
  if (today <= last.date) return {day:last.day, visits:last.visits};
  const next = practiceDays[practiceDays.indexOf(last.day) + 1];
  // Missed practice stays due. Only a scheduled rest day advances on its own.
  if (next > last.day + 1 && today === last.date + 1) return {day:next-1, rest:true};
  return {day:next, visits:0};
}

export function passageState(storage, student, instruction, first) {
  const key = 'apartmender.material.v1.' + student + '.' + instruction + '.' + first;
  const read = today => schedule(JSON.parse(storage.getItem(key)), today);
  return {
    read,
    backward: () => storage.getItem(key + '.direction') === 'backward',
    setDirection: value => storage.setItem(key + '.direction', value),
    complete(date) {
      const current = read(date);
      if (current.complete || current.rest) return;
      storage.setItem(key, JSON.stringify({day:current.day, date, visits:current.visits + 1}));
    }
  };
}
