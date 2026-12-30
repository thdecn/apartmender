import { pauseExpired } from './session-recorder.js?coordination=1&passages=1&visits=1';
import { calendarDay, passageState } from './material-schedule.js';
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

function chooser(root, passages, select, back, fail) {
  const date = calendarDay();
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

export async function materialVisit({piece, lifecycle, browserData, student, controller, onAccessLost}) {
  const root = document.querySelector('#material');
  const home = document.querySelector('#home');
  const {signal} = controller;
  const awake = createScreenAwake(navigator);
  const portrait = matchMedia('(orientation: portrait)');
  const eligible = () => !document.hidden && !matchMedia('(orientation: portrait)').matches;
  let leave, selected, runningSince, endedAt, date, timer, closed = false, elapsed = 0;
  let opening, pending = Promise.resolve(), interrupted = false, busy = false;
  const done = new Promise(resolve => { leave = resolve; });
  const unwatch = browserData.watchPracticeIdentity(student, () => onAccessLost('identity_changed'));
  const clock = element('output');
  const start = button('Start', begin);
  const finish = button('Finish visit', () => close(runningSince !== undefined || !pauseExpired(endedAt, Date.now())));
  finish.disabled = true;

  function stop() {
    if (runningSince === undefined) return;
    elapsed = Math.min(limit, elapsed + Math.max(0, performance.now() - runningSince));
    endedAt = Date.now();
    runningSince = undefined;
    awake.setActive(false);
  }
  function close(credit = false) {
    if (closed) return;
    closed = true;
    stop();
    root.hidden = true;
    leave(credit || elapsed === limit);
  }
  function fail() {
    lifecycle.onUnavailable('New Material unavailable. Check storage and connection, then reopen.');
    close();
  }
  function tick() {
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
      if (!opening) {
        date = calendarDay();
        const status = selected.state.read(date);
        if (status.rest || status.complete) return close();
        opening = lifecycle.open(piece, signal);
        if (!await opening) return close();
      } else if (!await lifecycle.resume()) return close();
      if (closed) return;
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
      const images = await Promise.all(cards.map(async ({cardId, number}) => {
        const image = new Image();
        image.src = new URL('../../cards/' + piece.id + '/' + cardId, import.meta.url);
        image.alt = 'Bar ' + number;
        await image.decode();
        return image;
      }));
      if (closed) return;
      let index = 0;
      const previous = button('Previous bar', () => show(index - 1));
      const next = button('Next bar', () => show(index + 1));
      function show(i) {
        index = i;
        previous.disabled = i === 0;
        next.disabled = i === cards.length - 1;
        const heading = element('h2', passage.label + ' · Bar ' + cards[i].number + ' · ');
        heading.append(clock);
        root.replaceChildren(heading, images[i], previous, next, start, finish, button('Home', () => close()));
      }
      show(0);
      visibility();
      tick();
    } catch { fail(); }
  }
  const abort = () => close();
  signal.addEventListener('abort', abort, {once:true});
  document.addEventListener('visibilitychange', visibility, {signal});
  portrait.addEventListener('change', visibility, {signal});
  home.hidden = true;
  root.hidden = false;
  try {
    const bars = imagePassageEdition(piece).bars;
    const passages = [0,4].map(offset => ({
      label:'Bars ' + bars[offset].number + '–' + bars[offset+3].number,
      cards:bars.slice(offset,offset+4),
      state:passageState(localStorage, student, piece.instructionId, bars[offset].number),
    }));
    function render() {
      try { chooser(root, passages, select, abort, fail); } catch { fail(); }
    }
    let today = calendarDay();
    render();
    window.addEventListener('storage', () => { if (!selected) render(); }, {signal});
    timer = setInterval(() => {
      if (selected) tick();
      else if (today !== calendarDay()) { today = calendarDay(); render(); }
    }, 250);
    const credit = await done;
    if (credit && !signal.aborted) selected.state.complete(date);
  } catch { fail(); }
  finally {
    controller.abort();
    clearInterval(timer);
    awake.dispose();
    root.replaceChildren();
    root.hidden = true;
    try {
      await pending;
      if (await opening) await lifecycle.finish(elapsed, {closedSheet:true, endedAt});
    } catch { lifecycle.onUnavailable('Could not save practice time. Reopen to recover the last checkpoint.'); }
    unwatch();
    home.hidden = false;
  }
}
