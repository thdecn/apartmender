import { exerciseVersion, groups, initialGroup, preparePrompt, rate, shuffled } from './progress.js';

export const limitMs = 120_000;

// The host binds a store to the authenticated student and exercise version.
// save must atomically compare the revision and deduplicate the operation ID.
// The host disposes the round synchronously when account ownership changes.
export async function openRound({student, store, signal, practiceDay, now = () => performance.now(),
  random = Math.random, id = () => crypto.randomUUID()}) {
  if (!student || !signal || typeof practiceDay !== 'function') throw new Error('Student context required');
  const scope = {student, exerciseVersion};
  const loaded = await store.load(scope);
  signal.throwIfAborted();
  let revision = loaded.revision;
  let progress = loaded.progress ?? {bpm: 50, groups: Object.fromEntries(groups.map(b => [b[0], initialGroup(b)]))};
  let bpm = progress.bpm, order = [], index = 0, phase = 'setup';
  let elapsed = 0, prior = 0, since = null, browsing, pendingWrite, saving = false;
  const bounds = () => order[index];
  const entry = () => progress.groups[bounds()[0]];
  const start = () => entry().pending ?? entry().start;
  const used = () => Math.min(limitMs, elapsed + (since === null ? 0 : Math.max(0, now() - since)));
  function stop() { elapsed = used(); since = null; }
  function tick() {
    if (phase === 'playing' && used() >= limitMs) { stop(); browsing = start(); phase = 'final'; }
  }
  function enter() {
    elapsed = 0;
    if (!bounds()) { phase = 'complete'; return; }
    browsing = start();
    phase = 'playing';
    since = now();
  }
  // An interruption during a write must not restart time on acknowledgement.
  let interrupted = false;
  function pause() {
    interrupted = true;
    tick();
    if (phase === 'playing') { stop(); phase = 'paused'; browsing = start(); }
  }
  signal.addEventListener('abort', () => { stop(); phase = 'closed'; }, {once: true});
  async function flush() {
    if (!pendingWrite || saving) return;
    saving = true;
    const job = pendingWrite;
    try {
      revision = await store.save(scope, job.progress, revision, job.id);
      if (signal.aborted) return;
      progress = job.progress;
      pendingWrite = undefined;
      job.done();
      if (interrupted) pause();
    } finally { saving = false; }
  }
  function write(candidate, done) {
    pendingWrite = {progress: candidate, id: id(), done};
    return flush();
  }
  function next(candidate, offset) {
    const nextBounds = order[index + offset];
    if (nextBounds) preparePrompt(candidate.groups[nextBounds[0]], nextBounds, random);
  }
  return {
    snapshot() {
      tick();
      return {phase, bpm, bounds: bounds(), group: bounds() && structuredClone(entry()), index,
        count: order.length, browsing, elapsed: used(), totalMs: prior + used(), saving, retry: !!pendingWrite && !saving};
    },
    adjust(delta) {
      if (phase === 'setup' && !pendingWrite && [5, -5].includes(delta)) bpm = Math.max(5, bpm + delta);
    },
    ready() {
      if (phase !== 'setup' || pendingWrite) return;
      order = shuffled(groups.filter(b => !progress.groups[b[0]].graduated), random);
      const candidate = structuredClone(progress);
      candidate.bpm = bpm;
      next(candidate, 0);
      interrupted = false;
      return write(candidate, enter);
    },
    browse(delta) {
      tick();
      if (phase === 'playing' && !pendingWrite) browsing = Math.max(bounds()[0], Math.min(bounds()[1], browsing + delta));
    },
    pause,
    resume() {
      tick();
      if (phase === 'paused' && !pendingWrite) {
        interrupted = false; phase = 'playing'; browsing = start(); since = now();
      }
    },
    rate(rating) {
      tick();
      if (!['playing','final'].includes(phase) || pendingWrite) return;
      const candidate = structuredClone(progress);
      const finished = rate(candidate.groups[bounds()[0]], bounds(), rating, practiceDay());
      const advance = finished || phase === 'final';
      if (advance) next(candidate, 1);
      stop();
      return write(candidate, () => {
        if (advance) { prior += elapsed; index++; enter(); }
        else { browsing = start(); phase = 'playing'; since = now(); }
      });
    },
    skipFinal() {
      tick();
      if (phase !== 'final' || pendingWrite) return;
      const candidate = structuredClone(progress);
      next(candidate, 1);
      return write(candidate, () => { prior += elapsed; index++; enter(); });
    },
    retry() { if (!signal.aborted) return flush(); },
  };
}
