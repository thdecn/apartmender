import { editAnswer, originalEvents, submitAnswer } from './exercise-model.js';
import { generateTranscription } from './transcription-generator.js';
import { generateCorrection } from './correction-generator.js';

const randomSeed = () => globalThis.crypto.getRandomValues(new Uint32Array(1))[0];

/** Ephemeral authorization boundary: only Replay and Check can request audio. */
export function createExerciseSession({ player, nextSeed = randomSeed, onChange = () => {} }) {
  let exercise = null, submission = null, bpm = 96, disposed = false;
  const snapshot = () => Object.freeze({ exercise, submission, bpm, disposed });
  const publish = () => { const state = snapshot(); onChange(state); return state; };
  return Object.freeze({ snapshot,
    newExercise(kind) {
      if (disposed) return snapshot();
      const generate = kind === 'transcription' ? generateTranscription : kind === 'correction' ? generateCorrection : null;
      if (!generate) throw new TypeError('Unknown exercise kind');
      player.stop();
      exercise = generate(nextSeed()); submission = null;
      return publish();
    },
    chooseExercise() {
      if (disposed) return snapshot();
      player.stop(); exercise = null; submission = null;
      return publish();
    },
    edit(noteId, action, value) {
      if (disposed || !exercise) return snapshot();
      const updated = editAnswer(exercise, noteId, action, value);
      if (updated === exercise) return snapshot();
      exercise = updated; submission = null;
      // Do not audition or alter a submitted snapshot already loading/playing.
      return publish();
    },
    replayOriginal() {
      if (disposed || !exercise) return Promise.resolve(false);
      return player.play(originalEvents(exercise), { bpm, cadence: { key: exercise.key, clef: exercise.clef } });
    },
    check() {
      if (disposed || !exercise) return Promise.resolve(false);
      submission = submitAnswer(exercise);
      publish();
      return player.play(submission.events, { bpm });
    },
    setTempo(value) {
      if (!Number.isFinite(value) || value < 60 || value > 160) throw new TypeError('Tempo must be 60–160 BPM');
      if (disposed || value === bpm) return snapshot();
      player.stop(); bpm = value;
      return publish();
    },
    stop() { if (!disposed) player.stop(); },
    dispose() {
      if (disposed) return;
      disposed = true; exercise = submission = null;
      player.dispose();
    }
  });
}
