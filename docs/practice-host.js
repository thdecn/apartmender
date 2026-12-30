import { createPracticeFlow } from "./practice-flow.js?passages=1&focus=1";
import { mountPracticeScreen } from "./practice-screen.js";
import { attachCardSwipes } from "./card-swipes.js";

const PRACTICE_MODE_STORAGE_KEY = "apartmender.practice-mode";

// Both public and Student Practice use this presentation host. Each route
// supplies its available Pieces; this module has no Auth or backend dependency.
const homeEl = document.getElementById("home");
const practiceEl = document.getElementById("practice");
mountPracticeScreen(practiceEl);
const pieceListEl = document.getElementById("piece-list");
const pieceTitleEl = document.getElementById("piece-title");
const cardMetaEl = document.getElementById("card-meta");
const practiceTimerEl = document.getElementById("practice-timer");
const practiceTimerValueEl = document.getElementById("practice-timer-value");
const previousCardBtn = document.getElementById("previous-card-btn");
const nextCardBtn = document.getElementById("next-card-btn");
const cardFrameEl = document.querySelector(".card-frame");
let cardImageEl = document.getElementById("card-image");
const counterEl = document.getElementById("counter");
const mistakeBtn = document.getElementById("mistake-btn");
const goodBtn = document.getElementById("good-btn");
const advanceBtn = document.getElementById("advance-btn");
const homeBtn = document.getElementById("home-btn");
const rotateHintEl = document.getElementById("rotate-hint");
const practiceModeInputs = document.querySelectorAll('input[name="practice-mode"]');

/** @type {{ id: string, label: string, cards: string[] }[]} */
let pieces = [];

/** @type {"normal" | "hard"} */
let practiceMode = readPracticeMode();

/** @type {{ id: string, label: string, cards: string[] } | null} */
let activePiece = null;
/** @type {ReturnType<typeof createPracticeFlow> | null} */
let practiceFlow = null;
let screenTouchStart = null;
let lastScreenTapAt = 0;
let timerInterval = null;
let drillCards;
/** @type {WakeLockSentinel | null} */
let wakeLock = null;
let lifecycle = null;
let opening = false;
let cardPresentation = null;

function readPracticeMode() {
  try {
    return localStorage.getItem(PRACTICE_MODE_STORAGE_KEY) === "hard" ? "hard" : "normal";
  } catch {
    return "normal";
  }
}

function savePracticeMode() {
  try {
    localStorage.setItem(PRACTICE_MODE_STORAGE_KEY, practiceMode);
  } catch {
    // Storage can be unavailable; keep the choice for this page session.
  }
}

function renderPracticeMode() {
  practiceModeInputs.forEach((input) => {
    input.checked = input.value === practiceMode;
  });
}

function currentElapsedPracticeMs() {
  return practiceFlow?.snapshot().elapsedPracticeMs ?? 0;
}

