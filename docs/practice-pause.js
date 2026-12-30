const PAUSE_LIMIT_MS = 24 * 60 * 60 * 1000;
export const pauseRemaining = (pausedAt, instant) => PAUSE_LIMIT_MS - (instant - pausedAt);

export async function retryOnce(write) {
  try { return await write(); }
  catch { return write(); }
}

// Both hosts decide eligibility before awaiting the checkpoint. Older Student
// entries ignore the eligibility argument and sample time again. Clear only
// the pause flag if the write crossed the cutoff, preserving the active end.
export function resumeCheckpoint(lifecycle, eligibleAt, {elapsed, lastActiveAt, pausedAt = lastActiveAt}) {
  return retryOnce(async () => {
    if (pauseRemaining(pausedAt, eligibleAt) > 0 && pauseRemaining(pausedAt, Date.now()) <= 0) {
      await lifecycle.pause(elapsed, {lastActiveAt, pausedAt: null});
    }
    return lifecycle.resume(eligibleAt);
  });
}
