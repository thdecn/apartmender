import { prepareMusicXMLForLocalParsing } from './local-score-xml.mjs';
import { parseMidi } from 'midi-file';
import { normalizeNoteEvents } from './events.mjs';

const fail = message => { throw new Error(`MIDI laboratory: ${message}`); };
const sameTempo = (a, b) => Math.abs(a - b) <= 0.0001;

function validateTiming({ tempoBPM, meter } = {}) {
  if (!Number.isFinite(tempoBPM) || tempoBPM <= 0 || ![2, 3, 4].includes(meter?.beats) || meter.beatType !== 4) {
    fail('provide a positive quarter-note tempo and constant 2/4, 3/4 or 4/4 meter.');
  }
}

// This subset accepts initial context before any score-time movement, without
// interpreting reference note durations, voices or backups as reconstruction hints.
function isAtScoreOrigin(element) {
  const measure = element.closest('measure');
  if (measure?.parentElement?.localName !== 'part' || measure !== measure.parentElement.firstElementChild) return false;
  let child = element;
  while (child.parentElement !== measure) child = child.parentElement;
  return ![...measure.children].slice(0, [...measure.children].indexOf(child))
    .some(previous => ['note', 'backup', 'forward'].includes(previous.localName));
}

// The browser parser is deliberately used only for timing; the DOM never
// becomes input to reconstruction. The original XML is returned separately.
export function readReferenceTiming(xml) {
  const doc = new DOMParser().parseFromString(prepareMusicXMLForLocalParsing(xml), 'application/xml');
  if (doc.querySelector('parsererror') || doc.documentElement.localName !== 'score-partwise') {
    fail('provide uncompressed, well-formed score-partwise MusicXML.');
  }
  const parts = [...doc.querySelectorAll('score-partwise > part')];
  const times = [...doc.querySelectorAll('attributes > time')];
  if (!parts.length || parts.some(part => !times.some(time => time.closest('part') === part && isAtScoreOrigin(time)))) {
    fail('MusicXML must declare meter at score zero in every part.');
  }
  const meters = times.map(time => {
    if (time.querySelectorAll('beats').length !== 1 || time.querySelectorAll('beat-type').length !== 1) {
      fail('additive or unspecified meters are unsupported.');
    }
    return { beats: Number(time.querySelector('beats').textContent), beatType: Number(time.querySelector('beat-type').textContent) };
  });
  const meter = meters[0];
  if (meters.some(other => other.beats !== meter.beats || other.beatType !== meter.beatType)) fail('meter changes are unsupported.');
  const sounds = [...doc.querySelectorAll('sound[tempo]')];
  const metronomes = [...doc.querySelectorAll('metronome')];
  const tempoElements = [...sounds, ...metronomes];
  for (const element of tempoElements) {
    const offsets = [...(element.closest('direction')?.children ?? []),
      ...(element.localName === 'sound' ? element.children : [])].filter(child => child.localName === 'offset');
    if (offsets.some(offset => !Number.isFinite(Number(offset.textContent)) || Number(offset.textContent) !== 0)) {
      fail('offset tempo declarations are unsupported; declare initial tempo at score zero.');
    }
  }
  if (!tempoElements.some(isAtScoreOrigin)) fail('MusicXML must declare initial tempo at score zero.');
  const tempos = sounds.map(sound => Number(sound.getAttribute('tempo')));
  for (const metronome of metronomes) {
    if (metronome.querySelector('beat-unit')?.textContent.trim() !== 'quarter' || metronome.querySelector('beat-unit-dot')) {
      if (!metronome.closest('direction')?.querySelector('sound[tempo]')) fail('use a quarter-note metronome or explicit sound tempo.');
    } else tempos.push(Number(metronome.querySelector('per-minute')?.textContent));
  }
  const tempoBPM = tempos[0];
  validateTiming({ tempoBPM, meter });
  if (tempos.some(tempo => !Number.isFinite(tempo) || !sameTempo(tempo, tempoBPM))) fail('conflicting tempos or tempo changes are unsupported.');
  return { tempoBPM, meter: { ...meter } };
}

