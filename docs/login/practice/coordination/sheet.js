import { interruptionReason } from "../../../practice-pause.js";
import { openRound, limitMs } from './round.js?recovery=1&recall=1';
import { writtenBars, ratingLabels } from './progress.js';
import { createClick } from './click.js';
import { fitInk } from '../../../card-viewport.js';

const assetRoot = new URL('../../../cards/mozart-k545-1-orange/', import.meta.url);

async function loadCards(signal) {
  const response = await fetch(new URL('views.json', assetRoot), {signal});
  if (!response.ok) throw new Error('Score cards unavailable');
  const views = await response.json();
  return new Map(await Promise.all(writtenBars.map(async bar => {
    const {file, box} = views[bar];
    const image = new Image();
    image.alt = 'Score for bar ' + bar;
    Object.assign(image.style, {position:'absolute', maxWidth:'none'});
    image.src = new URL(file, assetRoot).href;
    await image.decode();
    return [bar, {image, box, width:image.naturalWidth, height:image.naturalHeight}];
  })));
}

// Mounted by an authenticated host, never by a public route. The host supplies
// an account abort signal and a scoped action store.
export async function openCoordinationSheet(root, {onHome, signal, start, resume, onComplete, clickFactory = createClick, ...options}) {
  const life = new AbortController();
  const notice = document.createElement('p');
  const storageWarning = document.createElement('p');
  storageWarning.setAttribute('role','alert');

  let timer, observer, displayed, clickWanted = false, audioGeneration = 0;
  let round, cards, click, unavailable = false;
  let holdClick = false;
  function muteForRecall() {
    if (!clickWanted) return;
    holdClick = true;
    click.play(0);
  }
  function silence() { holdClick = false; audioGeneration++; clickWanted = false; click?.stop(); }
  function dispose() {
    if (life.signal.aborted) return;
    life.abort(); clearInterval(timer); observer?.disconnect(); silence();
    signal.removeEventListener('abort', dispose);
    root.replaceChildren();
  }
  signal.throwIfAborted();
  signal.addEventListener('abort', dispose, {once: true});
  try {
    round = await openRound({...options, signal: life.signal,
      recallEnabled:options.recall?.enabled,
      completeSet(resume, completionKind) {
        const complete = {
          accepted: options.recall?.afterAcceptance,
          timeout: options.recall?.complete,
        }[completionKind];
        const held = complete?.(() => {
          if (!life.signal.aborted) {
            resume?.();
            render();
          }
        });
        if (held) muteForRecall();
        return held;
      }, onExpire() {
      dispose();
      onHome();
    }});
  } catch (error) { dispose(); throw error; }
  life.signal.throwIfAborted();
  let interruptions = 0;
  function interrupt(reason) {
    interruptions++;
    if (reason === 'recall') muteForRecall();
    else silence();
    round.pause(reason);
    render();
  }
  signal.addEventListener('recall', () => interrupt('recall'), {signal:life.signal});
  click = clickFactory(() => interrupt("audio"));
  const title = document.createElement('h2'), prompt = document.createElement('p');
  const clock = document.createElement('p'), card = document.createElement('div');
  title.textContent = 'Coordination & Continuity';
  Object.assign(card.style, {position:'relative', overflow:'hidden', height:'clamp(140px, 30vh, 360px)'});
  function fit() {
    const view = cards?.get(displayed);
    if (!card.hidden && view) fitInk(card, view.image, view);
  }
  observer = new ResizeObserver(fit); observer.observe(card);
  const controls = document.createElement('div');
  notice.setAttribute('role','status');
  root.replaceChildren(title, prompt, card, clock, controls, notice, storageWarning);
  const buttons = new Map();
  function button(label, action, {allowPortrait = false, allowSaving = false} = {}) {
    const control = document.createElement('button'); control.type = 'button'; control.textContent = label;
    control.onclick = async () => {
      if (!availableNow(allowPortrait)) { interrupt(); return; }
      notice.textContent = '';
      try {
        const result = action(); if (life.signal.aborted) return; render(); await result;
      } catch {
        if (!life.signal.aborted) notice.textContent = 'Save unconfirmed. Retry or return Home. Unsaved progress may be lost.';
      }
      if (!life.signal.aborted) render();
    };
    buttons.set(label, {control,allowPortrait,allowSaving}); controls.append(control);
  }
  button('Slower', () => round.adjust(-5)); button('Faster', () => round.adjust(5));
  let starting = false;
  async function begin(authorize, activate, interrupted) {
    if (starting || !eligible()) return;
    const before = interruptions;
    starting = true;
    try {
      if (authorize && !await authorize()) {
        notice.textContent = 'Practice could not start. Return Home and check your assignment or other tabs.';
        return;
      }
      if (life.signal.aborted) return;
      if (eligible() && before === interruptions) await activate();
      else await interrupted();
    } finally { starting = false; }
  }
  let owns = true, resuming;
  function timingChanged(value) {
    owns = value;
    if (life.signal.aborted) return;
    if (owns) return render();
    interrupt('ownership');
    // A pending Resume can clear the persisted pause. Wait for begin()
    // to restore it before the visit drains the checkpoint queue.
    return resuming;
  }
  function ready() {
    // A previous Ready may have lost ownership during authorization.
    // Setup has no running timer, so allow a fresh attempt to claim it.
    owns = true;
    return begin(start && (() => start(timingChanged)), round.ready, () => {
      const saved = round.ready();
      round.pause();
      return saved;
    });
  }
  button('Ready', ready);
  button('Previous bar', () => round.browse(-1)); button('Next bar', () => round.browse(1));
  for (const [action,label] of Object.entries(ratingLabels)) button(label, () => round.rate(action));
  button('Pause', () => interrupt('manual'), {allowSaving:true});
  button('Resume', async () => {
    resuming = begin(() => round.authorizeResume(resume), round.resume, round.restorePause);
    try { await resuming; }
    finally { resuming = undefined; }
  });
  button('Metronome', async () => {
    if (clickWanted) { silence(); return; }
    clickWanted = true;
    const generation = ++audioGeneration;
    const started = await click.start(round.snapshot().bpm);
    if (!started && generation === audioGeneration) {
      clickWanted = false; notice.textContent = 'Audio unavailable. Continue silently or retry the metronome.';
    }
  });
  button('Finish group without rating', () => round.skipFinal());
  button('Retry save', () => round.retry(), {allowPortrait:true,allowSaving:true});
  button('Dismiss notice', () => options.store.acknowledge(), {allowPortrait:true});
  button('Home', () => {
    const {totalMs} = round.snapshot();
    if (life.signal.aborted) return; // The live round already expired.
    dispose();
    onHome({activeMs:totalMs});
  }, {allowPortrait:true,allowSaving:true});
  function render() {
    const state = round.snapshot(), playing = state.phase === 'playing', final = state.phase === 'final';
    const inGroup = playing || final || state.phase === 'paused';
    const warning = [options.timeNotice?.(),
      options.store.recallDeferred?.() ? 'Recall save pending. Reopen after checking storage.' : '', options.store.memoryOnly?.()
      ? 'Progress is only in this tab. Keep it open until saving finishes.' : ''].filter(Boolean).join(' ');
    if (storageWarning.textContent !== warning) storageWarning.textContent = warning;
    storageWarning.hidden = !warning;
    const saving = starting || state.saving || state.retry;
    if (clickWanted) {
      if (playing && !saving) holdClick = false;
      if (holdClick) click.play(0);
      else if ((!playing && state.phase !== 'opening') || state.retry) silence();
      else click.play(saving ? 0 : limitMs - state.elapsed);
    }
    card.hidden = !inGroup || inPortrait();
    const available = new Set(['Home']);
    const conflict = options.store.conflictNotice?.();
    if (state.phase === 'setup') {
      prompt.textContent = 'Quarter note = ' + state.bpm + ' BPM';
      // Loading the cards must not move Dismiss under a Student's finger.
      if (cards && !conflict) {
        for (const name of ['Slower','Faster','Ready']) available.add(name);
      } else if (unavailable) prompt.textContent = 'Score unavailable. Return Home and try again.';
      else if (!conflict) prompt.textContent = 'Loading score cards…';
    } else if (inGroup) {
      const {start, first, last, task, ratings} = state.group;
      prompt.textContent = 'Group ' + (state.index + 1) + '/' + state.count + ' · Play bars ' + start + '–' + last + ' · ' + task;
      if (state.browsing !== displayed) {
        displayed = state.browsing;
        card.replaceChildren(cards.get(displayed).image);
        fit();
      }
      if (playing) {
        for (const name of ['Pause','Metronome']) available.add(name);
        if (displayed > first) available.add('Previous bar');
        if (displayed < last) available.add('Next bar');
      }
      if (playing || final) {
        for (const action of ratings) available.add(ratingLabels[action]);
      }
      if (final) available.add('Finish group without rating');
      if (state.phase === 'paused') available.add('Resume');
    } else if (state.phase === 'recall') prompt.textContent = '';
    else if (state.phase === 'reopen') {
      prompt.textContent = 'Pending progress from another tab. Return Home and reopen to sync.';
    } else if (state.phase === 'rejected') {
      prompt.textContent = 'Attempt rejected. Check your clock and reopen from Home.';
    } else if (state.phase === 'changed') {
      prompt.textContent = 'Progress changed on another device. Return Home and reopen to continue.';
    } else if (state.phase === 'opening') prompt.textContent = 'Opening group…';
    else prompt.textContent = state.allGraduated ? 'All groups graduated' : 'Round complete';
    clock.textContent = inGroup ? Math.ceil((limitMs-state.elapsed)/1000) + ' s · ' + state.bpm + ' BPM' + (final ? ' · Final rating' : '') : '';
    if (state.phase === 'complete') onComplete?.();
    if (conflict) {
      notice.textContent = conflict;
      available.add('Dismiss notice');
    }
    if (state.retry) available.add('Retry save');
    if (inPortrait() && (inGroup || (state.phase === 'setup' && !unavailable))) prompt.textContent = 'Rotate to landscape to continue.';
    for (const [label,{control,allowPortrait,allowSaving}] of buttons) {
      control.hidden = !available.has(label);
      const rating = Object.values(ratingLabels).includes(label);
      control.disabled = (!owns && label !== "Home" && label !== "Ready") || !availableNow(allowPortrait) || (saving && !allowSaving) || (rating && !state.canRate);
    }
    buttons.get('Metronome').control.setAttribute('aria-pressed',String(clickWanted));
  }
  const portrait = window.matchMedia('(orientation: portrait)');
  // WebKit can deliver the previous MediaQueryList state until the change
  // event runs. Read the current viewport again before touching the recorder.
  const inPortrait = () => start && window.matchMedia('(orientation: portrait)').matches;
  const availableNow = allowPortrait => !document.hidden && (allowPortrait || !inPortrait());
  const eligible = () => owns && availableNow(false);
  function visibilityChanged() {
    if (eligible()) render();
    else interrupt(interruptionReason());
  }
  portrait.addEventListener('change', visibilityChanged, {signal:life.signal});
  document.addEventListener('visibilitychange', visibilityChanged, {signal:life.signal});
  window.addEventListener('pagehide', () => interrupt(interruptionReason(true)), {signal:life.signal});
  render();
  if (round.snapshot().phase === 'setup') {
    try {
      cards = await loadCards(life.signal);
    } catch {
      if (!life.signal.aborted) {
        unavailable = true;
        render();
      }
      return dispose;
    }
    if (life.signal.aborted) return dispose;
    render();
  }
  timer = setInterval(render, 150);
  return dispose;
}
