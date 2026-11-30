import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeMidiEvents } from '../src/midi-import.mjs';
import { magentaNoteEvents, normalizeNoteEvents } from '../src/events.mjs';
import { timing, noteOn, noteOff, end, midiBytes } from '../fixtures/midi-import-samples.mjs';

function midiTrackBytes(events) {
  const bytes = new Uint8Array(22 + events.length);
  bytes.set(midiBytes().subarray(0, 22));
  new DataView(bytes.buffer).setUint32(18, events.length);
  bytes.set(events, 22);
  return bytes;
}

test('event boundaries and four-byte MIDI variable-length limits are enforced inside complete chunks', () => {
  for (const track of [
    [0x8f, 0x00, 0xff, 0x2f], // Missing end-of-track length, despite a correct chunk size.
    [0x90, 0x80, 0x80, 0x83, 0x60, 0xff, 0x2f, 0], // 2^32 + 480 must not wrap to 480.
    [0, 0xff, 0x01, 0x81], // Unterminated metadata length.
    [0, 0xff, 1, 0x80, 0x80, 0x80, 0x80, 0, 0x8f, 0, 0xff, 0x2f, 0], // Overlong length.
    [0, 0xf0, 3, 1, 2], // Truncated system-exclusive payload.
    [0, 0x90, 60], // Truncated channel payload.
    [0, 0x90, 60, 0x80, 0x8f, 0, 0xff, 0x2f, 0], // Status byte in channel data.
    [0, 0xff, 0x58, 4, 4, 34, 24, 8, 0x8f, 0, 0xff, 0x2f, 0], // Meter exponent must not wrap to 2.
    [0, 0x90, 60, 80, 0, 0xff, 1, 0, 0x83, 0x60, 60, 0, 0x8b, 0x20, 0xff, 0x2f, 0], // Metadata cancels running status.
  ]) assert.throws(() => decodeMidiEvents(midiTrackBytes(track), timing), /MIDI laboratory/);
});

test('valid running status, zero-velocity releases and metadata survive strict event validation', () => {
  const result = decodeMidiEvents(midiTrackBytes([
    0, 0xff, 1, 2, 65, 66, // Text metadata.
    0, 0xf0, 2, 1, 0xf7, // Complete system-exclusive event.
    0, 0x90, 60, 80, 0, 64, 90, // Two attacks, the second using running status.
    0x83, 0x60, 60, 0, 0, 64, 0, // Zero-velocity releases at tick 480.
    0x8b, 0x20, 0xff, 0x2f, 0, // Timeline continues to tick 1920.
  ]), timing);
  assert.equal(result.durationSeconds, 4);
  assert.deepEqual(result.notes.map(note => [note.pitchMidi, note.onsetSeconds, note.offsetSeconds]),
    [[60, 0, 1], [64, 0, 1]]);
});

test('empty MIDI retains end-of-track duration without inventing notes', () => {
  const result = decodeMidiEvents(midiBytes(), timing);
  assert.equal(result.durationSeconds, 4);
  assert.equal(result.timeOrigin, 'score-start');
  assert.deepEqual(result.notes, []);
});

test('MIDI import keeps initial silence, performed durations and velocity without score labels', () => {
  const bytes = midiBytes([{ deltaTime: 0, meta: true, type: 'trackName', text: 'Left hand, voice 7' },
    noteOn(480, 60, 91), noteOff(216), end(1224)]);
  const before = bytes.slice();
  const result = decodeMidiEvents(bytes, timing);
  assert.deepEqual(result.notes, [{ pitchMidi: 60, onsetSeconds: 1, offsetSeconds: 1.45,
    estimatedVelocity: 91, velocitySource: 'midi' }]);
  assert.equal(result.durationSeconds, 4);
  assert.equal(result.tempoBPM, 60);
  assert.deepEqual(result.meter, timing.meter);
  assert.deepEqual(bytes, before);
  result.meter.beats = 3;
  assert.equal(timing.meter.beats, 4);
});

test('repeated attacks, simultaneous notes and independent channels survive reduction', () => {
  const result = decodeMidiEvents(midiBytes([noteOn(0), noteOn(0, 64, 100), noteOn(0, 60, 40, 1),
    noteOff(120, 60, 1), noteOff(120), noteOff(0, 64), noteOn(0), noteOff(240), end(1440)]), timing);
  assert.deepEqual(result.notes.map(note => [note.pitchMidi, note.onsetSeconds, note.offsetSeconds, note.estimatedVelocity]),
    [[60, 0, 0.25, 40], [60, 0, 0.5, 80], [64, 0, 0.5, 100], [60, 0.5, 1, 80]]);
});

test('overlapping re-attacks of one pitch pair with releases in FIFO order', () => {
  const result = decodeMidiEvents(midiBytes([noteOn(0), noteOn(120, 60, 50), noteOff(120), noteOff(120), end(1560)]), timing);
  assert.deepEqual(result.notes.map(note => [note.onsetSeconds, note.offsetSeconds]), [[0, 0.5], [0.25, 0.75]]);
});