function renderPracticeTimer() {
  const remaining = practiceFlow?.snapshot().remainingMs;
  const totalSeconds = remaining === undefined ? Math.floor(currentElapsedPracticeMs() / 1000) : Math.ceil(remaining / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  practiceTimerValueEl.textContent = `${minutes}:${String(seconds).padStart(2, "0")}`;
  practiceTimerEl.setAttribute(
    "aria-label",
    `${remaining === undefined ? "Practice time" : "Time left on card"}: ${minutes} minutes, ${seconds} seconds`,
  );
}

function startPracticeTimer() {
  if (!practiceFlow || timerInterval !== null) return;
  practiceFlow.dispatch({ type: "timer-resumed" });
  renderPracticeTimer();
  if (activePiece.drill) scheduleCountdown();
  else timerInterval = window.setInterval(renderPracticeTimer, 1000);
}

// Resume at the next displayed second boundary, even after a fractional pause.
function scheduleCountdown() {
  const remaining = practiceFlow.snapshot().remainingMs;
  timerInterval = window.setTimeout(() => {
    if (!mayTimePractice()) {
      void updateActiveTiming();
      return;
    }
    if (practiceFlow.snapshot().remainingMs === 0) void onAdvance();
    else renderPracticeTimer();
    if (timerInterval !== null) scheduleCountdown();
  }, remaining === 0 ? 0 : remaining % 1000 || 1000);
}

function pausePracticeTimer() {
  if (!practiceFlow) return;
  practiceFlow.dispatch({ type: "timer-paused" });
  if (timerInterval !== null) {
    window.clearInterval(timerInterval);
    timerInterval = null;
  }
  renderPracticeTimer();
}

function resetPracticeTimer() {
  if (timerInterval !== null) {
    window.clearInterval(timerInterval);
    timerInterval = null;
  }
  practiceFlow?.dispatch({ type: "timer-paused" });
  practiceFlow = null;
  renderPracticeTimer();
}

function haptic(pattern) {
  if (typeof navigator.vibrate === "function") {
    navigator.vibrate(pattern);
  }
}

function flash(kind) {
  practiceEl.classList.remove("flash-mistake", "flash-good");
  // Force reflow so repeated taps retrigger the class effect.
  void practiceEl.offsetWidth;
  practiceEl.classList.add(kind);
  window.setTimeout(() => practiceEl.classList.remove(kind), 180);
}

async function requestWakeLock() {
  if (!("wakeLock" in navigator)) return;
  try {
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLock.addEventListener("release", () => {
      wakeLock = null;
    });
  } catch {
    // Permission or battery policies may deny; practice still works.
  }
}

async function releaseWakeLock() {
  if (!wakeLock) return;
  try {
    await wakeLock.release();
  } catch {
    // ignore
  } finally {
    wakeLock = null;
  }
}

function updateRotateHint() {
  const portraitPhone = window.matchMedia(
    "(orientation: portrait) and (hover: none) and (pointer: coarse)",
  ).matches;
  rotateHintEl.hidden = !(portraitPhone && !practiceEl.hidden);
}

function mayTimePractice() {
  return document.visibilityState === "visible" &&
    (!lifecycle || window.matchMedia("(orientation: landscape)").matches);
}

async function updateActiveTiming() {
  if (practiceEl.hidden || !practiceFlow) return;
  if (!mayTimePractice()) {
    if (timerInterval !== null) {
      pausePracticeTimer();
      await lifecycle?.pause?.(currentElapsedPracticeMs());
    }
  } else if (timerInterval === null) {
    if (lifecycle && !(await lifecycle.resume())) {
      await goHome({ finalized: true });
      return;
    }
    if (practiceEl.hidden || !practiceFlow) return;
    if (!mayTimePractice() || lifecycle?.canContinue?.() === false) {
      if (!mayTimePractice()) await lifecycle?.pause?.(currentElapsedPracticeMs());
      updateRotateHint();
      return;
    }
    startPracticeTimer();
    void requestWakeLock();
  }
  updateRotateHint();
}

function renderHome(otherEntries = []) {
  pieceListEl.replaceChildren(
    ...otherEntries,
    ...pieces.map((piece) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "piece-btn";
      btn.setAttribute('data-practice-piece', piece.id);
      btn.textContent = piece.slotLabel ?? piece.label;
      btn.addEventListener("click", () => startPiece(piece));
      return btn;
    }),
  );
}

function measureLabelForCard(file) {
  return file.match(/-m(\d+[a-z]?)(?:-|\.)/i)?.[1] ?? null;
}

function updateCardNavigation() {
  const state = practiceFlow?.snapshot();
  previousCardBtn.disabled = !state?.canBrowsePrevious;
  nextCardBtn.disabled = !state?.canBrowseNext;
}

let resetFit;
let displayed = true, displayGeneration = 0;

function canScore(state) {
  return Boolean(state && displayed && !state.isBrowsing);
}

function canAdvanceOrResume(state) {
  return state.canAdvance && (state.isBrowsing || displayed);
}

function updateControls() {
  const state = practiceFlow?.snapshot();
  if (!state) return;
  counterEl.textContent = String(state.streak);
  const scoreDisabled = !canScore(state);
  mistakeBtn.disabled = scoreDisabled;
  goodBtn.disabled = scoreDisabled;
  advanceBtn.textContent = state.isBrowsing ? "Resume" : "Advance";
  advanceBtn.disabled = !canAdvanceOrResume(state);
  if (activePiece?.drill) advanceBtn.textContent = `Auto · ${activePiece.drill.cardDurationMs / 60000} min`;
  if (activePiece) {
    const measureLabel = measureLabelForCard(state.currentCard);
    const position = `${state.currentCardIndex + 1} / ${(activePiece.passageCards ?? activePiece.cards).length}`;
    cardMetaEl.textContent = measureLabel ? `m. ${measureLabel} · ${position}` : position;
    cardMetaEl.setAttribute(
      "aria-label",
      measureLabel ? `Measure ${measureLabel}, card ${position}` : `Card ${position}`,
    );
  }
  updateCardNavigation();
}

