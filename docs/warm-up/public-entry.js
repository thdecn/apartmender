import { getWarmUpActivity, warmUpLaunch } from "./library.js";
import { createWarmUpChooser } from "./chooser.js";
import { createSlowPractice } from "./slow-practice.js";
import { createTechnicalExercises } from "./technical-exercises.js";

const CHOOSER_ROUTE = "#warm-up/public";

// The public route accepts only fixed IDs and a public origin, never a URL,
// stored account, Piece selection or elapsed time.
export function readPublicWarmUpRoute(hash) {
  if (hash === CHOOSER_ROUTE) return Object.freeze({ origin: "public", activityId: null });
  if (!hash.startsWith(`${CHOOSER_ROUTE}/`)) return null;
  try {
    return warmUpLaunch(hash.slice(CHOOSER_ROUTE.length + 1), "public");
  } catch {
    return null;
  }
}

export function mountPublicWarmUp({ home, pieceList, practice }) {
  const document = home.ownerDocument;
  const window = document.defaultView;
  // Create the host here so supported cached entry HTML needs no new markup.
  const root = document.createElement("main");
  root.id = "warm-up";
  root.hidden = true;
  home.after(root);
  let current = null;
  let disposed = false;
  const tile = document.createElement("button");
  tile.type = "button";
  tile.className = "piece-btn";
  tile.dataset.warmUp = "";
  tile.textContent = "Warm Up";
  tile.addEventListener("click", () => { if (!disposed) navigate(CHOOSER_ROUTE); });
  pieceList.prepend(tile);

  function navigate(hash) {
    // Replace instead of accumulating expired exercise visits in Back history.
    window.history.replaceState(null, "", window.location.pathname + window.location.search + hash);
    render();
  }

  function goHome() {
    if (disposed) return;
    navigate("");
    tile.focus();
  }

  function render() {
    if (disposed) return;
    const selection = readPublicWarmUpRoute(window.location.hash);
    const wasOpen = !root.hidden;
    current?.dispose();
    current = null;
    root.replaceChildren();
    root.hidden = !selection;
    if (!selection) {
      // Discard malformed Warm Up routes; never resolve them as Piece state.
      if (window.location.hash.startsWith("#warm-up")) {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      }
      if (wasOpen) home.hidden = false;
      return;
    }
    // Public Practice has no persistence/lifecycle write. Stop it before
    // replacing its presentation, including a direct hash navigation.
    void practice.stop();
    home.hidden = true;
    if (!selection.activityId) {
      current = createWarmUpChooser({ root, origin: "public", onHome: goHome,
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
    dispose() {
      if (disposed) return;
      disposed = true;
      current?.dispose();
      window.removeEventListener("hashchange", render);
      tile.remove();
      root.remove();
      home.hidden = false;
    },
  });
}
