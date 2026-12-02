import { SLOW_ACTIVITIES, TECHNICAL_CATEGORIES, validateWarmUpOrigin, warmUpLaunch } from "./library.js";

// Inactive until an entry host mounts it. No routes, timers or private reads.
export function createWarmUpChooser({ root, origin, onActivity, onHome }) {
  validateWarmUpOrigin(origin);
  if (!root?.ownerDocument || typeof onActivity !== "function" || typeof onHome !== "function") {
    throw new TypeError("Warm Up chooser requires a root and activity/Home callbacks");
  }
  const document = root.ownerDocument;
  let disposed = false;
  let leaving = false;
  let screen;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label, action) {
    const node = element("button", "piece-btn", label);
    node.type = "button";
    node.addEventListener("click", () => {
      if (!disposed && !leaving) action();
    });
    return node;
  }

  function leave(callback, value) {
    leaving = true;
    for (const node of screen.querySelectorAll("button")) node.disabled = true;
    callback(value);
  }

  function choose(item) {
    leave(onActivity, warmUpLaunch(item.id, origin));
  }

  function render(view = "branches", selectedCategory = null) {
    if (disposed || leaving) return;
    screen = element("section", "screen home warm-up-chooser");
    const title = view === "branches" ? "Warm Up" : view === "slow" ? "Slow Practice"
      : selectedCategory?.label ?? "Technical Exercises";
    const heading = element("h1", "", title);
    heading.tabIndex = -1;
    screen.append(element("p", "brand", "Apartmender"), heading);
    const list = element("div", "piece-list");
    if (view === "branches") {
      list.append(button("Slow Practice", () => render("slow")),
        button("Technical Exercises", () => render("technical")));
    } else if (view === "technical" && !selectedCategory) {
      for (const category of TECHNICAL_CATEGORIES) {
        list.append(button(category.label, () => category.activities.length === 1
          ? choose(category.activities[0]) : render("technical", category)));
      }
    } else {
      const items = view === "slow" ? SLOW_ACTIVITIES : selectedCategory.activities;
      screen.append(element("p", "", items[0].pieceLabel));
      for (const item of items) list.append(button(item.sectionLabel, () => choose(item)));
    }
    const navigation = element("nav", "piece-list");
    navigation.setAttribute("aria-label", "Warm Up navigation");
    if (view !== "branches") navigation.append(button("Back", () => render(selectedCategory ? "technical" : "branches")));
    navigation.append(button("Home", () => leave(onHome, origin)));
    screen.append(list, navigation);
    if (view === "technical") {
      const credit = element("a", "warm-up-credit", "Score: Alejandro Sierra · CC BY-SA 3.0");
      credit.href = new URL("./mozart-k545-1-allegro/LICENSE-AND-ATTRIBUTION.md", import.meta.url).href;
      credit.target = "_blank";
      credit.rel = "noopener";
      screen.append(credit);
    }
    root.replaceChildren(screen);
    heading.focus();
  }

  render();
  return Object.freeze({
    dispose() {
      if (disposed) return;
      disposed = true;
      screen.remove();
    },
  });
}