// midi-file decodes event meaning; this preflight prevents its permissive byte
// readers from inventing bytes at EOF or overflowing a four-byte SMF VLQ.
function validateTrackEvents(bytes, start, end) {
  let cursor = start, runningStatus = 0;
  const byte = () => {
    if (cursor >= end) fail('truncated MIDI event.');
    return bytes[cursor++];
  };
  const variableLength = () => {
    let value = 0;
    for (let count = 0; count < 4; count++) {
      const next = byte();
      value = value * 128 + (next & 0x7f);
      if (!(next & 0x80)) return value;
    }
    fail('MIDI variable-length quantities must fit in four bytes.');
  };
  while (cursor < end) {
    variableLength(); // Delta time.
    let status = byte();
    if (status < 0x80) {
      if (!runningStatus) fail('MIDI running status has no preceding channel status.');
      cursor--; status = runningStatus;
    }
    if (status < 0xf0) {
      runningStatus = status;
      const count = [0xc0, 0xd0].includes(status & 0xf0) ? 1 : 2;
      for (let index = 0; index < count; index++) if (byte() >= 0x80) fail('invalid MIDI channel data byte.');
    } else {
      runningStatus = 0;
      let type;
      if (status === 0xff) {
        type = byte();
        if (type >= 0x80) fail('invalid MIDI metadata type.');
      } else if (![0xf0, 0xf7].includes(status)) fail('unsupported MIDI system event.');
      const length = variableLength();
      if (cursor + length > end) fail('truncated MIDI event payload.');
      // Avoid the decoder's bit-shift wraparound for oversized meter exponents.
      if (type === 0x58 && length >= 2 && bytes[cursor + 1] !== 2) fail('MIDI meter denominator must be four.');
      cursor += length;
    }
  }
}

function parseChecked(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 14) fail('invalid or truncated MIDI header.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = offset => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (tag(0) !== 'MThd' || view.getUint32(4) !== 6) fail('unsupported MIDI header.');
  const format = view.getUint16(8), count = view.getUint16(10), division = view.getUint16(12);
  if (![0, 1].includes(format) || !count || (format === 0 && count !== 1)) fail('only MIDI formats 0 and 1 are supported.');
  if (!division || division & 0x8000) fail('SMPTE timing is unsupported; use ticks per quarter note.');
  let cursor = 14;
  for (let track = 0; track < count; track++) {
    if (cursor + 8 > bytes.length || tag(cursor) !== 'MTrk') fail('missing MIDI track.');
    const length = view.getUint32(cursor + 4);
    cursor += 8 + length;
    if (!length || cursor > bytes.length) fail('truncated MIDI track.');
    validateTrackEvents(bytes, cursor - length, cursor);
  }
  if (cursor !== bytes.length) fail('unexpected bytes after MIDI tracks.');
  try { return parseMidi(bytes); }
  catch { fail('malformed MIDI events.'); }
}

