// The audio clock enforces the cutoff even when browser timers run late.
export function createClick(onInterruption) {
  let context, interval, bpm;
  const tones = new Set();
  function mute() {
    clearInterval(interval);
    interval = undefined;
    for (const tone of tones) tone.stop();
    tones.clear();
  }
  function stop() {
    mute();
    if (!context) return;
    const previous = context;
    context = null;
    previous.onstatechange = null;
    void previous.close().catch(() => {});
  }
  // Retain the gesture-authorized context during saves, cancelling queued beats.
  function play(remainingMs) {
    if (remainingMs <= 0) { mute(); return; }
    if (!context || context.state !== 'running' || interval !== undefined) return;
    const current = context;
    let next = current.currentTime;
    const cutoff = next + remainingMs / 1000;
    function tick() {
      if (current !== context || current.currentTime + 0.1 < next) return;
      next = Math.max(next, current.currentTime);
      if (next >= cutoff) return;
      const tone = current.createOscillator(), gain = current.createGain();
      tone.frequency.value = 1000;
      gain.gain.setValueAtTime(0.12, next);
      gain.gain.exponentialRampToValueAtTime(0.001, next + 0.04);
      tone.connect(gain).connect(current.destination);
      tones.add(tone);
      tone.onended = () => tones.delete(tone);
      tone.start(next);
      tone.stop(Math.min(cutoff, next + 0.05));
      next += 60 / bpm;
    }
    tick();
    interval = setInterval(tick, 40);
  }
  return {stop, play, async start(tempo) {
    stop();
    let current;
    try {
      bpm = tempo;
      current = new AudioContext();
      context = current;
      await current.resume();
      if (context !== current) return false;
      if (current.state !== 'running') throw new Error('Audio unavailable');
      current.onstatechange = () => {
        if (context === current && current.state !== 'running') onInterruption();
      };
      return true;
    } catch {
      if (current === context) stop();
      return false;
    }
  }};
}
