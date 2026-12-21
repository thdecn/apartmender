import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMidi } from 'midi-file';
import { performanceMidi, ticksPerBeat } from '../src/performance-midi.mjs';
import { captureWav, readCaptureWav } from '../src/capture-wav.mjs';

const timing = { tempoBPM: 90.5, meter: { beats: 3, beatType: 4 }, durationSeconds: 2 };
function decode(notes, engine) {
  const file = parseMidi(performanceMidi({ ...timing, notes }, engine));
  assert.equal(file.header.ticksPerBeat, ticksPerBeat);
  let tick = 0;
  return file.tracks[0].map(event => ({ ...event, tick: tick += event.deltaTime }));
}

test('SMF preserves elapsed time, adjacent and overlapping same-key notes and source-specific velocity', () => {
  const note = { pitchMidi: 60, onsetSeconds: 0.25, offsetSeconds: 1, estimatedStrength: 0.5, estimatedVelocity: 91 };
  const notes = [note, { ...note, onsetSeconds: 0.4, offsetSeconds: 0.7 }, { ...note, onsetSeconds: 1, offsetSeconds: 1.2 }];
  for (const [engine, velocity] of [['basic-pitch', 64], ['magenta', 91]]) {
    const track = decode(notes, engine);
    const secondsPerTick = track[0].microsecondsPerBeat / 1e6 / ticksPerBeat;
    assert.equal(track[1].numerator, 3);
    const musical = track.filter(e => ['noteOn', 'noteOff'].includes(e.type));
    assert.deepEqual(musical.map(e => e.channel), [0, 1, 1, 0, 0, 0]);
    assert.deepEqual(musical.map(e => e.type), ['noteOn', 'noteOn', 'noteOff', 'noteOff', 'noteOn', 'noteOff']);
    for (const [i, seconds] of [0.25, 0.4, 0.7, 1, 1, 1.2].entries()) {
      assert(Math.abs(musical[i].tick * secondsPerTick - seconds) <= secondsPerTick / 2);
    }
    assert(musical.filter(e => e.type === 'noteOn').every(e => e.velocity === velocity));
  }
});

test('zero notes retains the entire silent take; invalid timing yields no MIDI', () => {
  const track = decode([], 'magenta');
  assert.equal(track.length, 3);
  assert.equal(track.at(-1).tick, Math.round(2e6 * ticksPerBeat / track[0].microsecondsPerBeat));
  assert.throws(() => performanceMidi({ ...timing, tempoBPM: 0, notes: [] }, 'magenta'));
  assert.throws(() => decode([{ pitchMidi: 60, onsetSeconds: 1, offsetSeconds: 3 }], 'basic-pitch'));
});

test('imported note events must lie within the piano keyboard', () => {
  for (const pitchMidi of [20, 109]) {
    assert.throws(() => decode([{ pitchMidi, onsetSeconds: 0, offsetSeconds: 1 }], 'basic-pitch'), /pitch/);
  }
  for (const pitchMidi of [21, 108]) {
    assert.equal(decode([{ pitchMidi, onsetSeconds: 0, offsetSeconds: 1 }], 'magenta')[2].noteNumber, pitchMidi);
  }
});

test('absent dynamics use audition velocity; malformed estimates are rejected before scaling', () => {
  const note = { pitchMidi: 60, onsetSeconds: 0, offsetSeconds: 1 };
  assert.equal(decode([note], 'basic-pitch')[2].velocity, 80);
  for (const estimatedStrength of [null, '0.5']) {
    assert.throws(() => decode([{ ...note, estimatedStrength }], 'basic-pitch'), /strength or velocity/);
  }
  for (const estimatedVelocity of [null, -1, 128]) {
    assert.throws(() => decode([{ ...note, estimatedVelocity }], 'magenta'), /strength or velocity/);
  }
  assert.throws(() => performanceMidi({ ...timing, tempoBPM: '90.5', notes: [] }, 'basic-pitch'), /tempo/);
});

test('original WAV decoding keeps sample zero and every float at the recorded rate', async () => {
  const samples = Float32Array.of(0, 0, 0.025, -1.02);
  const bytes = await captureWav(samples, 48000).arrayBuffer();
  assert.deepEqual(readCaptureWav(bytes), { samples, sampleRate: 48000 });
  assert.throws(() => readCaptureWav(bytes.slice(0, 36)));
});
