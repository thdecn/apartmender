import { plan } from './model.mjs';

// Own one reusable instrument; invalidate asynchronous work before every action.
export function createTransport({ createContext, createPiano, onState = () => {}, cadenceTonic = 48 }) {
  let context = null, piano = null, ready = null, epoch = 0, disposed = false, wanted = false;
  function stop() { if (disposed) return; wanted = false; epoch++; piano?.stop(); onState({ phase: 'stopped' }); }
  async function play(pitches, bpm, cadence, harmony = {}) {
    if (disposed) return false;
    const notes = plan([...pitches], bpm, cadence, harmony.tonic ?? cadenceTonic, harmony.mode ?? 'major'); // snapshot before any await
    stop(); wanted = true; const current = epoch;
    try {
      if (!context) { context = createContext(); piano = createPiano(context); ready = piano.ready; }
      const resumed = context.resume(); // initiated inside the actual tap, before sample-loading awaits
      onState({ phase: 'loading' });
      await Promise.all([resumed, ready]);
      if (disposed || current !== epoch) return false;
      if (context.state !== 'running') throw Error('Audio is suspended; tap Replay or Check again');
      const start = context.currentTime + .08;
      for (const note of notes) piano.start({ note: note.note, velocity: note.velocity, time: start + note.offset, duration: note.duration });
      onState({ phase: 'scheduled', count: notes.length, bpm, cadence });
      return true;
    } catch (error) {
      if (!disposed && (current === epoch || !wanted)) {
        piano?.dispose(); piano = null; ready = null;
        if (context) void context.close().catch(() => {}); context = null;
        if (current === epoch) onState({ phase: 'error', message: error.message });
      }
      return false;
    }
  }
  return Object.freeze({ play, stop, dispose() {
    if (disposed) return;
    stop(); disposed = true; piano?.dispose();
    if (context) void context.close().catch(() => {});
    onState({ phase: 'disposed' });
  } });
}
