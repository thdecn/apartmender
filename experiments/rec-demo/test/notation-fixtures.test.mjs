import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectNotationFixtures } from '../tools/inspect-notation-fixtures.mjs';

test('the positive silence fixture carries a complete silent measure in its MIDI timeline', async () => {
  const silence = (await inspectNotationFixtures()).find(fixture => fixture.id === 'silence');
  assert.deepEqual(silence.notes, []);
  assert.ok(silence.midiDurationSeconds >= silence.referenceDurationSeconds,
    'the MIDI timeline must cover the four-second reference measure without inventing notes');
});

test('original MuseScore corpus retains identities, measured event timing and explicit silence duration', async () => {
  const report = await inspectNotationFixtures();
  const silence = report.find(fixture => fixture.id === 'silence');
  assert.deepEqual(silence.notes, []);
  assert.equal(silence.referenceDurationSeconds, 4);
  assert.equal(silence.midiDurationSeconds, 4);
  for (const fixture of report.filter(fixture => fixture.id.startsWith('isolated-'))) {
    assert.equal(fixture.notes[0].onsetSeconds, 4, 'the leading whole-rest measure must survive export and import');
    assert.equal(fixture.notes[0].offsetSeconds, 3743 / 480);
    assert.equal(fixture.referenceDurationSeconds, 8);
  }
  const scale = report.find(fixture => fixture.id === 'c-major-eighths');
  assert.deepEqual(scale.notes.map(note => note.pitchMidi), [60, 62, 64, 65, 67, 69, 71, 72]);
  assert.deepEqual(scale.notes.map(note => note.onsetSeconds), [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
  assert.ok(scale.notes.every(note => Math.abs(note.offsetSeconds - note.onsetSeconds - 227 / 480) < 1e-10));
});
