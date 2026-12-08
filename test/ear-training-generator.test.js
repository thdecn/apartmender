import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { generateTranscription, TRANSCRIPTION_KEYS } from '../docs/ear-training/transcription-generator.js';
import { resolveNotes, editAnswer, originalEvents, submitAnswer, displayMusicXML } from '../docs/ear-training/exercise-model.js';

const mod = n => ((n % 12) + 12) % 12;
function constraints(exercise) {
  const pitches = exercise.canonical.map(n => n.midi);
  const key = TRANSCRIPTION_KEYS.find(k => k.fifths === exercise.key.fifths && k.mode === exercise.key.mode);
  assert.equal(exercise.kind, 'transcription'); assert.equal(pitches.length, 8);
  assert.ok(Math.max(...pitches) - Math.min(...pitches) <= 12);
  assert.ok([0, key.mode === 'minor' ? 3 : 4, 7].includes(mod(pitches[0] - key.pc)));
  assert.equal(mod(pitches.at(-1)), key.pc);
  assert.equal(exercise.editableNoteIds.length, 7);
  assert.deepEqual(submitAnswer(exercise).events.map(n => n.midi), Array(8).fill(pitches[0]));
  assert.equal(editAnswer(exercise, 'e0', 'letter', 'C'), exercise);
  assert.ok(exercise.canonical.every(n => n.octave >= exercise.octaveBounds[0] && n.octave <= exercise.octaveBounds[1]));
  assert.ok(new Set(pitches).size >= 3);
  const intervals = pitches.slice(1).map((pitch, i) => pitch - pitches[i]);
  assert.ok(intervals.every(interval => Math.abs(interval) <= 7));
  for (let i = 0; i < intervals.length - 1; i++) if (Math.abs(intervals[i]) >= 5) {
    assert.equal(Math.sign(intervals[i + 1]), -Math.sign(intervals[i]));
    assert.ok(Math.abs(intervals[i + 1]) <= 4);
  }
  assert.deepEqual(originalEvents(exercise).map(n => [n.beat, n.beats]), Array.from({ length: 8 }, (_, i) => [i / 2, .5]));
  const xml = displayMusicXML(exercise);
  assert.equal((xml.match(/<note /g) || []).length, 8);
  assert.doesNotMatch(xml, /<accidental>/, 'the revealed first pitch follows its signature');
}

test('3000 deterministic new exercises cover every allowed key/clef and both minor forms within musical bounds', () => {
  const contexts = new Set(), minorForms = new Set(), openingPitches = new Set();
  let belowTonic = false, aboveUpperTonic = false, chromatic = false;
  for (let i = 0; i < 3000; i++) {
    const seed = Math.imul(i + 1, 0x9e3779b1) >>> 0, exercise = generateTranscription(seed);
    constraints(exercise);
    const key = TRANSCRIPTION_KEYS.find(k => k.fifths === exercise.key.fifths && k.mode === exercise.key.mode);
    contexts.add(`${key.id}/${exercise.clef}`);
    let tonic = (exercise.clef === 'bass' ? 48 : 60) + key.pc;
    if (tonic > (exercise.clef === 'bass' ? 52 : 67)) tonic -= 12;
    openingPitches.add(exercise.canonical[0].midi - tonic);
    const pitches = exercise.canonical.map(n => n.midi);
    belowTonic ||= Math.min(...pitches) < tonic;
    aboveUpperTonic ||= Math.max(...pitches) > tonic + 12;
    const implicit = resolveNotes(exercise.canonical.map(n => ({ ...n, accidental: null })), exercise.key);
    chromatic ||= implicit.some((n, index) => n.midi !== pitches[index]);
    if (key.mode === 'minor') minorForms.add(pitches[7] - pitches[6]);
    assert.deepEqual(exercise, generateTranscription(seed));
  }
  assert.equal(contexts.size, 20);
  assert.deepEqual([...openingPitches].sort((a, b) => a - b), [0, 3, 4, 7, 12]);
  assert.deepEqual([...minorForms].sort(), [1, 2]);
  assert.ok(belowTonic && aboveUpperTonic && chromatic);
});

test('all thirty retained transcription specimens reproduce canonical pitches and spelling exactly', async () => {
  const pack = JSON.parse(await readFile(new URL('../experiments/ear-training-audio/melody/review-pack.json', import.meta.url)));
  const specimens = pack.examples.filter(x => x.kind === 'transcription');
  assert.equal(specimens.length, 30);
  for (const specimen of specimens) {
    const exercise = generateTranscription(specimen.seed, specimen);
    constraints(exercise);
    assert.deepEqual(exercise.canonical.map(n => n.midi), specimen.canonical);
    const expected = resolveNotes(specimen.canonicalNotes, exercise.key);
    assert.deepEqual(exercise.canonical, expected.map(({ glyph, ...note }) => note));
    if (specimen.mode === 'minor') assert.equal(exercise.canonical[7].midi - exercise.canonical[6].midi,
      specimen.minorForm === 'raised' ? 1 : 2);
  }
});

test('editing and Check preserve seeded context, original events and earlier submitted snapshots', () => {
  const exercise = generateTranscription(42, { keyId: 'bb-major', clef: 'bass' });
  const original = originalEvents(exercise), before = submitAnswer(exercise);
  const edited = editAnswer(exercise, 'e1', 'letter', 'B');
  assert.deepEqual(originalEvents(edited), original);
  assert.deepEqual(submitAnswer(exercise), before);
  assert.equal(edited.key, exercise.key); assert.equal(edited.clef, exercise.clef); assert.equal(edited.seed, 42);
  assert.throws(() => { exercise.canonical[0].midi = 84; }, TypeError);
  assert.throws(() => { exercise.answer[1].octave = 5; }, TypeError);
});

test('invalid seeds and unsupported contexts are rejected without silently changing the exercise', () => {
  for (const seed of [-1, 2 ** 32, NaN, undefined, .5, '42']) assert.throws(() => generateTranscription(seed), TypeError);
  for (const options of [{ keyId: 'unknown' }, { keyId: '' }, { clef: 'alto' }, { keyId: 'a-minor', minorForm: 'unknown' }]) {
    assert.throws(() => generateTranscription(42, options), TypeError);
  }
  assert.ok(Object.isFrozen(TRANSCRIPTION_KEYS) && TRANSCRIPTION_KEYS.every(Object.isFrozen));
});
