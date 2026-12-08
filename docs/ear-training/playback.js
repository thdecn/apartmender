// Normalized sounding events only. The controller authorizes original/Check playback.
const freeze = notes => Object.freeze(notes.map(Object.freeze));

/** Brief I–V–I (i–V–i in minor), retaining the accepted spike's voicing. */
export function cadenceEvents(key, clef) {
  if (!key || !Number.isInteger(key.fifths) || Math.abs(key.fifths) > 2
    || !['major', 'minor'].includes(key.mode) || !['treble', 'bass'].includes(clef)) {
    throw new TypeError('Invalid cadence context');
  }
  const minor = key.mode === 'minor';
  const pc = (minor ? [7, 2, 9, 4, 11] : [10, 5, 0, 7, 2])[key.fifths + 2];
  let tonic = (clef === 'bass' ? 48 : 60) + pc;
  if (tonic > (clef === 'bass' ? 52 : 67)) tonic -= 12;
  return freeze([[0, minor ? 3 : 4, 7], [-5, -1, 2], [0, minor ? 3 : 4, 7]]
    .flatMap((chord, beat) => chord.map(interval => ({ midi: tonic + interval, beat, beats: .8 }))));
}

/** Copy before loading; rests are gaps, chords share a beat. Cadence is original-only. */
export function planPlayback(events, { bpm = 96, cadence = null } = {}) {
  if (!Number.isFinite(bpm) || bpm < 60 || bpm > 160
    || !Array.isArray(events) || !events.length || events.length > 64) {
    throw new TypeError('Invalid playback events or tempo');
  }
  const melody = Array.from(events, event => {
    if (!event || !Number.isInteger(event.midi) || event.midi < 24 || event.midi > 108
      || !Number.isFinite(event.beat) || event.beat < 0 || event.beat > 64
      || !Number.isFinite(event.beats) || event.beats <= 0 || event.beats > 16) {
      throw new TypeError('Invalid sounding event');
    }
    return { midi: event.midi, beat: event.beat + (cadence ? 3 : 0), beats: event.beats };
  });
  const intro = cadence ? cadenceEvents(cadence.key, cadence.clef) : [];
  return freeze([...intro, ...melody].map(event => ({ note: event.midi,
    offset: event.beat * 60 / bpm, duration: event.beats * 60 / bpm, velocity: 80 })));
}

/** One reusable instrument; stale async work never schedules or destroys a newer session. */
export function createTransport({ createContext, createPiano, onState = () => {} }) {
  let session = null, epoch = 0, disposed = false;
  function release(active) {
    active.piano?.dispose();
    void active.context.close().catch(() => {});
  }
  function stop() {
    if (disposed) return;
    epoch++;
    session?.piano.stop();
    onState({ phase: 'stopped' });
  }
  async function play(events, options) {
    if (disposed) return false;
    const notes = planPlayback(events, options);
    stop();
    const current = epoch;
    let active;
    try {
      if (!session) {
        active = { context: createContext(), piano: null };
        active.piano = createPiano(active.context);
        session = active;
        const loading = active;
        active.ready = Promise.resolve(active.piano.ready).then(() => true, error => {
          loading.loadError = error;
          // A shared load failure invalidates this instrument even after Stop.
          if (session === loading) { session = null; release(loading); }
          return false;
        });
      } else active = session;
      // Start resume in the gesture's call stack, before waiting for sample loading.
      const resumed = active.context.resume();
      onState({ phase: 'loading' });
      const [, loaded] = await Promise.all([resumed, active.ready]);
      if (!loaded) throw active.loadError;
      if (disposed || current !== epoch) return false;
      if (active.context.state !== 'running') throw Error('Audio is suspended; tap again');
      const start = active.context.currentTime + .08;
      for (const note of notes) active.piano.start({ note: note.note, velocity: note.velocity,
        time: start + note.offset, duration: note.duration });
      onState({ phase: 'scheduled', count: notes.length });
      return true;
    } catch (error) {
      if (active && ((session === active && current === epoch) || !active.piano)) {
        if (session === active) session = null;
        release(active);
      }
      if (!disposed && current === epoch) onState({ phase: 'error', message: error.message });
      return false;
    }
  }
  return Object.freeze({ play, stop, dispose() {
    if (disposed) return;
    stop(); disposed = true;
    if (session) release(session);
    session = null;
    onState({ phase: 'disposed' });
  } });
}
