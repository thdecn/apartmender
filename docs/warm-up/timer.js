export const WARM_UP_DURATION_MS = 300_000;

export function formatWarmUpTime(remainingMs) {
  const seconds = Math.ceil(Math.max(0, remainingMs) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

// Lifecycle inputs only: no manual start, pause, resume, reset or persistence.
export function createWarmUpTimer({
  now = () => performance.now(), visible = true, obscured = false,
  onChange = () => {}, onComplete = () => {},
} = {}) {
  if (typeof visible !== "boolean" || typeof obscured !== "boolean"
      || typeof onChange !== "function" || typeof onComplete !== "function") {
    throw new TypeError("Warm Up timing requires boolean conditions and callbacks");
  }
  let remainingMs = WARM_UP_DURATION_MS;
  let status = "active";
  let lastTime = now();
  if (!Number.isFinite(lastTime)) throw new TypeError("Warm Up clock must be finite");

  function snapshot() {
    return Object.freeze({ status, remainingMs, text: formatWarmUpTime(remainingMs),
      running: status === "active" && visible && !obscured });
  }

  function advance() {
    const current = now();
    if (!Number.isFinite(current)) throw new TypeError("Warm Up clock must be finite");
    const at = Math.max(current, lastTime);
    if (visible && !obscured) remainingMs = Math.max(0, remainingMs - (at - lastTime));
    lastTime = at;
    if (remainingMs === 0) status = "complete";
  }

  function publish() {
    const state = snapshot();
    onChange(state);
    if (state.status === "complete" && status !== "disposed") onComplete(state);
    return state;
  }

  const controller = Object.freeze({
    snapshot,
    tick() {
      if (status !== "active") return snapshot();
      advance();
      return publish();
    },
    setConditions(conditions) {
      if (typeof conditions?.visible !== "boolean" || typeof conditions?.obscured !== "boolean") {
        throw new TypeError("Warm Up lifecycle conditions must be booleans");
      }
      if (status !== "active") return snapshot();
      advance();
      visible = conditions.visible;
      obscured = conditions.obscured;
      return publish();
    },
    dispose() {
      if (status === "disposed") return;
      if (status === "active") advance();
      status = "disposed";
    },
  });
  onChange(snapshot());
  return controller;
}
