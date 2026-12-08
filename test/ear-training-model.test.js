import test from 'node:test';
import assert from 'node:assert/strict';
import { createExercise, editAnswer, resolveNotes, submitAnswer, originalEvents, displayMusicXML } from '../docs/ear-training/exercise-model.js';

const key = (fifths = 1, mode = 'major') => ({ fifths, mode });
function fixture(kind = 'correction', options = {}) {
  const steps = ['G', 'A', 'F', 'F', 'G', 'A', 'B', 'G'];
  return { kind, key: key(), clef: 'treble', seed: 42, notes: steps.map((step, i) =>
    ({ noteId: `n${i}`, step, octave: 4, alter: 0 })), ...options };
}
const answer = (steps, octave = 4) => steps.map((step, i) => ({ noteId: `n${i}`, step, octave, accidental: null }));

test('opening references inherit their signature unless genuinely chromatic, without changing any sounding answer', () => {
  for (const [fifths, step, alter, glyph] of [[1, 'G', 0, null], [2, 'F', 1, null],
    [-2, 'B', -1, null], [0, 'C', 1, 'sharp'], [-2, 'B', 0, 'natural']]) {
    const spec = fixture('transcription', { key: key(fifths) });
    spec.notes[0] = { noteId: 'n0', step, alter, octave: 4 };
    const exercise = createExercise(spec), resolved = resolveNotes(exercise.answer, exercise.key);
    assert.equal(resolved[0].glyph, glyph);
    assert.equal((displayMusicXML(exercise).match(/<accidental>/g) || []).length, glyph ? 1 : 0);
    assert.ok(resolved.every(n => n.midi === exercise.canonical[0].midi));
    assert.equal(exercise.editableNoteIds.includes('n0'), false);
    assert.equal(editAnswer(exercise, 'n0', 'accidental', 0), exercise);
    assert.equal(submitAnswer(exercise).wrongNoteIds.includes('n0'), false);
  }
});

test('key signatures and explicit natural/reset resolve their sounding pitches, with carry per letter and octave', () => {
  for (const fifths of [-2, -1, 0, 1, 2]) {
    const notes = resolveNotes(answer(['B', 'E', 'F', 'C']), key(fifths));
    assert.deepEqual(notes.map(n => n.midi), {
      '-2': [70, 63, 65, 60], '-1': [70, 64, 65, 60], 0: [71, 64, 65, 60],
      1: [71, 64, 66, 60], 2: [71, 64, 66, 61],
    }[fifths]);
  }
  const notes = answer(['F', 'F', 'F', 'G', 'F']);
  notes[0].accidental = 0; notes[2].octave = 5; notes[4].accidental = 'key';
  const resolved = resolveNotes(notes, key());
  assert.deepEqual(resolved.map(n => n.midi), [65, 65, 78, 67, 66]);
  assert.deepEqual(resolved.map(n => n.glyph), ['natural', null, null, null, 'sharp']);
  assert.equal(resolveNotes(answer(['F']), key())[0].midi, 66, 'carry resets at a new measure');
});

test('transcription initializes seven sounding copies, locks reference and preserves stable IDs and original snapshots', () => {
  const spec = fixture('transcription'), x = createExercise(spec);
  const original = originalEvents(x), before = submitAnswer(x), ids = x.answer.map(n => n.noteId);
  assert.deepEqual(before.events.map(n => n.midi), Array(8).fill(67));
  assert.deepEqual(x.editableNoteIds, ids.slice(1));
  for (const [action, value] of [['letter', 'C'], ['octave', -1], ['accidental', 0]]) {
    assert.equal(editAnswer(x, 'n0', action, value), x);
  }
  let edited = editAnswer(x, 'n1', 'letter', 'F');
  edited = editAnswer(edited, 'n1', 'accidental', 0);
  edited = editAnswer(edited, 'n2', 'letter', 'F');
  assert.equal(submitAnswer(edited).notes[2].midi, 66, 'letter change follows key, defeating earlier carry');
  assert.deepEqual(edited.answer.map(n => n.noteId), ids);
  assert.deepEqual(originalEvents(edited), original);
  assert.deepEqual(before.events.map(n => n.midi), Array(8).fill(67));
  assert.deepEqual(submitAnswer(x), before, 'earlier answer revision unchanged');
  assert.throws(() => { x.canonical[0].midi = 99; }, TypeError);
  assert.throws(() => { before.notes[0].midi = 99; }, TypeError);
  assert.throws(() => { edited.answer[1].step = 'C'; }, TypeError);
});

test('correction permits only accidentals and one edit can repair two carried mismatches', () => {
  const x = createExercise(fixture());
  assert.deepEqual(submitAnswer(x).wrongNoteIds, ['n2', 'n3']);
  assert.doesNotMatch(displayMusicXML(x), /<accidental>/);
  assert.equal(editAnswer(x, 'n2', 'letter', 'C'), x);
  assert.equal(editAnswer(x, 'n2', 'octave', 1), x);
  const fixed = editAnswer(x, 'n2', 'accidental', 0), checked = submitAnswer(fixed);
  assert.equal(checked.correct, true); assert.deepEqual(checked.wrongNoteIds, []);
  const reset = editAnswer(fixed, 'n3', 'accidental', 'key');
  assert.deepEqual(submitAnswer(reset).wrongNoteIds, ['n3']);
  assert.equal(submitAnswer(reset).notes[3].glyph, 'sharp');
  assert.equal(checked.correct, true); assert.equal(checked.events[3].midi, 65);
});

