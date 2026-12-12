import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodeMidiEvents } from '../src/midi-import.mjs';
import { buildStraightScore } from '../src/score.mjs';
import { takeFromTicks } from '../fixtures/straight-scores.mjs';

const root = new URL('../fixtures/notation-lab/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.json', root)));
const interpretation = { durationPolicy: 'infer-short-release' };
for (const fixture of manifest.fixtures) {
  test(`reconstruction preserves ${fixture.id} attacks and expected straight rhythms`, async () => {
    const bytes = new Uint8Array(await readFile(new URL(`${fixture.id}.mid`, root)));
    const handoff = decodeMidiEvents(bytes, manifest.timing);
    const before = structuredClone(handoff);
    const score = buildStraightScore(handoff, interpretation);
    assert.deepEqual(handoff, before);
    assert.equal(score.measureCount, fixture.reference.measureCount);
    assert.equal(score.noteCount, fixture.reference.notes.length);
    assert.deepEqual(score.notes.map(n => [n.pitchMidi, n.start / 4, (n.end - n.start) / 4]),
      fixture.reference.notes.map(n => [n.pitchMidi, n.onsetQuarters, n.durationQuarters]));
    assert.equal((score.musicXML.match(/<pitch>/g) ?? []).length, fixture.reference.notes.length);
    for (const note of fixture.reference.notes) assert.match(score.musicXML, new RegExp(`<type>${note.type}</type>`));
    assert.equal(score.quantization.timeOrigin, 'score-start');
    assert.equal(score.quantization.durationPolicy, 'infer-short-release');
  });
}
function imported(rows, durationTicks = 32) {
  return { ...takeFromTicks(rows, { durationTicks }), timeOrigin: 'score-start' };
}
test('short-release interpretation is explicit, bounded and reports actual timing errors', () => {
  const take = imported([[60, 16, 31.2]]);
  const nearest = buildStraightScore(take);
  const score = buildStraightScore(take, interpretation);
  assert.equal(nearest.notes[0].end, 31);
  assert.equal(score.notes[0].end, 32);
  assert.deepEqual(score.quantization.inferredReleaseNoteIds, [1]);
  assert.ok(score.quantization.maxOffsetErrorSeconds > nearest.quantization.maxOffsetErrorSeconds);
  assert.ok(score.quantization.assumptions.some(x => /articulation/i.test(x)));
  assert.equal(buildStraightScore(imported([[60, 16, 30.9]]), interpretation).notes[0].end, 31);
  assert.equal(buildStraightScore(imported([[60, 16.1, 31.3]]), interpretation).notes[0].end, 31);
});
test('intentional grid rests, next same-staff attacks and final bar bound release inference', () => {
  assert.equal(buildStraightScore(imported([[60, 16, 31]]), interpretation).notes[0].end, 31);
  const overlap = buildStraightScore(imported([[60, 16, 31.2], [64, 31, 32]]), interpretation);
  assert.equal(overlap.notes[0].end, 31);
  const short = buildStraightScore(imported([[60, 12, 31.2]]), interpretation);
  assert.ok(short.notes.every(n => n.end <= 32));
});
test('recording defaults and provenance remain intact and unsupported policies fail', () => {
  const recording = takeFromTicks([[60, 0, 3.8]]);
  const before = structuredClone(recording);
  assert.equal(buildStraightScore(recording).notes[0].end, 4);
  assert.deepEqual(recording, before);
  assert.throws(() => buildStraightScore(recording, { durationPolicy: 'guess-articulation' }), /duration policy/);
  assert.throws(() => buildStraightScore({ ...recording, timeOrigin: 'first-note' }), /Invalid transcription/);
  const take = imported([[60, 16, 31.2]]);
  Object.assign(take.notes[0], { estimatedVelocity: 87, velocitySource: 'midi', estimatedStrength: .6, strengthSource: 'basic-pitch' });
  const original = structuredClone(take);
  buildStraightScore(take, interpretation);assert.deepEqual(take, original);
});