test('multitrack import uses the latest end-of-track, including silent trailing time', () => {
  const result = decodeMidiEvents(midiBytes([end(1920)], {}, [[noteOn(240, 48), noteOff(240, 48), end(2400)]]), timing);
  assert.equal(result.durationSeconds, 6);
  assert.equal(result.notes[0].onsetSeconds, 0.5);
});

test('a declared origin preserves silence after it and rejects notes that precede it', () => {
  const bytes = midiBytes([noteOn(960), noteOff(240), end(720)]);
  const result = decodeMidiEvents(bytes, timing, { scoreOriginTick: 480 });
  assert.equal(result.durationSeconds, 3);
  assert.equal(result.notes[0].onsetSeconds, 1);
  assert.equal(result.alignment.scoreOriginTick, 480);
  assert.throws(() => decodeMidiEvents(bytes, timing, { scoreOriginTick: 1000 }), /pre-origin/);
  assert.throws(() => decodeMidiEvents(bytes, timing, { scoreOriginTick: -1 }), /origin/);
});

test('MIDI tempo rounding is allowed but conflicting tempo and meter are rejected', () => {
  const tempo = microsecondsPerBeat => ({ deltaTime: 0, type: 'setTempo', meta: true, microsecondsPerBeat });
  const rounded = decodeMidiEvents(midiBytes([tempo(666667), end(1920)]), { ...timing, tempoBPM: 90 });
  assert.ok(Math.abs(rounded.durationSeconds - 4 * 666667 / 1000000) < 1e-12);
  assert.equal(rounded.tempoBPM, 90);
  assert.throws(() => decodeMidiEvents(midiBytes([tempo(500000), end(1920)]), timing), /tempo disagrees/);
  assert.throws(() => decodeMidiEvents(midiBytes([{ ...tempo(1000000), deltaTime: 480 }, end(1440)]), timing), /tick zero/);
  assert.throws(() => decodeMidiEvents(midiBytes([tempo(1000000), { ...tempo(500000), deltaTime: 480 }, end(1440)]), timing), /tempo disagrees/);
  assert.throws(() => decodeMidiEvents(midiBytes([{ deltaTime: 0, meta: true, type: 'timeSignature', numerator: 3,
    denominator: 4, metronome: 24, thirtyseconds: 8 }, end(1920)]), timing), /meter disagrees/);
});

test('unsupported time bases, truncated files and malformed note lifecycles fail visibly', () => {
  const badInputs = [new Uint8Array(), midiBytes().slice(0, -1), midiBytes([end(1920)], { format: 2 }),
    midiBytes([end(1920)], { timeDivision: 0x8018 }), midiBytes([noteOn(0), end(1920)]),
    midiBytes([noteOff(480), end(1440)]), midiBytes([noteOn(0), noteOff(0), end(1920)]),
    midiBytes([noteOn(0, 20), noteOff(240, 20), end(1680)]), midiBytes([end(0)]),
    midiBytes([end(480), end(1440)]), midiBytes([noteOn(0), noteOff(240)])];
  for (const bytes of badInputs) assert.throws(() => decodeMidiEvents(bytes, timing), /MIDI laboratory/);
  assert.throws(() => decodeMidiEvents(midiBytes(), { ...timing, tempoBPM: NaN }), /tempo/);
  assert.throws(() => decodeMidiEvents(midiBytes(), { ...timing, meter: { beats: 6, beatType: 8 } }), /meter/);
});

test('sustain pedal and pitch-bending inputs are explicitly unsupported', () => {
  for (const event of [{ type: 'controller', channel: 0, controllerType: 64, value: 127 },
    { type: 'pitchBend', channel: 0, value: 500 }]) {
    assert.throws(() => decodeMidiEvents(midiBytes([{ deltaTime: 0, ...event }, end(1920)]), timing), /unsupported/);
  }
});

test('Magenta velocity and Basic Pitch strength retain independent provenance through normalization', () => {
  const notes = magentaNoteEvents({ notes: [{ pitch: 60, startTime: 0.2, endTime: 0.7, velocity: 93 }] }, 1);
  assert.deepEqual(notes, [{ pitchMidi: 60, onsetSeconds: 0.2, offsetSeconds: 0.7,
    estimatedVelocity: 93, velocitySource: 'magenta-onsets-and-frames' }]);
  assert.equal('estimatedStrength' in notes[0], false);
  const mixed = normalizeNoteEvents([{ ...notes[0], estimatedStrength: 0.4, strengthSource: 'basic-pitch' }], 1);
  assert.equal(mixed[0].estimatedVelocity, 93);
  assert.equal(mixed[0].estimatedStrength, 0.4);
  assert.equal(mixed[0].strengthSource, 'basic-pitch');
  assert.deepEqual(normalizeNoteEvents([{ ...notes[0], estimatedVelocity: NaN }], 1), []);
  assert.deepEqual(normalizeNoteEvents([{ ...notes[0], estimatedVelocity: 128 }], 1), []);
});
