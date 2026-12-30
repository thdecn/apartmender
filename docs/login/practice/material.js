import { pauseExpired } from './session-recorder.js?coordination=1&passages=1&visits=1';
import { materialStorage } from './material-storage.js';
import { materialEdition } from './material-edition.js';
import { practiceAccessLost } from './practice-start.js?passages=1&coordination=1';
import { studentCalendar, passageState } from './material-schedule.js';
import { createScreenAwake } from '../../warm-up/screen-awake.js';
import { imagePassageEdition } from '../../passage-catalog.js';

const limit = 300000;
function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}
function button(label, action) {
  const node = element('button', label);
  node.onclick = action;
  return node;
}

function chooser(root, passages, select, back, fail, date) {
  const finished = [];
  root.replaceChildren(element('h2','New Material'));
  for (const passage of passages) {
    const {state, label} = passage;
    const {day, rest, complete, visits} = state.read(date);
    const row = element('section');
    const open = button(label, () => select(passage));
    const steps = element('span');
    steps.className = 'steps';
    for (let i=1; i<=9; i++) {
      const step = element('i');
      if (i < day || i === day && (visits || complete)) step.className = 'done';
      else if (i === day) step.className = 'today';
      steps.append(step);
    }
    const detail = rest ? 'Rest · Day ' + (day+1) + ' tomorrow'
      : complete ? 'Complete' : visits + (day <= 3 ? ' of 3 suggested visits' : ' visits');
    open.append(element('small', 'Day ' + day + ' of 9 · ' + detail), steps);
    open.disabled = Boolean(rest || complete);
    row.append(open);
    if (complete) { finished.push(row); continue; }
    const direction = element('select');
    direction.setAttribute('aria-label', label + ' direction');
    direction.add(new Option('Forward','forward'));
    direction.add(new Option('Backward','backward'));
    direction.disabled = Boolean(rest);
    direction.value = state.backward() ? 'backward' : 'forward';
    direction.onchange = () => {
      try { state.setDirection(direction.value); } catch { fail(); }
    };
    row.append(direction);
    root.append(row);
  }
  if (finished.length) root.append(element('h2','To be classified'), ...finished);
  root.append(button('Back', back));
}

