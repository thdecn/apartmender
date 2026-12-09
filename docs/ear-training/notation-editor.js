import { createGeneratedMeasureRenderer } from '../notation/score-renderer.js';
import { displayMusicXML, resolveNotes } from './exercise-model.js';

/** Controlled, silent view. The owner applies edits to its latest immutable model. */
export function createExerciseEditor(container, { onEdit } = {}) {
  if (typeof onEdit !== 'function') throw new TypeError('An edit controller is required');
  container.classList.add('ear-training-editor');
  container.innerHTML = `<p data-context></p><div data-score></div>
    <div data-positions class="ear-positions" role="group" aria-label="Select a note"></div>
    <p data-selection aria-live="polite"></p>
    <fieldset data-pitch><legend>Pitch</legend><div data-letters class="ear-letters"></div>
      <div class="ear-octaves"><button type="button" data-action="octave" data-value="-1">Octave down</button>
      <button type="button" data-action="octave" data-value="1">Octave up</button></div></fieldset>
    <fieldset data-accidentals><legend>Accidental</legend><div class="ear-accidentals">
      <button type="button" data-action="accidental" data-value="-1">Flat ♭</button>
      <button type="button" data-action="accidental" data-value="0">Natural ♮</button>
      <button type="button" data-action="accidental" data-value="1">Sharp ♯</button>
      <button type="button" data-action="accidental" data-value="key">Follow key signature</button></div></fieldset>
    <p>Natural cancels the signature. Follow key signature restores it.
    Accidentals carry to later notes of the same letter and octave.</p>`;
  const find = name => container.querySelector(`[data-${name}]`);
  const score = find('score'), positions = find('positions'), letters = find('letters');
  const pitch = find('pitch'), accidentals = find('accidentals');
  let exercise = null, selected = null, renderer = null, source = 0, request = 0, disposed = false;

  function controls() {
    const note = exercise?.answer.find(n => n.noteId === selected);
    if (!note) return;
    const locked = !exercise.editableNoteIds.includes(selected);
    const accidental = note.accidental === null ? 'following accidental carry/signature'
      : note.accidental === 'key' ? 'following key signature' : ['flat', 'natural', 'sharp'][note.accidental + 1];
    find('selection').textContent = `Note ${exercise.answer.indexOf(note) + 1}: ${note.step}${note.octave}; ${locked ? 'locked reference' : accidental}`;
    pitch.hidden = exercise.kind === 'correction';
    pitch.disabled = accidentals.disabled = locked;
    for (const button of positions.children) button.setAttribute('aria-pressed', String(button.dataset.noteId === selected));
    for (const button of letters.children) button.setAttribute('aria-pressed', String(button.textContent === note.step));
    for (const button of accidentals.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.value === String(note.accidental)));
    pitch.querySelector('[data-value="-1"]').disabled = locked || note.octave <= exercise.octaveBounds[0];
    pitch.querySelector('[data-value="1"]').disabled = locked || note.octave >= exercise.octaveBounds[1];
  }

  function selectedByScore(noteId) {
    if (disposed || !exercise?.answer.some(n => n.noteId === noteId)) return;
    selected = noteId;
    controls();
  }

  function select(noteId) {
    if (disposed || !exercise?.answer.some(n => n.noteId === noteId)) return;
    selected = noteId;
    // Numbered targets work even before the first engine/font load finishes.
    if ([...score.querySelectorAll('.score-viewport [data-note-id]')].some(n => n.dataset.noteId === noteId)) renderer.select(noteId);
    else void render(exercise);
    controls();
  }

  function change(action, value) {
    if (disposed || !exercise?.editableNoteIds.includes(selected)) return;
    if (exercise.kind === 'correction' && action !== 'accidental') return;
    onEdit({ noteId: selected, action, value });
  }

  for (const letter of 'CDEFGAB') {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = letter;
    button.onclick = () => change('letter', letter); letters.append(button);
  }
  for (const button of container.querySelectorAll('[data-action]')) {
    button.onclick = () => change(button.dataset.action, button.dataset.value === 'key' ? 'key' : Number(button.dataset.value));
  }

  async function render(value) {
    if (disposed) return { outcome: 'cancelled' };
    const currentRequest = ++request;
    const replaced = exercise?.canonical !== value.canonical;
    exercise = value;
    if (replaced) {
      source++; renderer?.destroy();
      renderer = createGeneratedMeasureRenderer(score, { onSelect: selectedByScore });
      selected = exercise.kind === 'transcription' ? exercise.answer[1].noteId : exercise.answer[0].noteId;
      positions.replaceChildren(...exercise.answer.map((note, i) => {
        const button = document.createElement('button'); button.type = 'button';
        button.textContent = `${i + 1}${exercise.editableNoteIds.includes(note.noteId) ? '' : ' 🔒'}`;
        button.dataset.noteId = note.noteId; button.setAttribute('aria-label', `Select note ${i + 1}`);
        button.onclick = () => select(note.noteId); return button;
      }));
    }
    const fifths = exercise.key.fifths, count = Math.abs(fifths);
    const signature = count ? `${count} ${fifths < 0 ? 'flat' : 'sharp'}${count === 1 ? '' : 's'}` : 'no sharps or flats';
    find('context').textContent = `${exercise.key.mode === 'minor' ? 'Minor' : 'Major'} · ${signature} · ${exercise.clef === 'bass' ? 'Bass' : 'Treble'} clef`;
    controls();
    const notes = resolveNotes(exercise.answer, exercise.key);
    const outcome = await renderer.render({ xml: displayMusicXML(exercise), context: `ear-editor-${source}`,
      notes: notes.map(n => ({ noteId: n.noteId, pitch: { step: n.step, alter: n.alter, octave: n.octave } })),
      selectedNoteId: selected });
    if (disposed || currentRequest !== request) return { outcome: 'superseded' };
    // A user selection made during engraving is newer than its captured input.
    if (outcome.outcome === 'rendered') { selected = outcome.selectedNoteId; controls(); }
    return outcome;
  }

  return Object.freeze({ render, dispose() {
    if (disposed) return;
    disposed = true; request++; renderer?.destroy();
    exercise = null; selected = null;
    container.replaceChildren(); container.classList.remove('ear-training-editor');
  } });
}
