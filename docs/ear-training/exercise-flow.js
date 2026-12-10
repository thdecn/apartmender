import { createExerciseSession } from './exercise-session.js';
import { createExerciseEditor } from './notation-editor.js';

/** A shared flow; the later entry host owns routes and Student visibility. */
export function createExerciseFlow({ root, origin, onHome, createPlayer, nextSeed }) {
  if (!['public', 'student'].includes(origin) || !root?.ownerDocument?.defaultView
    || typeof onHome !== 'function' || typeof createPlayer !== 'function') throw new TypeError('Invalid Ear Training host');
  const document = root.ownerDocument, screen = document.createElement('section');
  screen.className = 'ear-training-flow';
  screen.innerHTML = `<nav aria-label="Ear Training navigation"><button type="button" data-home>Home</button></nav>
    <h1 tabindex="-1">Ear Training</h1><p data-error role="alert"></p>
    <div data-chooser><button type="button" data-kind="transcription">Melodic transcription</button>
      <button type="button" data-kind="correction">Accidental correction</button></div>
    <section data-exercise hidden><div class="ear-flow-buttons">
      <button type="button" data-replay>Replay original</button><button type="button" data-check>Check</button>
      <button type="button" data-stop>Stop</button></div>
      <p data-feedback role="status" aria-live="polite"></p><p data-audio role="status"></p>
      <div data-editor></div><label class="ear-flow-tempo">Tempo
      <input data-tempo type="range" min="60" max="160" value="96"> <output data-bpm>96</output> BPM</label>
      <div class="ear-flow-buttons"><button type="button" data-new>New example</button>
      <button type="button" data-choose>Choose exercise</button></div></section>`;
  root.replaceChildren(screen);
  const find = name => screen.querySelector(`[data-${name}]`), heading = screen.querySelector('h1');
  let disposed = false, editor = null, rendered = null, session;
  const player = createPlayer({ onState(state) {
    if (disposed) return;
    find('audio').textContent = state.phase === 'loading' ? 'Loading piano…'
      : state.phase === 'scheduled' ? 'Playback started.' : state.phase === 'error' ? state.message : 'Stopped.';
    find('audio').setAttribute('role', state.phase === 'error' ? 'alert' : 'status');
  } });

  function feedback() {
    if (disposed) return;
    const state = session.snapshot(), submitted = state.submission;
    const wrong = new Set(submitted?.wrongNoteIds ?? []);
    find('feedback').textContent = !state.exercise ? '' : !submitted ? 'Not checked yet.'
      : submitted.correct ? 'All notes correct.'
        : `Check again: notes ${state.exercise.answer.flatMap((note, i) => wrong.has(note.noteId) ? [i + 1] : []).join(', ')}.`;
    for (const target of find('editor').querySelectorAll('[data-note-id]')) {
      target.toggleAttribute('data-wrong', wrong.has(target.dataset.noteId));
    }
  }

  function render(state) {
    if (disposed) return;
    find('chooser').hidden = !!state.exercise; find('exercise').hidden = !state.exercise;
    find('tempo').value = state.bpm; find('bpm').textContent = state.bpm;
    heading.textContent = !state.exercise ? 'Ear Training' : state.exercise.kind === 'transcription' ? 'Melodic transcription' : 'Accidental correction';
    if (!state.exercise) { editor?.dispose(); editor = rendered = null; feedback(); return; }
    if (!editor) editor = createExerciseEditor(find('editor'), { onEdit: edit => session.edit(edit.noteId, edit.action, edit.value) });
    if (rendered !== state.exercise) {
      rendered = state.exercise;
      void editor.render(state.exercise).then(feedback).catch(showError);
    }
    feedback();
  }
  function showError() { if (!disposed) find('error').textContent = 'Exercise unavailable. Try again.'; }
  function run(action) {
    if (disposed) return;
    find('error').textContent = '';
    try { const result = action(); if (result?.catch) void result.catch(showError); }
    catch { showError(); }
  }
  session = createExerciseSession({ player, nextSeed, onChange: render });
  for (const button of screen.querySelectorAll('[data-kind]')) button.onclick = () => run(() => {
    session.newExercise(button.dataset.kind); heading.focus();
  });
  find('replay').onclick = () => run(() => session.replayOriginal());
  find('check').onclick = () => run(() => session.check());
  find('stop').onclick = () => session.stop();
  find('tempo').oninput = event => run(() => session.setTempo(Number(event.target.value)));
  find('new').onclick = () => run(() => { session.newExercise(session.snapshot().exercise.kind); heading.focus(); });
  find('choose').onclick = () => run(() => { session.chooseExercise(); heading.focus(); });
  find('home').onclick = () => {
    if (disposed) return;
    dispose(); onHome(origin);
  };
  function dispose() {
    if (disposed) return;
    disposed = true; session.dispose(); editor?.dispose(); screen.remove();
  }
  render(session.snapshot()); heading.focus();
  return Object.freeze({ dispose });
}
