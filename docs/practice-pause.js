const PAUSE_LIMIT_MS = 24 * 60 * 60 * 1000;
export const pauseRemaining = (pausedAt, instant) => PAUSE_LIMIT_MS - (instant - pausedAt);
