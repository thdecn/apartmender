// Capture trims PCM to the count-in endpoint before inference, so event seconds
// retain that origin and initial silence. Musical-grid construction comes later.
export function noteEvents(notes, durationSeconds) {
  return normalizeNoteEvents(notes.filter(note => Number.isFinite(note.durationSeconds) && note.durationSeconds > 0)
    .map(note => ({ pitchMidi: note.pitchMidi, onsetSeconds: note.startTimeSeconds,
      offsetSeconds: note.startTimeSeconds + note.durationSeconds, estimatedStrength: note.amplitude,
      strengthSource: 'basic-pitch' })), durationSeconds);
}

export function magentaNoteEvents(sequence, durationSeconds) {
  return normalizeNoteEvents(sequence.notes.map(note => ({ pitchMidi: note.pitch,
    onsetSeconds: note.startTime, offsetSeconds: note.endTime,
    ...(note.velocity === undefined ? {} : { estimatedVelocity: note.velocity,
      velocitySource: 'magenta-onsets-and-frames' }) })), durationSeconds);
}

export function isPianoPitch(pitch) {
  return Number.isInteger(pitch) && pitch >= 21 && pitch <= 108;
}

export function hasValidDynamics({ estimatedStrength, estimatedVelocity }) {
  return (estimatedStrength === undefined || Number.isFinite(estimatedStrength))
    && (estimatedVelocity === undefined || (Number.isFinite(estimatedVelocity)
      && estimatedVelocity >= 0 && estimatedVelocity <= 127));
}

export function normalizeNoteEvents(notes, durationSeconds) {
  if (!Array.isArray(notes) || !Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new Error('Invalid note-event input.');
  return notes.filter(note => note && isPianoPitch(note.pitchMidi)
    && Number.isFinite(note.onsetSeconds) && Number.isFinite(note.offsetSeconds)
    && note.offsetSeconds > note.onsetSeconds
    && hasValidDynamics(note))
    .map(note => ({ pitchMidi: note.pitchMidi, onsetSeconds: Math.max(0, note.onsetSeconds),
      offsetSeconds: Math.min(durationSeconds, note.offsetSeconds),
      ...(note.estimatedStrength === undefined ? {} : { estimatedStrength: note.estimatedStrength,
        ...(typeof note.strengthSource === 'string' ? { strengthSource: note.strengthSource } : {}) }),
      ...(note.estimatedVelocity === undefined ? {} : { estimatedVelocity: note.estimatedVelocity,
        ...(typeof note.velocitySource === 'string' ? { velocitySource: note.velocitySource } : {}) }) }))
    .filter(note => note.offsetSeconds > note.onsetSeconds)
    .sort((a, b) => a.onsetSeconds - b.onsetSeconds || a.pitchMidi - b.pitchMidi);
}