export async function materialVisit({piece, lifecycle, browserData, student, generation, controller, onAccessLost}) {
  const sheet = document.querySelector('#material');
  const root = element('div');
  const notice = element('small');
  notice.setAttribute('role','status');
  sheet.replaceChildren(notice, root);
  const storage = materialStorage(student, generation);
  let calendarDay;
  const home = document.querySelector('#home');
  const {signal} = controller;
  const awake = createScreenAwake(navigator);
  const portrait = matchMedia('(orientation: portrait)');
  const eligible = () => !document.hidden && !matchMedia('(orientation: portrait)').matches;
  let leave, selected, runningSince, endedAt, cutoff, timer, closed = false, elapsed = 0;
  let opening, pending = Promise.resolve(), interrupted = false, busy = false;
  const done = new Promise(resolve => { leave = resolve; });
  const unwatch = browserData.watchPracticeIdentity(student, () => onAccessLost('identity_changed'));
  const clock = element('output');
  const start = button('Start', begin);
  const finish = button('Finish visit', () => close(runningSince !== undefined || !pauseExpired(endedAt, Date.now())));
  finish.disabled = true;

  function stop() {
    if (runningSince === undefined) return;
    const measured = elapsed + Math.max(0, performance.now() - runningSince);
    const now = Date.now();
    const late = Math.max(0, measured - limit, now - cutoff);
    elapsed = Math.max(elapsed, measured - late);
    endedAt = now - Math.floor(late);
    runningSince = undefined;
    awake.setActive(false);
  }
  function close(credit = false) {
    if (closed) return;
    closed = true;
    stop();
    sheet.hidden = true;
    leave(credit || elapsed === limit);
  }
  function fail() {
    lifecycle.onUnavailable('New Material unavailable. Check storage and connection, then reopen.');
    close();
  }
  function tick() {
    notice.textContent = lifecycle.timeNotice();
    if (runningSince !== undefined && Date.now() >= cutoff) return close();
    const active = elapsed + (runningSince === undefined ? 0 : performance.now() - runningSince);
    if (runningSince === undefined && endedAt && pauseExpired(endedAt, Date.now())) return close();
    if (active >= limit) return close(true);
    const seconds = Math.ceil((limit - active)/1000);
    clock.value = Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0');
  }
  function interrupt() {
    interrupted = true;
    if (runningSince === undefined) return;
    stop();
    if (elapsed === limit) return close(true);
    start.textContent = 'Resume';
    pending = lifecycle.pause(elapsed,{lastActiveAt:endedAt}).catch(fail);
  }
  function visibility() {
    if (!eligible()) interrupt();
    start.disabled = busy || !eligible();
  }
  async function begin() {
    if (runningSince !== undefined) return interrupt();
    if (busy || closed || !eligible()) return;
    busy = true;
    start.disabled = true;
    interrupted = false;
    try {
      await pending;
      if (closed || interrupted || !eligible()) return;
      const eligibleToday = () => {
        const status = selected.state.read(calendarDay());
        return !status.rest && !status.complete;
      };
      if (!eligibleToday()) return close();
      if (!opening) {
        opening = lifecycle.open(piece, signal);
        if (!await opening) return close();
      } else if (!await lifecycle.resume()) return close();
      if (closed) return;
      if (!eligibleToday()) return close();
      // An extra visit may run into a mandatory rest day. Find its first
      // instant even when a delayed callback spans the day boundary.
      cutoff = Infinity;
      let low = Date.now(), high = low + limit;
      if (selected.state.read(calendarDay(high)).rest) {
        while (high - low > 1) {
          const mid = Math.floor((high + low)/2);
          if (selected.state.read(calendarDay(mid)).rest) high = mid;
          else low = mid;
        }
        cutoff = high;
      }
      runningSince = performance.now();
      if (interrupted || !eligible()) return interrupt();
      start.textContent = 'Pause';
      finish.disabled = false;
      awake.setActive(true);
    } catch { fail(); }
    finally { busy = false; visibility(); }
  }
  async function select(passage) {
    if (selected || closed) return;
    selected = passage;
    try {
      const cards = passage.cards.slice();
      if (passage.state.backward()) cards.reverse();
      root.replaceChildren(element('p','Loading cards…'), button('Home', () => close()));
      const edition = await materialEdition(piece, signal);
      const images = cards.map(({cardId, number}) => {
        const image = edition.get('cards/' + piece.id + '/' + cardId);
        image.alt = 'Bar ' + number;
        return image;
      });
      if (closed) return;
      const strip = element('div');
      strip.className = 'material-cards';
      strip.append(...images);
      const heading = element('h2');
      const previous = button('Previous bar', () => move(-1));
      const next = button('Next bar', () => move(1));
      function move(delta) {
        strip.scrollBy({left:delta * strip.clientWidth});
        show();
      }
      function show() {
        if (!strip.clientWidth) return;
        const index = Math.max(0, Math.min(cards.length-1, Math.round(strip.scrollLeft / strip.clientWidth)));
        previous.disabled = index === 0;
        next.disabled = index === cards.length - 1;
        images.forEach((image,i) => image.setAttribute('aria-hidden',String(index !== i)));
        heading.replaceChildren(passage.label + ' · Bar ' + cards[index].number + ' · ', clock);
      }
      root.replaceChildren(heading, strip, previous, next, start, finish, button('Home', () => close()));
      strip.onscroll = show;
      window.addEventListener('resize', show, {signal});
      show();
      visibility();
      tick();
    } catch { if (!closed) fail(); }
  }
  const abort = () => close();
  signal.addEventListener('abort', abort, {once:true});
  document.addEventListener('visibilitychange', visibility, {signal});
  portrait.addEventListener('change', visibility, {signal});
  home.hidden = true;
  sheet.hidden = false;
  try {
    notice.textContent = lifecycle.timeNotice();
    root.replaceChildren(element('p','Loading schedule…'),button('Back',abort));
    timer = setInterval(tick, 250);
    const result = await Promise.race([browserData.readWeeklySummary(), done]);
    if (closed) return;
    if (practiceAccessLost(result.outcome)) return onAccessLost(result.outcome);
    const zone = result.summary?.week?.studentTimeZone ?? storage.getItem('zone');
    if (!zone) throw Error('Missing Student Timezone');
    calendarDay = studentCalendar(zone);
    storage.setItem('zone', zone);
    const bars = imagePassageEdition(piece).bars;
    const passages = [0,4].map(offset => ({
      label:'Bars ' + bars[offset].number + '–' + bars[offset+3].number,
      cards:bars.slice(offset,offset+4),
      state:passageState(storage, piece.instructionId, bars[offset].number),
    }));
    function render() {
      try { chooser(root, passages, select, abort, fail, calendarDay()); } catch { fail(); }
    }
    let today = calendarDay();
    render();
    window.addEventListener('storage', () => { if (!selected) render(); }, {signal});
    clearInterval(timer);
    timer = setInterval(() => {
      tick();
      if (!selected && today !== calendarDay()) { today = calendarDay(); render(); }
    }, 250);
    const credit = await done;
    if (credit && !signal.aborted) selected.state.complete(calendarDay(endedAt));
  } catch { fail(); }
  finally {
    controller.abort();
    clearInterval(timer);
    awake.dispose();
    sheet.replaceChildren();
    sheet.hidden = true;
    try {
      await pending;
      if (await opening) await lifecycle.finish(elapsed, {closedSheet:true, endedAt});
    } catch { lifecycle.onUnavailable('Could not save practice time. Reopen to recover the last checkpoint.'); }
    unwatch();
    home.hidden = false;
  }
}
