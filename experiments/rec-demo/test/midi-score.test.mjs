import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decodeMidiEvents } from '../src/midi-import.mjs';
import { buildMidiLabScore, buildStraightScore } from '../src/score.mjs';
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

test('a complete beat of three equal attacks uses eighth-note triplets in MIDI Lab', () => {
  const edges = [0, 4 / 3, 8 / 3, 4];
  const events = edges.slice(0, 3).map((start, i) => [64, start, edges[i + 1]]);
  const take = imported([...events, [67, 0, edges[1]], [48, 0, 8]]);
  const score = buildMidiLabScore(take);
  assert.equal(score.divisions, 12);
  assert.deepEqual(score.notes.map(n => [n.start, n.end]), [[0, 4], [4, 8], [8, 12], [0, 4], [0, 24]]);
  assert.equal((score.musicXML.match(/<time-modification>/g) ?? []).length, 4);
  assert.equal((score.musicXML.match(/<tuplet type="start"\/>/g) ?? []).length, 1);
  assert.equal((score.musicXML.match(/<tuplet type="stop"\/>/g) ?? []).length, 1);
  assert.equal(score.quantization.maxOnsetErrorSeconds, 0);
  assert.equal(score.quantization.maxOffsetErrorSeconds, 0);
  assert.equal(buildStraightScore(take, interpretation).divisions, 4);
});

test('incomplete triplets, shortened releases and straight syncopation keep straight-grid behavior', () => {
  for (const events of [
    [[64, 0, 4 / 3], [65, 4 / 3, 8 / 3]],
    [[64, 0, 4 / 3], [65, 4 / 3, 2], [67, 8 / 3, 4]],
    [[64, 0, 1], [65, 1, 3], [67, 3, 4]],
  ]) {
    const take = imported(events);
    assert.deepEqual(buildMidiLabScore(take), buildStraightScore(take, interpretation));
  }
});
