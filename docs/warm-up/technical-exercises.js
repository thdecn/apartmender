import { attachCardSwipes } from "../card-swipes.js";
import { getWarmUpActivity, TECHNICAL_CATEGORIES, warmUpLaunch } from "./library.js";
import { attachWarmUpTimer } from "./timer-lifecycle.js";
import { createWarmUpCompletion } from "./completion.js";

const SCORE_BASE = new URL("./mozart-k545-1-allegro/", import.meta.url);
const ROTATE_QUERY = "(orientation: portrait) and (hover: none) and (pointer: coarse)";

// Inactive until an accepted entry host supplies selection and Home/session policy.
export function createTechnicalExercises({ root, activityId, origin, onHome }) {
  const launch = warmUpLaunch(activityId, origin);
  const activity = getWarmUpActivity(launch.activityId);
  if (activity.branch !== "technical") throw new RangeError("Technical Exercises requires a Mozart passage");
  if (!root?.ownerDocument?.defaultView || typeof onHome !== "function") {
    throw new TypeError("Technical Exercises requires a browser root and Home callback");
  }
  const document = root.ownerDocument;
  const window = document.defaultView;
  const category = TECHNICAL_CATEGORIES.find((item) => item.id === activity.category);
  let disposed = false, finished = false, completion = null;
  let index = 0, generation = 0, loadState = "loading", mapPromise = null, fitView = null;
  const abort = new window.AbortController();
  const shell = element("div", "warm-up-technical-host");
  const screen = element("section", "screen practice warm-up-technical");
  const header = element("header", "practice-top");
  const home = button("Home", "text-btn", () => { if (!completion) leave(); });
  const title = element("h1", "piece-title", `${activity.pieceLabel} · ${category.label}`);
  title.tabIndex = -1;
  title.append(element("span", "warm-up-range", activity.sectionLabel));
  const meta = element("div", "practice-meta");
  const remaining = element("span", "practice-timer");
  remaining.setAttribute("role", "timer");
  remaining.setAttribute("aria-live", "off");
  const navigation = element("nav", "card-nav");
  navigation.setAttribute("aria-label", "Measure navigation");
  const previous = button("‹", "card-nav-btn", () => move(-1));
  previous.setAttribute("aria-label", "Previous measure");
  const measure = element("span", "card-meta");
  const next = button("›", "card-nav-btn", () => move(1));
  next.setAttribute("aria-label", "Next measure");
  navigation.append(previous, measure, next);
  meta.append(remaining, navigation);
  header.append(home, title, meta);
  const stage = element("div", "stage");
  const frame = element("figure", "card-frame");
  const status = element("div", "warm-up-card-status");
  const message = element("p", "");
  message.setAttribute("role", "status");
  const retry = button("Retry card", "warm-up-retry", () => loadCard());
  // A retry is a button action, not the beginning of a captured card swipe.
  retry.addEventListener("pointerdown", (event) => event.stopPropagation());
  status.append(message, retry);
  frame.append(status);
  stage.append(frame);
  const credit = element("a", "warm-up-credit", "Score: Alejandro Sierra · CC BY-SA 3.0");
  credit.href = new URL("LICENSE-AND-ATTRIBUTION.md", SCORE_BASE).href;
  credit.target = "_blank";
  credit.rel = "noopener";
  screen.append(header, stage, credit);
  const overlay = element("div", "rotate-hint");
  overlay.append(element("p", "", "Rotate your phone to landscape"));
  shell.append(screen, overlay);
  root.replaceChildren(shell);
  const media = window.matchMedia(ROTATE_QUERY);
  function rotate() { if (!disposed && !finished) overlay.hidden = !media.matches; }
  rotate();
  window.addEventListener("resize", rotate);
  window.addEventListener("orientationchange", rotate);
  media.addEventListener("change", rotate);
  const sizeObserver = new window.ResizeObserver(() => { if (!disposed && !finished) fitView?.(); });
  sizeObserver.observe(frame);
  const swipes = attachCardSwipes({ frame, onMove: move });
  const timer = attachWarmUpTimer({ document, window, overlay,
    onChange(state) { if (!disposed) remaining.textContent = state.text; },
    onComplete() {
      finished = true;
      generation++;
      swipes.dispose();
      sizeObserver.disconnect();
      stopRotation();
      previous.disabled = next.disabled = true;
      if (loadState !== "ready") {
        // A terminal error needs the same portrait-safe exit as completion.
        const errorScreen = element("section", "screen home warm-up-unavailable");
        const heading = element("h1", "", "Warm up unavailable");
        heading.tabIndex = -1;
        const explanation = element("p", "", "Score card unavailable when the countdown ended. Return Home to try again.");
        explanation.setAttribute("role", "alert");
        const exit = element("div", "piece-list");
        home.className = "piece-btn";
        exit.append(home);
        errorScreen.append(heading, explanation, exit);
        shell.replaceChildren(errorScreen);
        heading.focus();
        return;
      }
      home.disabled = true;
      shell.remove();
      completion = createWarmUpCompletion({ root, origin: launch.origin, onHome: leave });
    },
  });
  loadCard();
  title.focus();

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(label, className, action) {
    const node = element("button", className, label);
    node.type = "button";
    node.addEventListener("click", () => { if (!disposed) action(); });
    return node;
  }
  function stopRotation() {
    overlay.hidden = true;
    window.removeEventListener("resize", rotate);
    window.removeEventListener("orientationchange", rotate);
    media.removeEventListener("change", rotate);
  }
  function showError(text = "Score card could not be loaded.") {
    loadState = "error";
    frame.setAttribute("aria-busy", "false");
    status.hidden = false;
    message.setAttribute("role", "alert");
    message.textContent = text;
    retry.hidden = false;
  }
  async function cards() {
    if (!mapPromise) {
      mapPromise = Promise.all(["measure-map.json", "display-bounds.json"].map(async (file) => {
        const response = await window.fetch(new URL(file, SCORE_BASE), { signal: abort.signal });
        if (!response.ok) throw new Error("Score map unavailable");
        return response.json();
      })).then(([map, display]) => {
          if (map.formatVersion !== 1 || map.piece !== activity.pieceSlug || !Array.isArray(map.cards)
              || display.formatVersion !== 1 || display.piece !== map.piece || !Array.isArray(display.cards)) {
            throw new Error("Invalid score map");
          }
          return activity.measures.map((number) => {
            const matches = map.cards.filter((card) => card.measure === number);
            const card = matches[0];
            if (matches.length !== 1 || card.image !== `m${String(number).padStart(2, "0")}.png`
                || card.landingMeasure !== number + 1) throw new Error("Invalid score card");
            const views = display.cards.filter((entry) => entry.measure === number);
            const view = views[0];
            if (views.length !== 1 || view.sha256 !== card.sha256 || !Array.isArray(view.box)
                || view.box.length !== 4 || ![view.width, view.height, ...view.box].every(Number.isInteger)
                || view.box[0] < 0 || view.box[1] < 0 || view.box[2] <= 0 || view.box[3] <= 0
                || view.box[0] + view.box[2] > view.width || view.box[1] + view.box[3] > view.height) {
              throw new Error("Invalid score viewport");
            }
            return { ...card, view };
          });
        }).catch((error) => { mapPromise = null; throw error; });
    }
    return mapPromise;
  }
  async function loadCard() {
    if (disposed || finished) return;
    const request = ++generation;
    const selected = index;
    loadState = "loading";
    fitView = null;
    frame.querySelector(".warm-up-ink")?.remove();
    frame.removeAttribute("data-measure");
    frame.setAttribute("aria-busy", "true");
    measure.textContent = `Bar ${activity.measures[selected]}`;
    previous.disabled = selected === 0;
    next.disabled = selected === activity.measures.length - 1;
    status.hidden = false;
    message.setAttribute("role", "status");
    message.textContent = "Loading score card…";
    retry.hidden = true;
    const current = () => !disposed && !finished && request === generation;
    try {
      const card = (await cards())[selected];
      if (!current()) return;
      const image = element("img", "");
      image.alt = `${activity.pieceLabel}, both staves, bar ${card.measure}, landing on bar ${card.landingMeasure}`;
      image.draggable = false;
      image.onload = () => {
        if (!current()) return;
        if (image.naturalWidth !== card.view.width || image.naturalHeight !== card.view.height) {
          showError(); return;
        }
        const viewport = element("div", "warm-up-ink");
        viewport.append(image);
        const [x, y, width, height] = card.view.box;
        fitView = () => {
          const availableWidth = frame.clientWidth - 16, availableHeight = frame.clientHeight - 16;
          if (availableWidth <= 0 || availableHeight <= 0) return;
          const scale = Math.min(availableWidth / width, availableHeight / height);
          Object.assign(viewport.style, { width: `${width * scale}px`, height: `${height * scale}px`,
            left: `${(frame.clientWidth - width * scale) / 2}px`, top: `${(frame.clientHeight - height * scale) / 2}px` });
          Object.assign(image.style, { width: `${card.view.width * scale}px`, height: `${card.view.height * scale}px`,
            left: `${-x * scale}px`, top: `${-y * scale}px` });
        };
        loadState = "ready";
        frame.dataset.measure = String(card.measure);
        frame.setAttribute("aria-busy", "false");
        status.hidden = true;
        frame.append(viewport);
        fitView();
      };
      image.onerror = () => { if (current()) showError(); };
      image.src = new URL(card.image, SCORE_BASE).href;
    } catch { if (current()) showError(); }
  }
  function move(direction) {
    if (disposed || finished) return;
    const selected = Math.max(0, Math.min(activity.measures.length - 1, index + direction));
    if (selected === index) return;
    index = selected;
    loadCard();
  }
  function leave() {
    if (disposed) return;
    dispose();
    onHome(launch.origin);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    generation++;
    abort.abort();
    timer.dispose();
    swipes.dispose();
    sizeObserver.disconnect();
    stopRotation();
    for (const node of screen.querySelectorAll("button")) node.disabled = true;
    shell.remove();
    completion?.dispose();
  }
  return Object.freeze({ dispose });
}
