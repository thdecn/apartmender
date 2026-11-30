import { validateWarmUpOrigin } from "./library.js";

// Shared by both activity branches; the entry host owns the actual Home route.
export function createWarmUpCompletion({ root, origin, onHome }) {
  validateWarmUpOrigin(origin);
  if (!root?.ownerDocument || typeof onHome !== "function") {
    throw new TypeError("Warm Up completion requires a root and Home callback");
  }
  const document = root.ownerDocument;
  let disposed = false;
  const screen = document.createElement("section");
  screen.className = "screen home warm-up-completion";
  const heading = document.createElement("h1");
  heading.textContent = "Warm up complete";
  heading.tabIndex = -1;
  const navigation = document.createElement("div");
  navigation.className = "piece-list";
  const home = document.createElement("button");
  home.type = "button";
  home.className = "piece-btn";
  home.textContent = "Home";
  home.addEventListener("click", () => {
    if (disposed) return;
    dispose();
    onHome(origin);
  });
  navigation.append(home);
  screen.append(heading, navigation);
  root.replaceChildren(screen);
  heading.focus();

  function dispose() {
    if (disposed) return;
    disposed = true;
    home.disabled = true;
    screen.remove();
  }
  return Object.freeze({ dispose });
}
