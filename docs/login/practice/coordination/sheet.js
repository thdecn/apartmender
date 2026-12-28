import { openRound, limitMs } from './round.js';
import { readyForGreen } from './progress.js';
import { createClick } from './click.js';
import { fitInk } from '../../../card-viewport.js';

const assetRoot = new URL('../../../cards/mozart-k545-1-orange/', import.meta.url);

// Mounted by an authenticated host, never by a public route. The host supplies
// Student-local practiceDay, an account abort signal, and the scoped store.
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
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    b.onclick = async () => {
      notice.textContent = '';
      try {
        const result = action(); if (life.signal.aborted) return; render(); await result;
      } catch {
        if (!life.signal.aborted) notice.textContent = 'Progress could not be saved. Retry to keep this attempt.';
      }
      if (!life.signal.aborted) render();
    };
    buttons.set(label, b); controls.append(b);
  }
  button('Slower', () => round.adjust(-5)); button('Faster', () => round.adjust(5));
  button('Ready', () => round.ready());
  button('Previous bar', () => round.browse(-1)); button('Next bar', () => round.browse(1));
  for (const label of ['Correct','Mistake','Effort','Easy','Graduate']) button(label, () => round.rate(label));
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
    const s = round.snapshot(), playing = s.phase === 'playing', final = s.phase === 'final';
    const inGroup = playing || final || s.phase === 'paused';
    const saving = s.saving || s.retry;
    if (!playing && clickWanted) silence();
    card.hidden = !inGroup;
    const available = new Set(['Home']);
    if (s.phase === 'setup') {
      prompt.textContent = 'Quarter note = ' + s.bpm + ' BPM';
      for (const name of ['Slower','Faster','Ready']) available.add(name);
    } else if (inGroup) {
      const g = s.group, start = g.pending ?? g.start;
      const task = g.stage === 'chain' ? g.streak + '/5 correct' : 'Retrieve from memory';
      prompt.textContent = 'Group ' + (s.index + 1) + '/' + s.count + ' · Play bars ' + start + '–' + s.bounds[1] + ' · ' + task;
      if (s.browsing !== displayed) {
        displayed = s.browsing; image.alt = 'Score for bar ' + displayed;
        image.src = new URL(views[displayed].file, assetRoot).href;
      }
      if (playing) {
        for (const name of ['Pause','Metronome']) available.add(name);
        if (displayed > s.bounds[0]) available.add('Previous bar');
        if (displayed < s.bounds[1]) available.add('Next bar');
      }
      if (playing || final) {
        for (const name of g.stage === 'chain' ? ['Correct','Mistake'] : ['Mistake','Effort','Easy']) available.add(name);
        if (readyForGreen(g,s.bounds)) available.add('Graduate');
      }
      if (final) available.add('Finish group without rating');
      if (s.phase === 'paused') available.add('Resume');
    } else prompt.textContent = s.count ? 'Round complete' : 'All groups graduated';
    clock.textContent = inGroup ? Math.ceil((limitMs-s.elapsed)/1000) + ' s · ' + s.bpm + ' BPM' + (final ? ' · Final rating' : '') : '';
    if (s.retry) available.add('Retry save');
    for (const [label,b] of buttons) {
      b.hidden = !available.has(label); b.disabled = saving && label !== 'Retry save';
    }
    buttons.get('Metronome').setAttribute('aria-pressed',String(clickWanted));
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt(); }, {signal:life.signal});
  window.addEventListener('pagehide', interrupt, {signal:life.signal});
  timer = setInterval(render, 150);
  render();
  return dispose;
}
