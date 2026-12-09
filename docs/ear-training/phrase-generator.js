import { createExercise, resolveNotes, editAnswer, submitAnswer } from './exercise-model.js';

export const PHRASE_KEYS = Object.freeze([
  ['bb-major', 'B', 10, -2, 'major'], ['f-major', 'F', 5, -1, 'major'],
  ['c-major', 'C', 0, 0, 'major'], ['g-major', 'G', 7, 1, 'major'], ['d-major', 'D', 2, 2, 'major'],
  ['g-minor', 'G', 7, -2, 'minor'], ['d-minor', 'D', 2, -1, 'minor'],
  ['a-minor', 'A', 9, 0, 'minor'], ['e-minor', 'E', 4, 1, 'minor'], ['b-minor', 'B', 11, 2, 'minor'],
].map(([id, step, pc, fifths, mode]) => Object.freeze({ id, step, pc, fifths, mode })));
const mod = (value, divisor) => ((value % divisor) + divisor) % divisor;

function random(seed) {
  let state = seed;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}

function spelled(degree, tonic, key, index) {
  const position = Math.floor(tonic / 12 - 1) * 7 + 'CDEFGAB'.indexOf(key.step) + degree;
  return { noteId: `e${index}`, step: 'CDEFGAB'[mod(position, 7)], octave: Math.floor(position / 7), accidental: null };
}

function acceptable(pitches) {
  if (Math.max(...pitches) - Math.min(...pitches) > 12 || new Set(pitches).size < 3) return false;
  const intervals = pitches.slice(1).map((pitch, i) => pitch - pitches[i]);
  if (intervals.some(interval => Math.abs(interval) > 7)) return false;
  return intervals.slice(0, -1).every((interval, i) => Math.abs(interval) < 5
    || (Math.sign(intervals[i + 1]) === -Math.sign(interval) && Math.abs(intervals[i + 1]) <= 4));
}

function chromaticChoices(notes, sounding, degrees, key, form) {
  const choices = [];
  for (let i = 1; i < 6; i++) {
    if (notes.slice(i + 1).some(note => note.step === notes[i].step && note.octave === notes[i].octave)) continue;
    for (const delta of [-1, 1]) {
      const alter = sounding[i].alter + delta, degree = mod(degrees[i], 7);
      if (Math.abs(alter) > 1 || (key.mode === 'minor' && degree === 6 && form === 'natural')) continue;
      const interval = sounding[i + 1].midi - sounding[i].midi;
      const approach = Math.abs(interval) === 2 && Math.abs(interval - delta) === 1;
      const modal = key.mode === 'major' ? [2, 5, 6].includes(degree) && delta === -1 : degree === 5 && delta === 1;
      if (approach || modal) choices.push({ index: i, alter });
    }
  }
  return choices;
}

/** Validate real sounding mismatches and repair through the same edits as the learner. */
export function isSolvableCorrection(exercise) {
  if (exercise.kind !== 'correction') return false;
  const initial = submitAnswer(exercise), wrong = new Set(initial.wrongNoteIds);
  if (![1, 2].includes(wrong.size) || initial.notes.some((note, i) =>
    wrong.has(note.noteId) && Math.abs(note.midi - exercise.canonical[i].midi) !== 1)) return false;
  let repaired = exercise;
  for (const note of exercise.canonical.filter(note => wrong.has(note.noteId))) {
    repaired = editAnswer(repaired, note.noteId, 'accidental', note.alter);
    const snapshot = submitAnswer(repaired);
    if (snapshot.notes.some((n, i) => !wrong.has(n.noteId) && n.midi !== initial.notes[i].midi)) return false;
  }
  return submitAnswer(repaired).correct;
}

/** Shared accepted phrase heuristics; the two public generators fix the exercise kind. */
export function generatePhrase(seed, kind, options = {}) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new TypeError('Expected unsigned32 seed');
  if (!['transcription', 'correction'].includes(kind)) throw new TypeError('Invalid exercise kind');
  const rng = random(seed), pick = values => values[Math.floor(rng() * values.length)];
  const key = options.keyId === undefined ? pick(PHRASE_KEYS) : PHRASE_KEYS.find(k => k.id === options.keyId);
  const clef = options.clef ?? pick(['treble', 'bass']);
  if (!key || !['treble', 'bass'].includes(clef)) throw new TypeError('Invalid generation context');
  const form = key.mode === 'minor' ? options.minorForm ?? pick(['natural', 'raised']) : null;
  if (key.mode === 'minor' && !['natural', 'raised'].includes(form)) throw new TypeError('Invalid minor form');
  let tonic = (clef === 'bass' ? 48 : 60) + key.pc;
  if (tonic > (clef === 'bass' ? 52 : 67)) tonic -= 12;
  const bounds = clef === 'bass' ? [2, 4] : [3, 5];

  for (let attempt = 0; attempt < 256; attempt++) {
    const degrees = [pick([0, 2, 4, 7])];
    for (let i = 1; i < 6; i++) {
      const previous = i > 1 ? degrees[i - 1] - degrees[i - 2] : 0;
      const step = Math.abs(previous) >= 3 ? -Math.sign(previous) * pick([1, 2]) : pick([-1, 1, -1, 1, -2, 2, -3, 3]);
      degrees.push(degrees.at(-1) + step);
    }
    const ending = Math.abs(degrees.at(-1)) < Math.abs(degrees.at(-1) - 7) ? 0 : 7;
    degrees.push(ending - 1, ending);
    const notes = degrees.map((degree, i) => spelled(degree, tonic, key, i));
    if (notes.some(note => note.octave < bounds[0] || note.octave > bounds[1])) continue;
    const sounding = resolveNotes(notes, key);
    const changes = form === 'raised' ? [{ index: 6, alter: sounding[6].alter + 1 }] : [];
    const target = kind === 'correction' ? pick([1, 2]) : changes.length + (rng() < .25 ? 1 : 0);
    const choices = chromaticChoices(notes, sounding, degrees, key, form);
    while (changes.length < target && choices.length) {
      const chosen = choices.splice(Math.floor(rng() * choices.length), 1)[0];
      if (!changes.some(change => change.index === chosen.index)) changes.push(chosen);
    }
    if (changes.length !== target || changes.some(change => Math.abs(change.alter) > 1)) continue;
    const canonical = resolveNotes(notes.map((note, i) => ({ ...note,
      accidental: changes.find(change => change.index === i)?.alter ?? null })), key);
    if (!acceptable(canonical.map(note => note.midi))) continue;
    const exercise = createExercise({ kind, key, clef, seed, notes: canonical });
    if (kind === 'correction' && (submitAnswer(exercise).wrongNoteIds.length !== target || !isSolvableCorrection(exercise))) continue;
    return exercise;
  }
  throw new Error('No valid phrase found within the generation bound');
}
