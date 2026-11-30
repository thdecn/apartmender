import { getWarmUpActivity, warmUpLaunch } from "./library.js";
import { attachWarmUpTimer } from "./timer-lifecycle.js";
import { createWarmUpCompletion } from "./completion.js";

// Inactive until an entry host supplies a validated selection and Home policy.
export function createSlowPractice({ root, activityId, origin, overlay = null, onHome }) {
  const launch = warmUpLaunch(activityId, origin);
  const activity = getWarmUpActivity(launch.activityId);
  if (activity.branch !== "slow") throw new RangeError("Slow Practice requires a Bach passage");
  if (!root?.ownerDocument?.defaultView || typeof onHome !== "function") {
    throw new TypeError("Slow Practice requires a browser root and Home callback");
  }
  const document = root.ownerDocument;
  let disposed = false;
  let completion = null;
  const screen = document.createElement("section");
  screen.className = "screen home warm-up-slow";
  const instruction = document.createElement("p");
  instruction.className = "warm-up-instruction";
  instruction.tabIndex = -1;
  const remaining = document.createElement("span");
  remaining.setAttribute("role", "timer");
  remaining.setAttribute("aria-live", "off");
  instruction.append(`Practice ${activity.pieceLabel}, ${activity.sectionLabel.toLowerCase()}, slowly for `, remaining);
  const navigation = document.createElement("div");
  navigation.className = "piece-list";
  const home = document.createElement("button");
  home.type = "button";
  home.className = "piece-btn";
  home.textContent = "Home";
  navigation.append(home);
  screen.append(instruction, navigation);
  root.replaceChildren(screen);
  instruction.focus();

  const timer = attachWarmUpTimer({ document, window: document.defaultView, overlay,
    onChange(state) { if (!disposed) remaining.textContent = state.text; },
    onComplete() {
      if (disposed) return;
      home.disabled = true;
      completion = createWarmUpCompletion({ root, origin: launch.origin, onHome: leave });
    },
  });
  home.addEventListener("click", () => { if (!completion) leave(); });

  function leave() {
    if (disposed) return;
    dispose();
    onHome(launch.origin);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    timer.dispose();
    home.disabled = true;
    completion?.dispose();
    screen.remove();
  }
  return Object.freeze({ dispose });
}
