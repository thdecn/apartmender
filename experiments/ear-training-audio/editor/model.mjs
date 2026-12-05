// Bounded G-major/treble fixtures for the toolbar, not the production generator.
const semitones = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const signature = (step, fifths = 1) => {
  if (!Number.isInteger(fifths) || Math.abs(fifths) > 2) throw Error('Unsupported key signature');
  return (fifths < 0 ? 'BEADGCF' : 'FCGDAEB').slice(0, Math.abs(fifths)).includes(step) ? Math.sign(fifths) : 0;
};
export function example(kind = 'transcription', seed = 0) {
  if (!['transcription', 'correction'].includes(kind)) throw Error('Unknown exercise');
  const steps = kind === 'correction' ? ['G4', 'A4', 'F4', 'F4', 'G4', 'A4', 'B4', 'G4']
    : seed % 2 ? ['G4', 'A4', 'B4', 'C5', 'D5', 'B4', 'A4', 'G4'] : ['G4', 'B4', 'D5', 'C5', 'B4', 'A4', 'F4', 'G4'];
  const notes = steps.map((name, i) => ({ noteId: `e${i}`, step: name[0], octave: Number(name[1]), accidental: null }));
  const canonical = Object.freeze(resolve(notes).map(n => kind === 'correction' && n.pitch.step === 'F' ? n.midi - 1 : n.midi));
  const answer = notes.map(n => kind === 'transcription' ? { ...n, step: 'G', octave: 4 } : { ...n });
  return { kind, canonical, answer };
}
export function resolve(notes, fifths = 1) {
  const carry = new Map();
  return notes.map(note => {
    if (!Object.hasOwn(semitones, note.step) || !Number.isInteger(note.octave) || note.octave < 2 || note.octave > 5
      || ![null, 'key', -1, 0, 1].includes(note.accidental)) throw Error('Invalid editor pitch');
    const scope = `${note.step}${note.octave}`, inherited = carry.get(scope) ?? signature(note.step, fifths);
    const alter = note.accidental === 'key' ? signature(note.step, fifths) : note.accidental ?? inherited;
    const explicit = typeof note.accidental === 'number' || (note.accidental === 'key' && alter !== inherited);
    if (explicit) carry.set(scope, alter);
    return { noteId: note.noteId, pitch: { step: note.step, octave: note.octave, alter },
      midi: 12 * (note.octave + 1) + semitones[note.step] + alter,
      glyph: explicit ? ['flat', 'natural', 'sharp'][alter + 1] : null };
  });
}
export function edit(exercise, index, action, value) {
  if (!Number.isInteger(index) || !exercise.answer[index] || (exercise.kind === 'transcription' && index === 0)) return false;
  const next = { ...exercise.answer[index] };
  if (action === 'letter' && exercise.kind === 'transcription' && Object.hasOwn(semitones, value)) { next.step = value; next.accidental = 'key'; }
  else if (action === 'octave' && exercise.kind === 'transcription' && [-1, 1].includes(value)) next.octave += value;
  else if (action === 'accidental' && ['key', -1, 0, 1].includes(value)) next.accidental = value;
  else return false;
  const [low, high] = exercise.octaveBounds ?? [3, 5];
  if (next.octave < low || next.octave > high) return false;
  try { resolve([next], exercise.fifths ?? 1); } catch { return false; }
  exercise.answer[index] = next; return true;
}
export const snapshot = exercise => Object.freeze(resolve(exercise.answer, exercise.fifths ?? 1).map(n => n.midi));
export function musicXML(exercise) {
  const fifths = exercise.fifths ?? 1, bass = exercise.clef === 'bass';
  return `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name></part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>2</divisions><key><fifths>${fifths}</fifths><mode>${exercise.mode ?? 'major'}</mode></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>${bass ? 'F' : 'G'}</sign><line>${bass ? 4 : 2}</line></clef></attributes>${resolve(exercise.answer, fifths).map(n => `<note id="${n.noteId}"><pitch><step>${n.pitch.step}</step><alter>${n.pitch.alter}</alter><octave>${n.pitch.octave}</octave></pitch><duration>1</duration><type>eighth</type>${n.glyph ? `<accidental>${n.glyph}</accidental>` : ''}</note>`).join('')}</measure></part></score-partwise>`;
}
