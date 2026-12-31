// Use calendar dates in the Student Timezone, including daylight saving days.
export function studentCalendar(timeZone) {
  const format = new Intl.DateTimeFormat('en-CA', {timeZone, year:'numeric', month:'2-digit', day:'2-digit'});
  return (instant = Date.now()) => {
    const parts = Object.fromEntries(format.formatToParts(instant).map(p => [p.type,p.value]));
    return Date.UTC(parts.year, parts.month - 1, parts.day) / 86400000;
  };
}

const practiceDays = [1,2,3,5,7,9];

export function schedule(last, today) {
  if (last == null) return {day:1, visits:0};
  if (!practiceDays.includes(last.day) || !Number.isInteger(last.date) ||
      !Number.isSafeInteger(last.visits) || last.visits < 1) throw Error('Invalid schedule');
  if (last.day === 9) return {day:9, complete:true};
  if (today <= last.date) return {day:last.day, visits:last.visits};
  const next = practiceDays[practiceDays.indexOf(last.day) + 1];
  // Missed practice stays due. Only a scheduled rest day advances on its own.
  if (next > last.day + 1 && today === last.date + 1) return {day:next-1, rest:true};
  return {day:next, visits:0};
}

export function passageState(storage, instruction, first) {
  const key = instruction + '.' + first;
  function read(today) {
    // Retain an earlier compact checkpoint, then replay newer dated visits.
    let last = JSON.parse(storage.getItem(key));
    let latest = last;
    for (const date of storage.dates(key)) {
      const current = schedule(last, date);
      if (current.complete || current.rest || last?.date > date) continue;
      last = {day:current.day, date, visits:current.visits + 1};
      // Moving west may put the last completed visit on tomorrow's date.
      // Graduation is permanent even when the local calendar moves back.
      if (date <= today || last.day === 9) latest = last;
    }
    return schedule(latest, today);
  }
  return {
    read,
    backward: () => storage.getItem(key + '.direction') === 'backward',
    setDirection: value => storage.setItem(key + '.direction', value),
    complete(date) {
      storage.setItem(key + '.visit.' + crypto.randomUUID(), String(date));
    },
  };
}

// Stop an extra visit at the first instant of a mandatory rest day,
// including when a delayed callback spans the day boundary.
export function restBoundary(state, calendarDay, low, limit) {
  let high = low + limit;
  if (!state.read(calendarDay(high)).rest) return Infinity;
  while (high - low > 1) {
    const mid = Math.floor((high + low)/2);
    if (state.read(calendarDay(mid)).rest) high = mid;
    else low = mid;
  }
  return high;
}
