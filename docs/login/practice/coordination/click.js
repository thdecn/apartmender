// Each start follows a user gesture. Closing a context also cancels its
// scheduled oscillator; a late resume must never revive a paused exercise.
export function createClick(onInterruption) {
  let context, interval;
  function stop() {
    clearInterval(interval);
    if (!context) return;
    const previous = context;
    context = null;
    previous.onstatechange = null;
    void previous.close().catch(() => {});
  }
  return {stop, async start(bpm) {
    stop();
    let current;
    try {
      current = new AudioContext();
      context = current;
      await current.resume();
      if (context !== current) return false;
      if (current.state !== 'running') throw new Error('Audio unavailable');
      current.onstatechange = () => {
        if (context === current && current.state !== 'running') onInterruption();
      };
      let next = current.currentTime;
      function tick() {
        if (current.currentTime + 0.1 < next) return;
        next = Math.max(next, current.currentTime);
        const tone = current.createOscillator(), gain = current.createGain();
        tone.frequency.value = 1000;
        gain.gain.setValueAtTime(0.12, next);
        gain.gain.exponentialRampToValueAtTime(0.001, next + 0.04);
        tone.connect(gain).connect(current.destination);
        tone.start(next);
        tone.stop(next + 0.05);
        next += 60 / bpm;
      }
      tick();
      interval = setInterval(tick, 40);
      return true;
    } catch {
      if (current === context) stop();
      return false;
    }
  }};
}
