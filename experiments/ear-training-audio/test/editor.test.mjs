import test from 'node:test';
import assert from 'node:assert/strict';
import { example, resolve, edit, snapshot, musicXML } from '../editor/model.mjs';
import { plan } from '../src/model.mjs';

test('natural, key reset and ordinary accidental carry produce different sounding answers', () => {
  const x = example('correction');
  assert.deepEqual(snapshot(x).filter((n, i) => n !== x.canonical[i]), [66, 66]);
  assert.equal(edit(x, 2, 'accidental', 0), true);
  assert.deepEqual(snapshot(x), x.canonical);
  assert.deepEqual(resolve(x.answer).slice(2, 4).map(n => n.glyph), ['natural', null]);
  edit(x, 3, 'accidental', 'key');
  assert.deepEqual(resolve(x.answer).slice(2, 4).map(n => [n.midi, n.glyph]), [[65, 'natural'], [66, 'sharp']]);
  edit(x, 2, 'accidental', 'key');
  assert.deepEqual(resolve(x.answer).slice(2, 4).map(n => [n.midi, n.glyph]), [[66, null], [66, null]]);
});
test('carry is scoped by letter AND octave; changing letter follows key despite earlier carry', () => {
  const notes = [{ step: 'F', octave: 4, accidental: 0 }, { step: 'F', octave: 5, accidental: null },
    { step: 'G', octave: 4, accidental: null }, { step: 'F', octave: 4, accidental: null }];
  assert.deepEqual(resolve(notes).map(n => n.midi), [65, 78, 67, 65]);
  const x = example('transcription');
  edit(x, 1, 'letter', 'F'); edit(x, 1, 'accidental', 0); edit(x, 2, 'letter', 'F');
  assert.equal(resolve(x.answer)[2].midi, 66);
  assert.equal(resolve(x.answer)[2].glyph, 'sharp');
});
test('reference lock, correction-only controls and octave limits cannot be bypassed by edit calls', () => {
  const x = example('transcription'), before = JSON.stringify(x);
  for (const [action, value] of [['letter', 'B'], ['octave', 1], ['accidental', -1]]) assert.equal(edit(x, 0, action, value), false);
  assert.equal(JSON.stringify(x), before);
  edit(x, 1, 'octave', -1); assert.equal(edit(x, 1, 'octave', -1), false);
  edit(x, 1, 'octave', 1); edit(x, 1, 'octave', 1); assert.equal(edit(x, 1, 'octave', 1), false);
  const y = example('correction');
  assert.equal(edit(y, 2, 'letter', 'G'), false); assert.equal(edit(y, 2, 'octave', 1), false);
});
test('spelling edits retain IDs and leave canonical and submitted pitch snapshots immutable', () => {
  const x = example(), canonical = [...x.canonical], checked = snapshot(x), ids = x.answer.map(n => n.noteId);
  edit(x, 1, 'letter', 'B'); edit(x, 1, 'octave', 1); edit(x, 1, 'accidental', -1);
  assert.deepEqual(checked, Array(8).fill(67)); assert.ok(Object.isFrozen(checked));
  assert.deepEqual(x.canonical, canonical); assert.ok(Object.isFrozen(x.canonical));
  assert.deepEqual(x.answer.map(n => n.noteId), ids); assert.equal(snapshot(x)[1], 82);
});
test('generated XML starts correction without revealing inline accidentals and encodes edits/carry honestly', () => {
  const x = example('correction'); assert.equal((musicXML(x).match(/<note /g) || []).length, 8);
  assert.doesNotMatch(musicXML(x), /<accidental>/);
  edit(x, 2, 'accidental', 0); edit(x, 3, 'accidental', 'key');
  assert.match(musicXML(x), /<accidental>natural<\/accidental>/); assert.match(musicXML(x), /<accidental>sharp<\/accidental>/);
  assert.throws(() => resolve([{ step: 'C', octave: 7, accidental: null }]));
});
test('G-major cadence and extended editor register share timing without transposing the submitted melody', () => {
  const pitches = [47, 60, 67, 74, 78, 83, 84, 67], slow = plan(pitches, 60, true, 55), fast = plan(pitches, 120, true, 55);
  assert.deepEqual(slow.slice(0, 3).map(n => n.note), [55, 59, 62]);
  assert.deepEqual(slow.slice(9).map(n => n.note), pitches); assert.deepEqual(fast.map(n => n.note), slow.map(n => n.note));
  assert.equal(slow.at(-1).offset, 6.5); assert.equal(fast.at(-1).offset, 3.25);
  assert.equal(plan(pitches, 96, false, 55).length, 8);
});
