import { pauseRemaining, resumeCheckpoint, writeCheckpoint } from '../../practice-pause.js';
import { materialStorage } from './material-storage.js';
import { materialEdition } from './material-edition.js';
import { practiceAccessLost } from './practice-start.js?passages=1&coordination=1';
import { studentCalendar, passageState, restBoundary } from './material-schedule.js';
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

function mountCards(root, passage, cards, images, clock, actions, signal) {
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
  root.replaceChildren(heading, strip, previous, next, ...actions);
  strip.onscroll = show;
  window.addEventListener('resize', show, {signal});
  show();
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
  const eligible = () => !document.hidden && !portrait.matches && (!opening || lifecycle.ownsTiming());
  let leave, selected, runningSince, endedAt, cutoff, timer, closed = false, elapsed = 0;
  let checkpoint;
  let opening, pending = Promise.resolve(), interrupted = false, busy = false;
  const done = new Promise(resolve => { leave = resolve; });
  const unwatch = browserData.watchPracticeIdentity(student, () => onAccessLost('identity_changed'));
  const clock = element('output');
  const start = button('Start', begin);
  const finish = button('Finish visit', () => exitVisit(true));
  finish.disabled = true;

  function stop() {
    if (runningSince === undefined) return;
    const measured = elapsed + Math.max(0, performance.now() - runningSince);
    const now = Date.now();
    const late = Math.max(0, measured - limit, now - cutoff);
    elapsed = measured >= limit && now - cutoff <= measured - limit ? limit : Math.max(elapsed, measured - late);
    endedAt = now - Math.floor(late);
    runningSince = undefined;
    awake.setActive(false);
  }
  function exitVisit(credit = false) {
    if (runningSince === undefined && endedAt) {
      if (pauseRemaining(endedAt, Date.now()) <= 0) return close();
      endedAt = Date.now();
    }
    close(credit);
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
    notice.textContent = lifecycle.materialNotice();
    if (runningSince !== undefined && Date.now() >= cutoff) return close();
    const active = elapsed + (runningSince === undefined ? 0 : performance.now() - runningSince);
    if (!busy && runningSince === undefined && endedAt && pauseRemaining(endedAt, Date.now()) <= 0) return close();
    if (active >= limit) return close(true);
    const seconds = Math.ceil((limit - active)/1000);
    clock.value = Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0');
  }
  function interrupt() {
    interrupted = true;
    if (runningSince === undefined) return;
    stop();
    start.textContent = 'Resume';
    checkpoint = {elapsed,lastActiveAt:endedAt,pausedAt:endedAt,reason:'interrupted'};
    pending = writeCheckpoint(lifecycle,checkpoint).catch(fail);
    if (elapsed === limit) close(true);
  }
  function visibility() {
    if (!eligible()) interrupt();
    start.disabled = busy || !eligible();
    finish.disabled = busy || !opening || !eligible();
  }
  function ownershipChanged(owns) {
    if (!owns) interrupt();
    visibility();
    return pending;
  }
  async function resume(eligibleAt) {
    const resumed = await resumeCheckpoint(lifecycle, eligibleAt, checkpoint);
    if (!resumed) return false;
    // A transfer while the unpause write was in flight must leave a paused marker.
    if (interrupted || closed || !eligible()) {
      await writeCheckpoint(lifecycle,checkpoint);
      return false;
    }
    return true;
  }
  async function begin() {
    if (runningSince !== undefined) return interrupt();
    if (busy || closed || !eligible()) return;
    const eligibleAt = Date.now();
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
        opening = lifecycle.open(piece, signal, ownershipChanged);
        if (!await opening) return close();
      } else {
        pending = resume(eligibleAt).catch(fail);
        if (!await pending) {
          if (!interrupted && !closed) close();
          return;
        }
      }
      if (closed) return;
      if (!eligibleToday()) return close();
      cutoff = restBoundary(selected.state, calendarDay, Date.now(), limit);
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
      root.replaceChildren(element('p','Loading cards…'), button('Home', () => exitVisit()));
      const edition = await materialEdition(piece, signal);
      const images = cards.map(({cardId, number}) => {
        const image = edition.get('cards/' + piece.id + '/' + cardId);
        image.alt = 'Bar ' + number;
        return image;
      });
      if (closed) return;
      mountCards(root, passage, cards, images, clock, [start, finish, button('Home', () => exitVisit())], signal);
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
    notice.textContent = lifecycle.materialNotice();
    root.replaceChildren(element('p','Loading schedule…'),button('Back',abort));
    timer = setInterval(tick, 250);
    const result = await Promise.race([browserData.readWeeklySummary(), done]);
    if (closed) return;
    if (practiceAccessLost(result.outcome)) return onAccessLost(result.outcome);
    const zone = result.summary?.week?.studentTimeZone ?? storage.getItem('zone');
    if (!zone) throw Error('Missing Student Timezone');
    calendarDay = studentCalendar(zone);
    if (result.summary) storage.setItem('zone', zone);
    const bars = imagePassageEdition(piece).bars;
    const passages = [0,4].map(offset => ({
      label:'Bars ' + bars[offset].number + '–' + bars[offset+3].number,
      cards:bars.slice(offset,offset+4),
      state:passageState(storage, piece.instructionId, bars[offset].number),
    }));
    function render() {
      if (closed || selected) return;
      try { chooser(root, passages, select, abort, render, calendarDay()); }
      catch {
        root.replaceChildren(element('p','Saved progress unavailable. Check storage and retry.'),
          button('Retry',render), button('Back',abort));
      }
    }
    let today = calendarDay();
    render();
    window.addEventListener('storage', event => {
      if (event.key && !event.key.startsWith('apartmender.material.')) return;
      if (!selected) return render();
      try {
        const status = selected.state.read(calendarDay());
        if (status.rest || status.complete) return close();
        if (runningSince !== undefined) cutoff = restBoundary(selected.state, calendarDay, Date.now(), limit);
      } catch { fail(); }
    }, {signal});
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
      await pending.catch(() => {});
      if (await opening) await lifecycle.finish(elapsed, {closedSheet:true, endedAt});
    } catch { lifecycle.onUnavailable('Could not save practice time. Reopen to recover the last checkpoint.'); }
    unwatch();
    home.hidden = false;
  }
}