test('grading accepts enharmonic sounding equality and rejects the right letter in the wrong octave', () => {
  const spec = fixture('transcription', { key: key(0) });
  spec.notes[1] = { noteId: 'n1', step: 'C', octave: 4, alter: 1 };
  const x = createExercise(spec);
  let y = editAnswer(x, 'n1', 'letter', 'D'); y = editAnswer(y, 'n1', 'accidental', -1);
  assert.equal(submitAnswer(y).wrongNoteIds.includes('n1'), false);
  const high = editAnswer(y, 'n1', 'octave', 1);
  assert.equal(submitAnswer(high).wrongNoteIds.includes('n1'), true);
  assert.equal(submitAnswer(high).events[1].midi, 73);
  assert.equal(submitAnswer(y).events[1].midi, 61);
});

test('minor signatures do not implicitly raise leading tones; explicit raised tones and resets carry normally', () => {
  const spec = fixture('correction', { key: key(-2, 'minor') });
  spec.notes[2].alter = 1; spec.notes[3].alter = 1;
  // Keep canonical B-flat consistent with the signature; F-sharp is the intended raised leading tone.
  spec.notes[6].alter = -1;
  const x = createExercise(spec);
  assert.deepEqual(submitAnswer(x).wrongNoteIds, ['n2', 'n3']);
  assert.equal(submitAnswer(x).notes[2].midi, 65);
  const raised = editAnswer(x, 'n2', 'accidental', 1);
  assert.equal(submitAnswer(raised).correct, true);
  const restored = editAnswer(raised, 'n3', 'accidental', 'key');
  assert.equal(submitAnswer(restored).notes[3].midi, 65);
  assert.equal(submitAnswer(restored).notes[3].glyph, 'natural');
  assert.equal(submitAnswer(raised).notes[3].midi, 66);
});

test('minor bass, metadata, rhythm and caller isolation survive rendering and answer revisions', () => {
  const spec = fixture('transcription', { key: key(-2, 'minor'), clef: 'bass', bpm: 120,
    intro: [{ midi: 43, beat: 0, beats: .8 }] });
  spec.notes.forEach(n => { n.octave = 3; });
  const x = createExercise(spec), xml = displayMusicXML(x);
  spec.notes[0].step = 'C'; spec.key.fifths = 2; spec.intro[0].midi = 99;
  assert.equal(x.canonical[0].step, 'G'); assert.equal(x.key.fifths, -2); assert.equal(x.intro[0].midi, 43);
  assert.deepEqual(x.meter, { beats: 4, beatType: 4 }); assert.equal(x.bpm, 120); assert.equal(x.seed, 42);
  assert.match(xml, /<fifths>-2<\/fifths><mode>minor<\/mode>/);
  assert.match(xml, /<clef><sign>F<\/sign><line>4<\/line>/);
  assert.equal((xml.match(/<note id=/g) || []).length, 8);
  assert.deepEqual(originalEvents(x).map(n => [n.beat, n.beats]), Array.from({ length: 8 }, (_, i) => [i / 2, .5]));
  const prior = submitAnswer(x); const y = editAnswer(x, 'n1', 'letter', 'B');
  assert.notEqual(displayMusicXML(y), xml); assert.deepEqual(submitAnswer(x), prior);
  assert.equal(editAnswer(x, 'n1', 'octave', -1).answer[1].octave, 2);
  assert.equal(editAnswer(editAnswer(x, 'n1', 'octave', -1), 'n1', 'octave', -1).answer[1].octave, 2);
});

test('malformed structure, unsafe/duplicate IDs, unsupported key/pitch/timing and invalid edits fail closed', () => {
  for (const change of [s => s.notes.pop(), s => { s.notes = new Array(8); },
    s => { s.notes[1].noteId = s.notes[0].noteId; }, s => { s.notes[0].noteId = 'bad\"><x/>'; },
    s => { s.notes[0].step = ['G']; }, s => { s.notes[0].alter = 2; },
    s => { s.notes[0].octave = 1; }, s => { s.notes[0].beat = .5; },
    s => { s.notes[0].beats = 1; }, s => { s.key.fifths = 3; }, s => { s.key.mode = 'dorian'; },
    s => { s.seed = -1; }, s => { s.bpm = NaN; }, s => { s.intro = new Array(1); }]) {
    const spec = fixture(); change(spec); assert.throws(() => createExercise(spec), TypeError);
  }
  const x = createExercise(fixture('transcription'));
  for (const [id, action, value] of [['missing', 'letter', 'F'], ['n1', 'letter', ['F']],
    ['n1', 'letter', 'H'], ['n1', 'octave', 2], ['n1', 'accidental', 2], ['n1', 'accidental', null]]) {
    assert.equal(editAnswer(x, id, action, value), x);
  }
});
