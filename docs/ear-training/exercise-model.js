// Pure single-measure model. It neither renders, plays, generates nor persists exercises.
const semitones = Object.freeze({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 });
const accidentals = [null, 'key', -1, 0, 1];
const freezeNotes = notes => Object.freeze(notes.map(note => Object.freeze(note)));
const validId = id => typeof id === 'string' && /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(id);

function requireKey(key) {
  if (!key || !Number.isInteger(key.fifths) || Math.abs(key.fifths) > 2
    || !['major', 'minor'].includes(key.mode)) throw new TypeError('Invalid exercise key');
}

function requirePitch(pitch) {
  if (!pitch || typeof pitch.step !== 'string' || !Object.hasOwn(semitones, pitch.step) || !Number.isInteger(pitch.octave)
    || pitch.octave < 2 || pitch.octave > 5) throw new TypeError('Invalid spelled pitch');
}

function signature(step, key) {
  return (key.fifths < 0 ? 'BEADGCF' : 'FCGDAEB').slice(0, Math.abs(key.fifths)).includes(step)
    ? Math.sign(key.fifths) : 0;
}

const midiPitch = (step, octave, alter) => 12 * (octave + 1) + semitones[step] + alter;

/** Resolve one measure. null inherits carry; 'key' explicitly restores the signature. */
export function resolveNotes(notes, key) {
  requireKey(key);
  if (!Array.isArray(notes) || !notes.length || notes.length > 8) throw new TypeError('Invalid measure');
  const carry = new Map(), ids = new Set();
  return freezeNotes(Array.from(notes, (note, i) => {
    requirePitch(note);
    if (!validId(note.noteId) || ids.has(note.noteId) || !accidentals.includes(note.accidental)) {
      throw new TypeError('Invalid answer note');
    }
    ids.add(note.noteId);
    const scope = `${note.step}${note.octave}`;
    const inherited = carry.get(scope) ?? signature(note.step, key);
    const alter = note.accidental === 'key' ? signature(note.step, key) : note.accidental ?? inherited;
    const explicit = typeof note.accidental === 'number' || (note.accidental === 'key' && alter !== inherited);
    if (explicit) carry.set(scope, alter);
    return { noteId: note.noteId, step: note.step, octave: note.octave, alter,
      midi: midiPitch(note.step, note.octave, alter), beat: i / 2, beats: .5,
      glyph: explicit ? ['flat', 'natural', 'sharp'][alter + 1] : null };
  }));
}

function canonicalNotes(notes, bounds) {
  if (!Array.isArray(notes) || notes.length !== 8) throw new TypeError('Expected eight notes');
  const ids = new Set();
  return freezeNotes(Array.from(notes, (note, i) => {
    requirePitch(note);
    if (!validId(note.noteId) || ids.has(note.noteId) || ![-1, 0, 1].includes(note.alter)
      || note.octave < bounds[0] || note.octave > bounds[1]
      || (note.beat !== undefined && note.beat !== i / 2)
      || (note.beats !== undefined && note.beats !== .5)) throw new TypeError('Invalid canonical note');
    ids.add(note.noteId);
    return { noteId: note.noteId, step: note.step, octave: note.octave, alter: note.alter,
      midi: midiPitch(note.step, note.octave, note.alter), beat: i / 2, beats: .5 };
  }));
}

function introEvents(intro) {
  if (!Array.isArray(intro) || intro.length > 32) throw new TypeError('Invalid intro');
  return freezeNotes(Array.from(intro, event => {
    if (!event || !Number.isInteger(event.midi) || event.midi < 24 || event.midi > 108
      || !Number.isFinite(event.beat) || event.beat < 0
      || !Number.isFinite(event.beats) || event.beats <= 0) throw new TypeError('Invalid intro event');
    return { midi: event.midi, beat: event.beat, beats: event.beats };
  }));
}

