import { createWarmUpTimer } from "./timer.js";
import { createScreenAwake } from "./screen-awake.js";

// Mount only on activity entry. The existing host supplies its rotate overlay.
export function attachWarmUpTimer({
  document = globalThis.document, window = globalThis.window, overlay = null,
  now = () => window.performance.now(), onChange = () => {}, onComplete = () => {},
} = {}) {
  if (typeof onChange !== "function" || typeof onComplete !== "function") {
    throw new TypeError("Warm Up lifecycle callbacks must be functions");
  }
  let stopped = false;
  let pageVisible = true;
  let interval = null;
  let observer = null;
  const awake = createScreenAwake(window.navigator);
  const conditions = () => ({
    visible: pageVisible && document.visibilityState === "visible",
    obscured: overlay !== null && !overlay.hidden,
  });
  const listeners = [];

  function cleanup() {
    stopped = true;
    awake.dispose();
    if (interval !== null) window.clearInterval(interval);
    interval = null;
    for (const [target, event, handler] of listeners) target.removeEventListener(event, handler);
    observer?.disconnect();
  }

  const timer = createWarmUpTimer({
    now, ...conditions(), onChange(state) {
      awake.setActive(state.running);
      onChange(state);
    },
    onComplete(state) {
      cleanup();
      onComplete(state);
    },
  });

  function schedule() {
    if (stopped) return;
    if (!timer.snapshot().running) {
      if (interval !== null) window.clearInterval(interval);
      interval = null;
    } else if (interval === null) {
      interval = window.setInterval(() => { if (!stopped) timer.tick(); }, 250);
    }
  }

  function refresh() {
    if (stopped) return;
    timer.setConditions(conditions());
    schedule();
  }

  function listen(target, event, handler) {
    target.addEventListener(event, handler);
    listeners.push([target, event, handler]);
  }
  listen(document, "visibilitychange", refresh);
  listen(window, "resize", refresh);
  listen(window, "orientationchange", refresh);
  listen(window, "pagehide", () => { pageVisible = false; refresh(); });
  listen(window, "pageshow", () => { pageVisible = true; refresh(); });
  if (overlay) {
    observer = new window.MutationObserver(refresh);
    observer.observe(overlay, { attributes: true, attributeFilter: ["hidden"] });
  }
  schedule();

  return Object.freeze({
    snapshot: timer.snapshot,
    refresh,
    dispose() {
      cleanup();
      timer.dispose();
    },
  });
}
