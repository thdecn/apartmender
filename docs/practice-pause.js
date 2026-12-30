const PAUSE_LIMIT_MS = 24 * 60 * 60 * 1000;
export const pauseRemaining = (pausedAt, instant) => PAUSE_LIMIT_MS - (instant - pausedAt);

// Only expiry and forced recovery backdate a paused visit. Tapping Home
// during a short pause ends it now without adding to its duration.
export function manualHomeEnd(checkpoint, now = Date.now()) {
  return checkpoint?.pausedAt != null && pauseRemaining(checkpoint.pausedAt, now) <= 0
    ? checkpoint.lastActiveAt : now;
}

// Both cached hosts and cached recorders exchange this legacy option.
export const manualRetryUnavailable = policy => policy.closedSheet === true;

export function interruptionReason(departing = false) {
  if (departing) return "departure";
  return document.visibilityState === "visible" ? "portrait" : "hidden";
}

export function timingCheckpoint(elapsed, {lastActiveAt, pausedAt = lastActiveAt, reason}) {
  return Object.freeze({elapsed, lastActiveAt, pausedAt, reason});
}

export async function retryOnce(write) {
  try { return await write(); }
  catch { return write(); }
}

export function writeCheckpoint(lifecycle, checkpoint) {
  const save = () => lifecycle.pause(checkpoint.elapsed, checkpoint);
  // A rating checkpoint must still fail closed during an access check.
  return checkpoint.pausedAt === null ? save() : retryOnce(save);
}

// Both hosts decide eligibility before awaiting the checkpoint. Older Student
// entries ignore the eligibility argument and sample time again. Clear only
// the pause flag if the write crossed the cutoff, preserving the active end.
export function resumeCheckpoint(lifecycle, eligibleAt, {elapsed, lastActiveAt, pausedAt}) {
  return retryOnce(async () => {
    if (pauseRemaining(pausedAt, eligibleAt) > 0 && pauseRemaining(pausedAt, Date.now()) <= 0) {
      await lifecycle.pause(elapsed, {lastActiveAt, pausedAt: null});
    }
    return lifecycle.resume(eligibleAt);
  });
}