export function decodeMidiEvents(bytes, timing, { scoreOriginTick = 0 } = {}) {
  validateTiming(timing);
  if (!Number.isSafeInteger(scoreOriginTick) || scoreOriginTick < 0) fail('score origin must be a nonnegative MIDI tick.');
  const midi = parseChecked(bytes), notes = [];
  const ticksPerQuarter = midi.header.ticksPerBeat;
  const tempos = midi.tracks.flat().filter(event => event.type === 'setTempo');
  const microsecondsPerQuarter = tempos[0]?.microsecondsPerBeat ?? 60000000 / timing.tempoBPM;
  if (tempos.some(event => !Number.isInteger(event.microsecondsPerBeat) || event.microsecondsPerBeat <= 0
    || event.microsecondsPerBeat !== microsecondsPerQuarter
    || Math.abs(event.microsecondsPerBeat - 60000000 / timing.tempoBPM) > 1)) {
    fail('MIDI tempo disagrees with the reference or changes during playback.');
  }
  const secondsPerTick = microsecondsPerQuarter / 1000000 / ticksPerQuarter;
  let endTick = 0, hasInitialTempo = false;
  for (const track of midi.tracks) {
    let tick = 0;
    const active = new Map();
    if (track.at(-1)?.type !== 'endOfTrack') fail('every track must end with an end-of-track event.');
    for (const [index, event] of track.entries()) {
      tick += event.deltaTime;
      if (!Number.isSafeInteger(event.deltaTime) || event.deltaTime < 0 || !Number.isSafeInteger(tick)) fail('invalid MIDI event timing.');
      if (event.type === 'setTempo' && tick === 0) hasInitialTempo = true;
      if (event.type === 'endOfTrack' && index !== track.length - 1) fail('events after end-of-track are unsupported.');
      if (event.type === 'timeSignature' && (event.numerator !== timing.meter.beats || event.denominator !== timing.meter.beatType)) {
        fail('MIDI meter disagrees with the reference or changes during playback.');
      }
      if (event.type === 'smpteOffset' || (event.type === 'pitchBend' && event.value !== 0)
        || (event.type === 'controller' && [64, 66, 69].includes(event.controllerType) && event.value >= 64)) {
        fail('SMPTE offsets, pitch bends and sustained-pedal playback are unsupported.');
      }
      if (!['noteOn', 'noteOff'].includes(event.type)) continue;
      if (!Number.isInteger(event.channel) || event.channel < 0 || event.channel > 15 || event.channel === 9
        || !Number.isInteger(event.noteNumber) || event.noteNumber < 21 || event.noteNumber > 108
        || !Number.isInteger(event.velocity) || event.velocity < 0 || event.velocity > 127) fail('invalid or non-piano MIDI note.');
      const key = `${event.channel}:${event.noteNumber}`;
      const queue = active.get(key) ?? [];
      if (event.type === 'noteOn') {
        queue.push({ tick, velocity: event.velocity }); active.set(key, queue);
      } else {
        const attack = queue.shift();
        if (!attack || attack.tick < scoreOriginTick || tick <= attack.tick) fail('unmatched, zero-length or pre-origin MIDI note.');
        notes.push({ pitchMidi: event.noteNumber, onsetSeconds: (attack.tick - scoreOriginTick) * secondsPerTick,
          offsetSeconds: (tick - scoreOriginTick) * secondsPerTick, estimatedVelocity: attack.velocity, velocitySource: 'midi' });
      }
    }
    if ([...active.values()].some(queue => queue.length)) fail('MIDI contains notes without releases.');
    endTick = Math.max(endTick, tick);
  }
  if (tempos.length && !hasInitialTempo && microsecondsPerQuarter !== 500000) {
    fail('a non-default MIDI tempo must be declared at tick zero; an initial tempo change is unsupported.');
  }
  const durationSeconds = (endTick - scoreOriginTick) * secondsPerTick;
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) fail('MIDI must retain a positive timeline duration, including silence.');
  return { schemaVersion: 1, timeUnit: 'seconds', timeOrigin: 'score-start', durationSeconds,
    tempoBPM: timing.tempoBPM, meter: { ...timing.meter },
    alignment: { scoreOriginTick, ticksPerQuarter, policy: 'Declared MIDI tick is score zero; leading silence is retained.' },
    notes: normalizeNoteEvents(notes, durationSeconds) };
}

export async function importMidiPair({ midiFile, musicXMLFile, scoreOriginTick = 0 }) {
  if (!(midiFile instanceof Blob) || !(musicXMLFile instanceof Blob)) fail('select a MIDI file and its reference MusicXML file.');
  const [midiBytes, xmlBytes] = await Promise.all([midiFile.arrayBuffer(), musicXMLFile.arrayBuffer()]);
  let referenceMusicXML;
  try { referenceMusicXML = new TextDecoder('utf-8', { fatal: true }).decode(xmlBytes); }
  catch { fail('reference MusicXML must be uncompressed UTF-8.'); }
  const timing = readReferenceTiming(referenceMusicXML);
  return { sources: { midi: midiFile, musicXML: musicXMLFile }, referenceMusicXML,
    handoff: decodeMidiEvents(new Uint8Array(midiBytes), timing, { scoreOriginTick }) };
}
