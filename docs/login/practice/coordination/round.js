import { pauseExpired } from '../session-recorder.js?coordination=1';
import { describeGroup, exerciseVersion, finishesGroup, ranges, shuffled } from './progress.js?recall=1';

export const limitMs = 120_000;
// A second tap can land on the newly displayed prompt after a fast save.
const doubleTapMs = 350;

// load(scope) and apply(scope, operation) return authoritative snapshots.
// apply handles one action, including 'open', and deduplicates operation_id.
export async function openRound({student, store, signal, checkpoint, onExpire, completeSet, recallEnabled, wallTime = Date.now, now = () => performance.now(),
  timestamp = () => new Date().toISOString(), random = Math.random, id = () => crypto.randomUUID()}) {
  if (!student) throw new Error('Student context required');
  const scope = {student, exerciseVersion};
  signal.throwIfAborted();
  let progress = await store.load(scope);
  signal.throwIfAborted();
  const remaining = () => ranges.filter(range => !progress.groups[range.first].graduated);
  let bpm = progress.bpm, order = [], index = 0, phase = remaining().length ? 'setup' : 'complete';
  let elapsed = 0, prior = 0, since = null, browsing, pending, saving = false;
  let resumeRequestedAt;
  let pauseReason, pausedAt = null, interrupted = false, acceptAfter = -Infinity;
  const current = () => order[index] && describeGroup(progress, order[index]);
  const measuredElapsed = () => elapsed + (since === null ? 0 : Math.max(0, now() - since));
  const used = () => Math.min(limitMs, measuredElapsed());
  let lastActiveAt;
  function saveCheckpoint() {
    checkpoint?.(prior + elapsed, {lastActiveAt:lastActiveAt ?? pausedAt, pausedAt, reason:pauseReason});
  }
  function stop() {
    if (since === null) return;
    const measured = measuredElapsed();
    elapsed = Math.min(limitMs, measured);
    // A throttled callback may run on the next Practice Day.
    lastActiveAt = wallTime() - Math.floor(measured - elapsed);
    since = null;
    saveCheckpoint();
  }
  function expireIfDue() {
    if (pauseExpired(pausedAt, resumeRequestedAt ?? wallTime())) {
      phase = 'closed';
      pausedAt = null;
      onExpire?.();
    }
    return phase === 'closed';
  }
  const canResume = () => phase === 'paused' && !pending;
  let counted = false, recalling = false, afterRecall;
  function countGroup(resume, receipt) {
    if (recalling) afterRecall = resume;
    if (counted) return recalling;
    counted = true;
    recalling = Boolean(completeSet?.(() => {
      recalling = false;
      if (expireIfDue() || signal.aborted) return;
      if (!interrupted) {
        pausedAt = null;
        pauseReason = undefined;
        saveCheckpoint();
      }
      (afterRecall ?? resume)?.();
      afterRecall = undefined;
    }, receipt));
    if (recalling && pausedAt === null) {
      pausedAt = wallTime();
      pauseReason = 'recall';
      saveCheckpoint();
    }
    return recalling;
  }
  function tick() {
    if (expireIfDue()) return;
    if (phase === 'playing' && used() >= limitMs) { stop(); browsing = current().start; phase = 'final'; countGroup(); }
  }
  function showPrompt() {
    browsing = current().start;
    phase = interrupted ? 'paused' : 'playing';
    if (!interrupted) since = now();
  }
  function pause(reason = "interrupted") {
    resumeRequestedAt = undefined;
    if (order.length && !['complete','closed'].includes(phase) && pausedAt === null) {
      pausedAt = wallTime();
      pauseReason = reason;
    }
    if (!interrupted && pausedAt !== null && since === null) saveCheckpoint();
    interrupted = true;
    stop();
    tick();
    if (phase === 'playing') showPrompt();
    if (phase === 'final') phase = 'paused';
  }
  signal.addEventListener('abort', () => { stop(); tick(); phase = 'closed'; }, {once: true});

  // Keep the entire request, including the original attempt instant, until
  // acknowledged. A failed next-group open must never resubmit a rating.
  async function flush() {
    if (expireIfDue() || !pending || saving || signal.aborted) return;
    saving = true;
    try {
      while (pending && !signal.aborted) {
        const {operation, onApplied} = pending;
        const result = await store.apply(scope, operation, {creditOnAcceptance:pending.creditOnAcceptance});
        if (signal.aborted || expireIfDue()) return;
        pending = null;
        if (['rejected','reopen'].includes(result.outcome)) {
          phase = result.outcome;
          return;
        }
        progress = result;
        if (result.outcome === 'stale' || result.appliedRevision !== result.revision) {
          // A different device advanced. Require a fresh entry before rating.
          phase = 'changed';
          return;
        }
        onApplied(operation.operation_id);
      }
    } catch (error) {
      if (!signal.aborted) pause();
      throw error;
    } finally { saving = false; }
  }
  function enqueue(action, onApplied) {
    const setup = action === 'ready';
    const finalAttempt = phase === 'final' && action !== 'graduate';
    // Keep local completion metadata outside the RPC for lost-response replay.
    const completesSetBeforeTimeout = phase === 'playing' && finishesGroup(progress, order[index], action);
    pending = {onApplied:receipt => onApplied(receipt,completesSetBeforeTimeout),
      creditOnAcceptance:completesSetBeforeTimeout && recallEnabled?.(), operation: {
      expected_revision: progress.revision, operation_id: id(),
      performed_at: finalAttempt ? new Date(lastActiveAt).toISOString() : timestamp(),
      action, group_first: setup ? null : order[index].first, tempo: setup ? bpm : null,
    }};
  }
  function enter() {
    counted = false;
    elapsed = 0;
    if (!order[index]) { phase = 'complete'; return; }
    phase = 'opening';
    enqueue('open', showPrompt);
  }
  function advance(receipt) {
    // At timeout the group is already stopped for its final rating. An
    // earlier successful finish must hold the next open until recall ends.
    if (countGroup(() => {
      if (expireIfDue() || signal.aborted) return;
      nextGroup();
      void flush().catch(() => {}); // Retry save remains available.
    }, receipt)) {
      phase = 'recall';
      return;
    }
    nextGroup();
  }
  function nextGroup() {
    prior += elapsed;
    index++;
    enter();
  }
  function canRate() {
    return !recalling && !pending && (phase === 'playing' || phase === 'final') && now() >= acceptAfter;
  }
  return {
    snapshot() {
      tick();
      const active = used();
      return {phase, bpm, group: current(), index, count: order.length, browsing,
        elapsed: active, totalMs: prior + active, saving, retry: !!pending && !saving,
        canRate: canRate(), allGraduated: !remaining().length};
    },
    adjust(delta) {
      if (phase === 'setup' && !pending && [5, -5].includes(delta)) bpm = Math.max(5, bpm + delta);
    },
    ready() {
      if (phase !== 'setup' || pending) return;
      order = shuffled(remaining(), random);
      interrupted = false;
      enqueue('ready', enter);
      return flush();
    },
    browse(delta) {
      tick();
      if (phase !== 'playing' || pending) return;
      const {first, last} = current();
      browsing = Math.max(first, Math.min(last, browsing + delta));
    },
    pause,
    // Keep render ticks and the recorder on the same cutoff decision while
    // persistence is pending. A new interruption cancels this reservation.
    async authorizeResume(authorize) {
      resumeRequestedAt = wallTime();
      let approved = false;
      try {
        if (expireIfDue() || !canResume()) return false;
        approved = !authorize || await authorize(resumeRequestedAt);
        return approved;
      } finally {
        if (!approved) resumeRequestedAt = undefined;
      }
    },
    restorePause() {
      resumeRequestedAt = undefined;
      if (pausedAt !== null) saveCheckpoint();
    },
    resume() {
      if (expireIfDue()) return;
      if (canResume()) {
        resumeRequestedAt = undefined;
        pausedAt = null;
        pauseReason = undefined;
        interrupted = false;
        if (elapsed === limitMs) phase = 'final';
        else showPrompt();
      }
    },
    rate(action) {
      tick();
      if (!canRate() || !current().ratings.includes(action)) return;
      acceptAfter = now() + doubleTapMs;
      stop();
      // The clock may cross the deadline between tick() and stop(). Use
      // the frozen elapsed value for both the attempt and its set credit.
      tick();
      const final = phase === 'final';
      enqueue(action, (receipt, early) => {
        // Only a chaining or repair attempt can continue this visit.
        if (final || early) advance(receipt);
        else showPrompt();
      });
      return flush();
    },
    skipFinal() {
      tick();
      if (recalling || phase !== 'final' || pending) return;
      acceptAfter = now() + doubleTapMs;
      advance();
      return flush();
    },
    retry: flush,
  };
}
