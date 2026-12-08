import { createPiano } from '../../docs/ear-training/piano.js';
import { createTransport } from '../../docs/ear-training/playback.js';
export { cadenceEvents, planPlayback } from '../../docs/ear-training/playback.js';

// Import is silent: context, sample fetch and resume all begin on explicit play.
export function createPianoTransport({ onState } = {}) {
  const transport = createTransport({ createPiano, onState, createContext() {
    const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Audio) throw Error('Piano playback is unavailable in this browser');
    return new Audio();
  } });
  const hide = () => { if (document.hidden) transport.stop(); };
  const stop = () => transport.stop();
  document.addEventListener('visibilitychange', hide);
  window.addEventListener('pagehide', stop);
  return Object.freeze({ play: transport.play, stop, dispose() {
    document.removeEventListener('visibilitychange', hide);
    window.removeEventListener('pagehide', stop);
    transport.dispose();
  } });
}
