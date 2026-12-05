import { createGeneratedMeasureRenderer } from '/notation/score-renderer.js';
import { createPiano } from '../src/piano.mjs';
import { createTransport } from '../src/transport.mjs';
import { example, edit, resolve, snapshot, musicXML } from './model.mjs';
import { prepareReview } from '../melody/review.mjs';
const $ = id => document.getElementById(id);
const review = new URLSearchParams(location.search).get('review') === 'melodies' ? prepareReview() : null;
let seed = 0, exercise, selected = 1, identity, submitted = null, renderer;
const observations = [];
const transport = createTransport({ cadenceTonic: 55, createContext: () => new AudioContext(),
  createPiano: context => createPiano(context, { notes: review ? Array.from({ length: 50 }, (_, i) => 35 + i) : [43, ...Array.from({ length: 38 }, (_, i) => 47 + i)],
    onLoadProgress: s => { $('loading').textContent = `Samples checked ${s.loaded}/${s.total}`; } }),
  onState: s => { observations.push(s); $('status').textContent = s.phase === 'error' ? s.message : s.phase; },
});
function controls() {
  const locked = exercise.kind === 'transcription' && selected === 0, note = exercise.answer[selected];
  $('selection').textContent = `Note ${selected + 1}: ${note.step}${note.octave}; ${locked ? 'locked reference' : note.accidental === null ? 'following accidental carry/signature' : note.accidental === 'key' ? 'following key signature' : ['flat', 'natural', 'sharp'][note.accidental + 1]}`;
  $('pitch-controls').hidden = exercise.kind === 'correction';
  $('pitch-controls').disabled = locked; $('accidentals').disabled = locked;
  const [low, high] = exercise.octaveBounds ?? [3, 5];
  $('down').disabled = locked || note.octave === low; $('up').disabled = locked || note.octave === high;
  for (const button of $('positions').children) button.setAttribute('aria-pressed', String(Number(button.dataset.index) === selected));
  for (const button of $('letters').children) button.setAttribute('aria-pressed', String(button.textContent === note.step));
  for (const button of $('accidentals').querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.accidental === String(note.accidental)));
}
function render() {
  controls();
  void renderer.render({ xml: musicXML(exercise), notes: resolve(exercise.answer, exercise.fifths ?? 1), context: identity, selectedNoteId: `e${selected}` });
}
function change(action, value) {
  if (!edit(exercise, selected, action, value)) return;
  $('grade').textContent = '';
  for (const button of $('positions').children) button.classList.remove('wrong');
  render(); // No audio and no mutation of the last submitted snapshot.
}
function fresh() {
  transport.stop(); exercise = review ? review.create() : example($('kind').value, seed);
  identity = `editor-${++seed}`;
  renderer?.destroy();
  renderer = createGeneratedMeasureRenderer($('score'), { onSelect: id => { selected = Number(id.slice(1)); controls(); } });
  submitted = null; selected = exercise.kind === 'transcription' ? 1 : 0;
  $('grade').textContent = ''; $('report-output').textContent = '';
  $('positions').replaceChildren(...exercise.answer.map((_, i) => {
    const button = document.createElement('button'); button.textContent = `${i + 1}${exercise.kind === 'transcription' && i === 0 ? ' 🔒' : ''}`;
    button.dataset.index = i; button.setAttribute('aria-label', `Select note ${i + 1}`);
    button.onclick = () => {
      selected = i;
      if ($('score').querySelector(`.score-viewport [data-note-id="e${i}"]`)) renderer.select(`e${i}`);
      else render();
      controls();
    }; return button;
  }));
  render();
}
for (const letter of 'CDEFGAB') {
  const button = document.createElement('button'); button.textContent = letter;
  button.onclick = () => change('letter', letter); $('letters').append(button);
}
for (const button of $('accidentals').querySelectorAll('button')) button.onclick = () => change('accidental', button.dataset.accidental === 'key' ? 'key' : Number(button.dataset.accidental));
$('down').onclick = () => change('octave', -1); $('up').onclick = () => change('octave', 1);
$('kind').onchange = fresh; $('new').onclick = fresh;
const harmony = () => ({ tonic: exercise.cadenceTonic ?? 55, mode: exercise.mode ?? 'major' });
$('original').onclick = () => { void transport.play(exercise.canonical, Number($('tempo').value), true, harmony()); };
$('check').onclick = () => {
  submitted = snapshot(exercise);
  const wrong = submitted.flatMap((midi, i) => midi === exercise.canonical[i] ? [] : [i]);
  for (const button of $('positions').children) button.classList.toggle('wrong', wrong.includes(Number(button.dataset.index)));
  $('grade').textContent = wrong.length ? `Check again: notes ${wrong.map(i => i + 1).join(', ')}.` : 'All notes correct.';
  void transport.play(submitted, Number($('tempo').value), false, harmony());
};
$('stop').onclick = transport.stop;
$('tempo').oninput = () => { transport.stop(); $('bpm').textContent = $('tempo').value; };
window.addEventListener('pagehide', transport.stop);
document.addEventListener('visibilitychange', () => { if (document.hidden) transport.stop(); });
window.addEventListener('beforeunload', () => transport.dispose());
$('report').onclick = () => { $('report-output').textContent = JSON.stringify({ prototype: review ? 'sludge-ri6.4' : 'sludge-ri6.3', review: review?.report(), versions: { smplr: '1.3.0', verovio: '6.3.0-425dd7b' }, kind: exercise.kind, selectedNote: selected + 1, answerWasChecked: submitted !== null, observations, physicalPhoneUsability: 'Owner must report actual observations separately' }, null, 2); };
fresh();
