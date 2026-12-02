import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMidiEvents } from '../src/midi-import.mjs';

export const fixtureRoot = fileURLToPath(new URL('../fixtures/notation-lab/', import.meta.url));
export const fixtureManifest = JSON.parse(await readFile(path.join(fixtureRoot, 'manifest.json')));
const hash = data => createHash('sha256').update(data).digest('hex');
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} != ${expected}`);

// Expectations are used only by inspection/tests, never by reconstruction.
export async function inspectNotationFixtures(directory = fixtureRoot, verifyExportIdentity = true) {
  const report = [];
  for (const fixture of fixtureManifest.fixtures) {
    const identity = {};
    for (const extension of ['mscx', 'mid', 'musicxml']) {
      const source = extension === 'mscx' ? fixtureRoot : directory;
      const bytes = await readFile(path.join(source, `${fixture.id}.${extension}`));
      identity[extension] = { bytes: bytes.length, sha256: hash(bytes) };
      if (extension === 'mscx' || verifyExportIdentity) assert.deepEqual(identity[extension], fixture.files[extension]);
    }
    const bytes = new Uint8Array(await readFile(path.join(directory, `${fixture.id}.mid`)));
    const handoff = decodeMidiEvents(bytes, fixtureManifest.timing,
      { scoreOriginTick: fixtureManifest.timing.scoreOriginTick });
    const secondsPerTick = 60 / fixtureManifest.timing.tempoBPM / fixture.midi.ticksPerQuarter;
    assert.equal(handoff.alignment.ticksPerQuarter, fixture.midi.ticksPerQuarter);
    assert.equal(handoff.alignment.scoreOriginTick, 0);
    assert.equal(handoff.timeOrigin, 'score-start');
    near(handoff.durationSeconds, fixture.midi.durationTicks * secondsPerTick);
    assert.equal(handoff.notes.length, fixture.midi.notes.length);
    handoff.notes.forEach((note, index) => {
      const expected = fixture.midi.notes[index];
      assert.equal(note.pitchMidi, expected.pitchMidi);
      near(note.onsetSeconds, expected.onsetTick * secondsPerTick);
      near(note.offsetSeconds, expected.offsetTick * secondsPerTick);
      assert.equal(note.estimatedVelocity, expected.velocity);
      assert.equal(note.velocitySource, 'midi');
    });
    report.push({ id: fixture.id, identity, midiDurationSeconds: handoff.durationSeconds,
      referenceDurationSeconds: fixture.reference.durationQuarters * 60 / fixtureManifest.timing.tempoBPM,
      notes: handoff.notes, timelineNote: fixture.midi.timelineNote });
  }
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length > 2 && !(process.argv[2] === '--reexport' && process.argv.length === 4)) {
    throw new Error('Usage: node tools/inspect-notation-fixtures.mjs [--reexport directory]');
  }
  const reexport = process.argv[2] === '--reexport';
  console.log(JSON.stringify(await inspectNotationFixtures(reexport ? path.resolve(process.argv[3]) : fixtureRoot, !reexport), null, 2));
}
