import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { generateCorrection } from '../docs/ear-training/correction-generator.js';
import { isSolvableCorrection } from '../docs/ear-training/phrase-generator.js';
import { createExercise, resolveNotes, editAnswer, originalEvents, submitAnswer, displayMusicXML } from '../docs/ear-training/exercise-model.js';

function repair(exercise) {
  const before = submitAnswer(exercise), wrong = new Set(before.wrongNoteIds);
  assert.ok([1, 2].includes(wrong.size));
  assert.ok(before.notes.every((n, i) => !wrong.has(n.noteId) || Math.abs(n.midi - exercise.canonical[i].midi) === 1));
  let edited = exercise;
  for (const note of exercise.canonical.filter(n => wrong.has(n.noteId))) {
    edited = editAnswer(edited, note.noteId, 'accidental', note.alter);
    const snapshot = submitAnswer(edited);
    assert.ok(snapshot.notes.every((n, i) => wrong.has(n.noteId) || n.midi === before.notes[i].midi));
  }
  assert.equal(submitAnswer(edited).correct, true);
  assert.deepEqual(originalEvents(edited), originalEvents(exercise));
  assert.deepEqual(submitAnswer(exercise), before);
  return edited;
}

test('3000 seeded corrections cover signatures, clefs, counts and accidental types with exact sounding repair', () => {
  const contexts = new Set(), counts = new Set(), alters = new Set();
  for (let i = 0; i < 3000; i++) {
    const seed = Math.imul(i + 1, 0x9e3779b1) >>> 0, x = generateCorrection(seed);
    assert.equal(x.canonical.length, 8); assert.equal(x.editableNoteIds.length, 8);
    assert.ok(isSolvableCorrection(x)); repair(x);
    assert.deepEqual(x, generateCorrection(seed));
    assert.doesNotMatch(displayMusicXML(x), /<accidental>/);
    const pitches = x.canonical.map(n => n.midi);
    assert.ok(Math.max(...pitches) - Math.min(...pitches) <= 12);
    assert.ok(x.canonical.every(n => n.octave >= x.octaveBounds[0] && n.octave <= x.octaveBounds[1]));
    assert.deepEqual(originalEvents(x).map(n => [n.beat, n.beats]), Array.from({ length: 8 }, (_, j) => [j / 2, .5]));
    contexts.add(`${x.key.fifths}/${x.key.mode}/${x.clef}`);
    const wrong = submitAnswer(x).wrongNoteIds; counts.add(wrong.length);
    x.canonical.filter(n => wrong.includes(n.noteId)).forEach(n => alters.add(n.alter));
  }
  assert.equal(contexts.size, 20); assert.deepEqual([...counts].sort(), [1, 2]);
  assert.deepEqual([...alters].sort(), [-1, 0, 1]);
});

test('all thirty retained correction specimens reproduce exact canonical and initial sounding sequences', async () => {
  const pack = JSON.parse(await readFile(new URL('../experiments/ear-training-audio/melody/review-pack.json', import.meta.url)));
  const cases = pack.examples.filter(x => x.kind === 'correction'); assert.equal(cases.length, 30);
  for (const c of cases) {
    const x = generateCorrection(c.seed, c); repair(x);
    assert.deepEqual(x.canonical.map(n => n.midi), c.canonical);
    assert.deepEqual(submitAnswer(x).notes.map(n => n.midi), resolveNotes(c.initialNotes, x.key).map(n => n.midi));
    assert.deepEqual(x.canonical, resolveNotes(c.canonicalNotes, x.key).map(({ glyph, ...note }) => note));
  }
});

function fixture(changes = [], separateOctave = false) {
  const key = { fifths: 1, mode: 'major' };
  const initial = ['G', 'A', 'F', 'F', 'G', 'A', 'B', 'G'].map((step, i) =>
    ({ noteId: `n${i}`, step, octave: separateOctave && i === 3 ? 5 : 4, accidental: null }));
  const notes = resolveNotes(initial, key).map(n => ({ ...n, alter: changes.find(c => c[0] === n.noteId)?.[1] ?? n.alter }));
  return createExercise({ kind: 'correction', key, clef: 'treble', notes });
}

test('carry validator accepts two repeated wrong events and respects octave-specific carry', () => {
  const repeated = fixture([['n2', 0], ['n3', 0]]);
  assert.equal(isSolvableCorrection(repeated), true); repair(repeated);
  assert.equal(submitAnswer(editAnswer(repeated, 'n2', 'accidental', 0)).correct, true);
  const separate = fixture([['n2', 0]], true);
  assert.equal(isSolvableCorrection(separate), true); repair(separate);
  assert.equal(submitAnswer(editAnswer(separate, 'n2', 'accidental', 0)).notes[3].midi, 78);
});

test('rejection covers collateral carry, no/three mismatches, two-semitone errors and double accidentals', () => {
  assert.equal(isSolvableCorrection(fixture()), false);
  assert.equal(isSolvableCorrection(fixture([['n2', 0]])), false, 'repair would silently alter initially correct n3');
  assert.equal(isSolvableCorrection(fixture([['n0', 1], ['n2', 0], ['n3', 0]])), false);
  assert.equal(isSolvableCorrection(fixture([['n2', -1]], true)), false);
  assert.throws(() => fixture([['n2', 2]]), TypeError);
  for (const seed of [-1, NaN, 2 ** 32, '42']) assert.throws(() => generateCorrection(seed), TypeError);
  assert.throws(() => generateCorrection(42, { keyId: 'unknown' }), TypeError);
});
