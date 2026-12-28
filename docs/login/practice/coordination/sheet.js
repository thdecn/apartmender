import { openRound, limitMs } from './round.js';
import { ratingLabels } from './progress.js';
import { createClick } from './click.js';
import { fitInk } from '../../../card-viewport.js';

const assetRoot = new URL('../../../cards/mozart-k545-1-orange/', import.meta.url);

// Mounted by an authenticated host, never by a public route. The host supplies
// an account abort signal and a scoped action store.
export async function openCoordinationSheet(root, {onHome, signal, clickFactory = createClick, ...options}) {
  const life = new AbortController();
  const notice = document.createElement('p');
  let timer, observer, displayed, clickWanted = false, audioGeneration = 0;
  let round, views, click;
  function silence() { audioGeneration++; clickWanted = false; click?.stop(); }
  function dispose() {
    if (life.signal.aborted) return;
    life.abort(); clearInterval(timer); observer?.disconnect(); silence();
    signal.removeEventListener('abort', dispose);
    root.replaceChildren();
  }
  signal.throwIfAborted();
  signal.addEventListener('abort', dispose, {once: true});
  try {
    [round, views] = await Promise.all([openRound({...options, signal: life.signal}),
      fetch(new URL('views.json', assetRoot), {signal: life.signal}).then(response => {
        if (!response.ok) throw new Error('Score cards unavailable');
        return response.json();
      })]);
  } catch (error) { dispose(); throw error; }
  life.signal.throwIfAborted();
  function interrupt() {
    silence(); round.pause(); render();
  }
  click = clickFactory(interrupt);
  const title = document.createElement('h2'), prompt = document.createElement('p');
  const clock = document.createElement('p'), card = document.createElement('div'), image = new Image();
  title.textContent = 'Coordination & Continuity';
  Object.assign(card.style, {position:'relative', overflow:'hidden', height:'clamp(140px, 30vh, 360px)'});
  Object.assign(image.style, {position:'absolute', maxWidth:'none'});
  function fit() {
    if (!card.hidden && image.complete && image.naturalWidth && views[displayed]) {
      fitInk(card, image, {box:views[displayed].box, width:image.naturalWidth, height:image.naturalHeight});
    }
  }
  image.onload = fit;
  image.onerror = () => { interrupt(); notice.textContent = 'Score unavailable. Return Home and try again.'; };
  card.append(image);
  observer = new ResizeObserver(fit); observer.observe(card);
  const controls = document.createElement('div');
  notice.setAttribute('role','status');
  root.replaceChildren(title, prompt, card, clock, controls, notice);
  const buttons = new Map();
  function button(label, action) {
    const control = document.createElement('button'); control.type = 'button'; control.textContent = label;
    control.onclick = async () => {
      notice.textContent = '';
      try {
        const result = action(); if (life.signal.aborted) return; render(); await result;
      } catch {
        if (!life.signal.aborted) notice.textContent = 'Save unconfirmed. Retry or return Home. Unsaved progress may be lost.';
      }
      if (!life.signal.aborted) render();
    };
    buttons.set(label, control); controls.append(control);
  }
  button('Slower', () => round.adjust(-5)); button('Faster', () => round.adjust(5));
  button('Ready', () => round.ready());
  button('Previous bar', () => round.browse(-1)); button('Next bar', () => round.browse(1));
  for (const [action,label] of Object.entries(ratingLabels)) button(label, () => round.rate(action));
  button('Pause', interrupt); button('Resume', () => round.resume());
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
  button('Retry save', () => round.retry());
  button('Home', () => { const {totalMs} = round.snapshot(); dispose(); onHome({activeMs:totalMs}); });
  function render() {
    const state = round.snapshot(), playing = state.phase === 'playing', final = state.phase === 'final';
    const inGroup = playing || final || state.phase === 'paused';
    const saving = state.saving || state.retry;
    if ((!playing || state.retry) && clickWanted) silence();
    card.hidden = !inGroup;
    const available = new Set(['Home']);
    if (state.phase === 'setup') {
      prompt.textContent = 'Quarter note = ' + state.bpm + ' BPM';
      for (const name of ['Slower','Faster','Ready']) available.add(name);
    } else if (inGroup) {
      const {start, first, last, task, ratings} = state.group;
      prompt.textContent = 'Group ' + (state.index + 1) + '/' + state.count + ' · Play bars ' + start + '–' + last + ' · ' + task;
      if (state.browsing !== displayed) {
        displayed = state.browsing; image.alt = 'Score for bar ' + displayed;
        image.src = new URL(views[displayed].file, assetRoot).href;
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
    } else if (state.phase === 'changed') {
      prompt.textContent = 'Progress changed on another device. Return Home and reopen to continue.';
    } else if (state.phase === 'opening') prompt.textContent = 'Opening group…';
    else prompt.textContent = state.allGraduated ? 'All groups graduated' : 'Round complete';
    clock.textContent = inGroup ? Math.ceil((limitMs-state.elapsed)/1000) + ' s · ' + state.bpm + ' BPM' + (final ? ' · Final rating' : '') : '';
    if (state.retry) available.add('Retry save');
    for (const [label,control] of buttons) {
      control.hidden = !available.has(label);
      const rating = Object.values(ratingLabels).includes(label);
      control.disabled = (saving && !['Home','Pause','Retry save'].includes(label)) || (rating && !state.canRate);
    }
    buttons.get('Metronome').setAttribute('aria-pressed',String(clickWanted));
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt(); }, {signal:life.signal});
  window.addEventListener('pagehide', interrupt, {signal:life.signal});
  timer = setInterval(render, 150);
  render();
  return dispose;
}