/** Copy caller-owned input. Musical phrase/challenge generation belongs to later modules. */
export function createExercise({ kind, key, clef, notes, seed = null, bpm = 96, intro = [] }) {
  if (!['transcription', 'correction'].includes(kind) || !['treble', 'bass'].includes(clef)) {
    throw new TypeError('Invalid exercise type or clef');
  }
  requireKey(key);
  if (!Number.isFinite(bpm) || bpm < 60 || bpm > 160
    || (seed !== null && (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff))) {
    throw new TypeError('Invalid exercise tempo or seed');
  }
  const octaveBounds = Object.freeze(clef === 'bass' ? [2, 4] : [3, 5]);
  const canonical = canonicalNotes(notes, octaveBounds), first = canonical[0];
  const answer = freezeNotes(canonical.map((note, i) => ({ noteId: note.noteId,
    step: kind === 'transcription' ? first.step : note.step,
    octave: kind === 'transcription' ? first.octave : note.octave,
    accidental: kind === 'transcription' && i === 0 && first.alter !== signature(first.step, key)
      ? first.alter : null })));
  return Object.freeze({ kind, key: Object.freeze({ fifths: key.fifths, mode: key.mode }), clef,
    meter: Object.freeze({ beats: 4, beatType: 4 }), bpm, seed, octaveBounds,
    canonical, answer, intro: introEvents(intro),
    editableNoteIds: Object.freeze(canonical.filter((_, i) => kind === 'correction' || i > 0).map(n => n.noteId)) });
}

/** Return the same value for a denied/no-op edit, otherwise a new immutable answer. */
export function editAnswer(exercise, noteId, action, value) {
  if (!exercise.editableNoteIds.includes(noteId)) return exercise;
  const index = exercise.answer.findIndex(note => note.noteId === noteId);
  const next = { ...exercise.answer[index] };
  if (action === 'letter' && exercise.kind === 'transcription' && typeof value === 'string' && Object.hasOwn(semitones, value)) {
    next.step = value; next.accidental = 'key';
  } else if (action === 'octave' && exercise.kind === 'transcription' && [-1, 1].includes(value)) {
    next.octave += value;
  } else if (action === 'accidental' && ['key', -1, 0, 1].includes(value)) {
    next.accidental = value;
  } else return exercise;
  if (next.octave < exercise.octaveBounds[0] || next.octave > exercise.octaveBounds[1]) return exercise;
  if (Object.keys(next).every(key => next[key] === exercise.answer[index][key])) return exercise;
  const answer = freezeNotes(exercise.answer.map((note, i) => i === index ? next : { ...note }));
  return Object.freeze({ ...exercise, answer });
}

/** Check-only consumer boundary: no correct-pitch hints, immutable submitted sounding notes. */
export function submitAnswer(exercise) {
  const notes = resolveNotes(exercise.answer, exercise.key);
  const wrongNoteIds = Object.freeze(notes.filter((note, i) => note.midi !== exercise.canonical[i].midi).map(n => n.noteId));
  return Object.freeze({ notes, events: soundingEvents(notes), wrongNoteIds, correct: wrongNoteIds.length === 0 });
}

function soundingEvents(notes) {
  return freezeNotes(notes.map(({ noteId, midi, beat, beats }) => ({ noteId, midi, beat, beats })));
}

/** Canonical event copies have no dependency on answer revisions or renderer state. */
export const originalEvents = exercise => soundingEvents(exercise.canonical);

/** Eight display notes only; XML never serves as the answer key. No runtime import. */
export function displayMusicXML(exercise) {
  const bass = exercise.clef === 'bass';
  const notes = resolveNotes(exercise.answer, exercise.key).map(note =>
    `<note id="${note.noteId}"><pitch><step>${note.step}</step><alter>${note.alter}</alter>`
    + `<octave>${note.octave}</octave></pitch><duration>1</duration><type>eighth</type>`
    + `${note.glyph ? `<accidental>${note.glyph}</accidental>` : ''}</note>`).join('');
  return '<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1">'
    + '<part-name>Piano</part-name></score-part></part-list><part id="P1"><measure number="1">'
    + `<attributes><divisions>2</divisions><key><fifths>${exercise.key.fifths}</fifths>`
    + `<mode>${exercise.key.mode}</mode></key><time><beats>4</beats><beat-type>4</beat-type></time>`
    + `<clef><sign>${bass ? 'F' : 'G'}</sign><line>${bass ? 4 : 2}</line></clef></attributes>`
    + notes + '</measure></part></score-partwise>';
}