function showCard() {
  if (!activePiece || !practiceFlow) return;
  const state = practiceFlow.snapshot();
  const file = state.currentCard;
  const generation = ++displayGeneration;
  displayed = !activePiece.instructionId;
  const onDisplay = ready => {
    if (generation !== displayGeneration || !practiceFlow || !activePiece?.instructionId) return;
    displayed = ready;
    updateControls();
  };
  resetFit?.();
  resetFit = null;
  const custom = cardPresentation?.supports(activePiece);
  cardImageEl.hidden = Boolean(custom);
  // Cached base CSS can override the native hidden attribute for card images.
  cardImageEl.style.display = custom ? 'none' : '';
  if (drillCards) {
    cardPresentation?.clear();
    const card = drillCards[state.currentCardIndex];
    cardImageEl.replaceWith(card.image);
    cardImageEl = card.image;
    resetFit = card.fit(cardFrameEl);
    onDisplay(true);
    return;
  }
  if (custom) {
    cardImageEl.removeAttribute('src');
    void cardPresentation.show({piece:activePiece,cardIndex:activePiece.cards.indexOf(file),container:cardFrameEl,onDisplay});
  } else {
    cardPresentation?.clear();
    cardImageEl.onload = () => onDisplay(true);
    cardImageEl.onerror = () => {
      onDisplay(false);
      if (activePiece?.instructionId) cardImageEl.alt = "Card unavailable. Return Home and reopen the slot to retry.";
    };
    cardImageEl.src = new URL(`./cards/${activePiece.id}/${file}`, import.meta.url).href;
    cardImageEl.alt = `${activePiece.label} card ${state.currentCardIndex + 1}`;
  }
  updateControls();
}

function navigatePlayableCard(direction) {
  if (!practiceFlow) return;
  const previousIndex = practiceFlow.snapshot().currentCardIndex;
  practiceFlow.dispatch({ type: "browse", direction });
  if (practiceFlow.snapshot().currentCardIndex === previousIndex) return;
  showCard();
  haptic(8);
}

async function startPiece(piece) {
  if (opening || !practiceEl.hidden) return;
  if (lifecycle && !mayTimePractice()) {
    lifecycle.onUnavailable?.("Rotate your device to landscape to open this Piece.");
    return;
  }
  opening = true;
  let preparedDrillCards;
  try {
    if ((piece.coordination || piece.material) && lifecycle) {
      // Cached Student entries still supply the original Orange-only callbacks.
      if (lifecycle.openSheet) await lifecycle.openSheet(piece);
      else if (piece.coordination) await lifecycle.coordination(piece);
      return;
    }
    // Fetch all three cards before starting the clock or opening a journal entry.
    if (piece.drill) {
      try {
        preparedDrillCards = await piece.drill.prepare(piece);
      } catch {
        lifecycle?.onUnavailable?.(piece.drill.unavailable);
        return;
      }
    }
    if (lifecycle && !(await lifecycle.open(piece))) return;
    if (lifecycle && (lifecycle.canContinue?.() === false || !mayTimePractice())) {
      await lifecycle.cancel?.();
      return;
    }
  } catch {
    lifecycle?.onUnavailable?.("Practice could not be saved. Please try again.");
    return;
  } finally {
    opening = false;
    if (piece.coordination || piece.material) {
      if (lifecycle?.onSheetHome) lifecycle.onSheetHome();
      else lifecycle?.onCoordinationHome?.();
    }
  }
  resetPracticeTimer();
  drillCards = preparedDrillCards;
  activePiece = piece;
  practiceFlow = createPracticeFlow(piece.passageCards ?? piece.cards, {
    cardDurationMs: piece.drill?.cardDurationMs,
    mode: piece.drill ? "normal" : practiceMode,
    singleHand: Boolean(piece.instructionId && piece.hands !== "together"),
  });
  pieceTitleEl.textContent = piece.drill?.title ?? piece.slotLabel ?? piece.label;
  homeEl.hidden = true;
  practiceEl.hidden = false;
  showCard();
  startPracticeTimer();
  updateRotateHint();
  await requestWakeLock();
}

async function goHome({ finalized = false } = {}) {
  if (!finalized && lifecycle && practiceFlow) {
    pausePracticeTimer();
    try {
      await lifecycle.finish(currentElapsedPracticeMs());
    } catch {
      lifecycle.onUnavailable?.("Practice could not be saved. Please try again.");
      return;
    }
  }
  resetPracticeTimer();
  resetFit?.();
  resetFit = null;
  drillCards = null;
  activePiece = null;
  cardPresentation?.clear();
  cardSwipes.reset();
  screenTouchStart = null;
  lastScreenTapAt = 0;
  practiceEl.hidden = true;
  homeEl.hidden = false;
  cardImageEl.removeAttribute("src");
  updateRotateHint();
  await releaseWakeLock();
  void lifecycle?.onHome?.();
}

