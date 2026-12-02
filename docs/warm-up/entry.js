import { getWarmUpActivity, warmUpLaunch, validateWarmUpOrigin } from "./library.js";
import { createWarmUpChooser } from "./chooser.js";
import { createSlowPractice } from "./slow-practice.js";
import { createTechnicalExercises } from "./technical-exercises.js";

// A route carries only a fixed activity and a validated launch origin.
export function readWarmUpRoute(hash, origin) {
  validateWarmUpOrigin(origin);
  const prefix = `#warm-up/${origin}`;
  if (hash === prefix) return Object.freeze({ origin, activityId: null });
  if (!hash.startsWith(`${prefix}/`)) return null;
  try { return warmUpLaunch(hash.slice(prefix.length + 1), origin); }
  catch { return null; }
}

export function mountWarmUpEntry({ origin, home, pieceList, enabled = true, beforeOpen = () => true }) {
  validateWarmUpOrigin(origin);
  const CHOOSER_ROUTE = `#warm-up/${origin}`;
  const document = home.ownerDocument;
  const window = document.defaultView;
  // Create the host here so supported cached entry HTML needs no new markup.
  const root = document.createElement("main");
  root.id = "warm-up";
  root.hidden = true;
  home.after(root);
  let current = null;
  let disposed = false;
  let generation = 0;
  const tile = document.createElement("button");
  tile.type = "button";
  tile.className = "piece-btn";
  tile.dataset.warmUp = "";
  tile.textContent = "Warm Up";
  tile.hidden = !enabled;
  tile.addEventListener("click", () => { if (!disposed) navigate(CHOOSER_ROUTE); });
  if (enabled) pieceList.prepend(tile);

  function navigate(hash) {
    // Replace instead of accumulating expired exercise visits in Back history.
    window.history.replaceState(null, "", window.location.pathname + window.location.search + hash);
    render();
  }

  function goHome() {
    if (disposed) return;
    navigate("");
    if (!tile.hidden) tile.focus();
    else home.querySelector("h1")?.focus();
  }

  async function render() {
    if (disposed) return;
    const selection = readWarmUpRoute(window.location.hash, origin);
    const request = ++generation;
    tile.disabled = false;
    const wasOpen = !root.hidden;
    current?.dispose();
    current = null;
    root.replaceChildren();
    root.hidden = true;
    if (!selection || !enabled) {
      // Discard malformed Warm Up routes; never resolve them as Piece state.
      if (window.location.hash.startsWith("#warm-up")) {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      }
      if (wasOpen) home.hidden = false;
      return;
    }
    if (wasOpen) home.hidden = false;
    tile.disabled = true;
    let allowed = false;
    try { allowed = await beforeOpen(); } catch { /* Entry fails closed. */ }
    if (disposed || request !== generation) return;
    tile.disabled = false;
    if (!allowed || !enabled) { goHome(); return; }
    root.hidden = false;
    home.hidden = true;
    if (!selection.activityId) {
      current = createWarmUpChooser({ root, origin, onHome: goHome,
        onActivity: ({ activityId }) => navigate(`${CHOOSER_ROUTE}/${activityId}`) });
    } else {
      const createActivity = getWarmUpActivity(selection.activityId).branch === "slow"
        ? createSlowPractice : createTechnicalExercises;
      current = createActivity({ root, ...selection, onHome: goHome });
    }
  }

  window.addEventListener("hashchange", render);
  render();
  return Object.freeze({
    setEnabled(value) {
      enabled = value === true;
      tile.hidden = !enabled;
      if (enabled) pieceList.prepend(tile); else tile.remove();
    },
    close() { if (!disposed) goHome(); },
    dispose() {
      if (disposed) return;
      const wasOpen = !root.hidden;
      disposed = true;
      generation++;
      current?.dispose();
      window.removeEventListener("hashchange", render);
      tile.remove();
      root.remove();
      if (wasOpen) home.hidden = false;
    },
  });
}
