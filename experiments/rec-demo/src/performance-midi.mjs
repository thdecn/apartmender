import { hasValidDynamics, isPianoPitch } from './events.mjs';
import { writeMidi } from 'midi-file';

export const ticksPerBeat = 960;
const melodicChannels = Array.from({ length: 16 }, (_, i) => i).filter(i => i !== 9);

export function midiTempo(tempoBPM) {
  const tempo = Math.round(60000000 / tempoBPM);
  if (!Number.isFinite(tempoBPM) || !Number.isInteger(tempo) || tempo < 1 || tempo > 0xffffff) {
    throw new Error('Enter a quarter-note tempo representable in a MIDI file.');
  }
  return tempo;
}

// Assign overlapping instances of one key to separate melodic channels so
// independent note-offs survive import. Quarter-note grid snapping is never used.
export function performanceMidi({ tempoBPM, meter, durationSeconds, notes }, engine) {
  const tempo = midiTempo(tempoBPM);
  if (![2, 3, 4].includes(meter?.beats) || meter.beatType !== 4
    || !Number.isFinite(durationSeconds) || durationSeconds <= 0 || !Array.isArray(notes)) {
    throw new Error('Missing or invalid performance timing or note list.');
  }
  const tick = seconds => Math.round(seconds * 1000000 * ticksPerBeat / tempo);
  const track = [
    { deltaTime: 0, type: 'setTempo', microsecondsPerBeat: tempo },
    { deltaTime: 0, type: 'timeSignature', numerator: meter.beats, denominator: 4, metronome: 24, thirtyseconds: 8 },
  ];
  const releases = new Map(), events = [];
  for (const note of [...notes].sort((a, b) => a.onsetSeconds - b.onsetSeconds)) {
    const { pitchMidi, onsetSeconds, offsetSeconds } = note;
    if (!isPianoPitch(pitchMidi)
      || !Number.isFinite(onsetSeconds) || !Number.isFinite(offsetSeconds)
      || onsetSeconds < 0 || offsetSeconds <= onsetSeconds || offsetSeconds > durationSeconds + 1e-8) {
      throw new Error('Invalid pitch or note bounds in the saved performance.');
    }
    const start = tick(onsetSeconds), end = Math.max(start + 1, tick(offsetSeconds));
    if (!releases.has(pitchMidi)) releases.set(pitchMidi, new Map());
    const channels = releases.get(pitchMidi);
    const channel = melodicChannels.find(id => (channels.get(id) ?? 0) <= start);
    if (channel === undefined) throw new Error('Too many overlapping instances of the same piano key for MIDI.');
    channels.set(channel, end);
    if (!hasValidDynamics(note)) throw new Error('Invalid note strength or velocity.');
    const estimate = engine === 'magenta' ? note.estimatedVelocity : note.estimatedStrength;
    const scaled = estimate === undefined ? 80 : estimate * (engine === 'magenta' ? 1 : 127);
    const velocity = Math.min(127, Math.max(1, Math.round(scaled)));
    events.push({ tick: start, type: 'noteOn', channel, noteNumber: pitchMidi, velocity },
      { tick: end, type: 'noteOff', channel, noteNumber: pitchMidi, velocity: 0 });
  }
  events.sort((a, b) => a.tick - b.tick || Number(a.type === 'noteOn') - Number(b.type === 'noteOn'));
  const lastTick = events.at(-1)?.tick ?? 0;
  events.push({ tick: Math.max(tick(durationSeconds), lastTick), type: 'endOfTrack' });
  let previous = 0;
  for (const { tick: absolute, ...event } of events) {
    const deltaTime = absolute - previous;
    if (!Number.isSafeInteger(absolute) || deltaTime > 0x0fffffff) throw new Error('Performance exceeds the MIDI time range.');
    track.push({ ...event, deltaTime });
    previous = absolute;
  }
  return Uint8Array.from(writeMidi({ header: { format: 0, ticksPerBeat }, tracks: [track] }));
}