function onMistake() {
  if (!canScore(practiceFlow?.snapshot())) return;
  practiceFlow.dispatch({ type: "mistake" });
  updateControls();
  haptic([40, 30, 40]);
  flash("flash-mistake");
}

function onGood() {
  const state = practiceFlow?.snapshot();
  if (!canScore(state)) return;
  const previousStreak = state.streak;
  practiceFlow.dispatch({ type: "good" });
  if (practiceFlow.snapshot().streak === previousStreak) {
    haptic(8);
    return;
  }
  updateControls();
  haptic(12);
  flash("flash-good");
}

async function onAdvance() {
  if (!activePiece || !practiceFlow) return;
  const state = practiceFlow.snapshot();
  if (state.remainingMs !== 0 && !canAdvanceOrResume(state)) return;
  haptic(state.isBrowsing ? 12 : 24);
  practiceFlow.dispatch({ type: "advance" });
  if (practiceFlow.snapshot().status === "complete") {
    await goHome();
    return;
  }
  showCard();
  renderPracticeTimer();
}

function isRapidTapControl(target) {
  return (
    target instanceof Element &&
    target.closest("button, a, input, select, textarea, label") !== null
  );
}

function onScreenTouchStart(event) {
  if (event.touches.length !== 1 || isRapidTapControl(event.target)) {
    screenTouchStart = null;
    lastScreenTapAt = 0;
    return;
  }
  const touch = event.touches[0];
  screenTouchStart = { x: touch.clientX, y: touch.clientY };
}

function onScreenTouchEnd(event) {
  if (!screenTouchStart || event.changedTouches.length !== 1) {
    screenTouchStart = null;
    return;
  }
  const touch = event.changedTouches[0];
  const moved = Math.hypot(
    touch.clientX - screenTouchStart.x,
    touch.clientY - screenTouchStart.y,
  );
  screenTouchStart = null;
  if (moved > 12) {
    lastScreenTapAt = 0;
    return;
  }

  const now = performance.now();
  if (lastScreenTapAt !== 0 && now - lastScreenTapAt < 350) {
    event.preventDefault();
    lastScreenTapAt = 0;
    return;
  }
  lastScreenTapAt = now;
}

mistakeBtn.addEventListener("click", onMistake);
goodBtn.addEventListener("click", onGood);
advanceBtn.addEventListener("click", onAdvance);
previousCardBtn.addEventListener("click", () => navigatePlayableCard(-1));
nextCardBtn.addEventListener("click", () => navigatePlayableCard(1));
const cardSwipes = attachCardSwipes({ frame: cardFrameEl,
  onMove: (direction) => navigatePlayableCard(-direction) });
document.addEventListener("touchstart", onScreenTouchStart, { passive: true });
document.addEventListener("touchend", onScreenTouchEnd, { passive: false });
document.addEventListener("dblclick", (event) => event.preventDefault());
homeBtn.addEventListener("click", () => goHome());
practiceModeInputs.forEach((input) => {
  input.addEventListener("change", () => {
    if (!input.checked) return;
    practiceMode = input.value === "hard" ? "hard" : "normal";
    savePracticeMode();
    renderPracticeMode();
  });
});

document.addEventListener("visibilitychange", () => {
  void updateActiveTiming();
});

window.addEventListener("orientationchange", () => { void updateActiveTiming(); });
window.addEventListener("resize", () => { void updateActiveTiming(); });
window.addEventListener("pagehide", () => {
  if (practiceEl.hidden || timerInterval === null) return;
  pausePracticeTimer();
  void lifecycle?.pause?.(currentElapsedPracticeMs());
});

export function mountPractice({ pieces: availablePieces, lifecycle: visitLifecycle = null, presentation = null }) {
  // Cached public entry modules pass the entire catalogue, before curation.
  pieces = visitLifecycle ? availablePieces : availablePieces.filter(piece => !piece.assignmentOnly);
  lifecycle = visitLifecycle;
  cardPresentation = presentation;
  renderHome();
  renderPracticeMode();
  updateRotateHint();
  return Object.freeze({
    isHome: () => practiceEl.hidden && !opening,
    updatePieces(list) {
      pieces = list;
      renderHome([...pieceListEl.children].filter(entry => !entry.hasAttribute('data-practice-piece')));
    },
    finish: () => goHome(),
    stop: () => goHome({ finalized: true }),
  });
}
