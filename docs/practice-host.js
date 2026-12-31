import { readUntilCancelled } from "./read-until-cancelled.js";
import { interruptionReason, manualHomeEnd, pauseRemaining, resumeCheckpoint, timingCheckpoint, writeCheckpoint } from "./practice-pause.js";
import { createPracticeFlow } from "./practice-flow.js?passages=1&focus=1&recovery=1";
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
let opening;
let cardPresentation = null;
let portraitCardError;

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

let countedCard;
function checkTimedSet(state) {
  if (!activePiece?.drill || state.remainingMs !== 0 || state.currentCardIndex === countedCard) return;
  countedCard = state.currentCardIndex;
  return lifecycle?.recall?.complete(() => updateActiveTiming());
}

function pausePracticeTimer() {
  if (!practiceFlow) return;
  practiceFlow.dispatch({ type: "timer-paused" });
  checkTimedSet(practiceFlow.snapshot());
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

const isLandscape = () => window.matchMedia("(orientation: landscape)").matches;

function updatePracticeAvailability() {
  const portraitPhone = window.matchMedia(
    "(orientation: portrait) and (hover: none) and (pointer: coarse)",
  ).matches;
  const portrait = lifecycle ? !isLandscape() : portraitPhone;
  rotateHintEl.hidden = !portrait || practiceEl.hidden;
  cardPresentation?.placeNotice?.(rotateHintEl.hidden ? null : rotateHintEl);
  practiceEl.inert = Boolean(lifecycle && (portrait || paused || finishing));
}

function mayTimePractice() {
  return document.visibilityState === "visible" &&
    (!lifecycle || (!lifecycle.recall?.active() && isLandscape() && lifecycle.ownsTiming?.() !== false));
}

// Keep one checkpoint across overlapping visibility and orientation changes.
// Stop the in-memory clock synchronously, before any storage work.
let paused;
let finishing;
let pendingEnd;
function showEndRetry() {
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", "Practice could not be saved");
  dialog.textContent = "Practice could not be saved. Keep this tab open and try again.";
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "btn";
  retry.textContent = "Retry saving";
  retry.addEventListener("click", () => goHome());
  dialog.addEventListener("cancel", event => event.preventDefault());
  dialog.append(retry);
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

const currentPause = state => paused === state && !finishing;
const canResume = () => mayTimePractice() && lifecycle.canContinue?.() !== false;

function updateActiveTiming(departing = false) {
  if (practiceEl.hidden || !practiceFlow) return;
  if (pendingEnd && (departing || !mayTimePractice())) {
    pendingEnd.interrupted = true;
    if (!finishing) void goHome();
  }
  if (finishing || pendingEnd) return;
  if (departing || !mayTimePractice()) {
    if (timerInterval !== null) {
      pausePracticeTimer();
      if (lifecycle) {
        const state = practiceFlow.snapshot();
        const pausedAt = Date.now();
        const lastActiveAt = activeEnd(state, pausedAt);
        const reason = lifecycle.ownsTiming?.() === false ? "ownership" :
          lifecycle.recall?.active() && !departing && !document.hidden ? "recall" : interruptionReason(departing);
        const checkpoint = timingCheckpoint(state.elapsedPracticeMs, {lastActiveAt, pausedAt, reason});
        paused = { checkpoint };
        paused.pending = saveCheckpoint(paused);
        if (state.finalCard && state.remainingMs === 0) {
          void goHome();
          return;
        }
      }
    }
  } else if (!lifecycle && timerInterval === null) {
    startPracticeTimer();
    void requestWakeLock();
  }
  updatePracticeAvailability();
  if (paused) reconcilePause(paused);
}

async function saveCheckpoint(state) {
  try {
    await writeCheckpoint(lifecycle, state.checkpoint);
  } catch {
    if (currentPause(state)) void goHome();
  }
}

function reconcilePause(state) {
  clearTimeout(state.expiryTimer);
  // Eligibility ends the pause, even if the storage transaction takes time.
  // A new interruption before activation keeps the original checkpoint.
  const eligible = canResume();
  if (!eligible) state.attempt = undefined;
  const observed = state.attempt?.eligibleAt ?? Date.now();
  const remaining = pauseRemaining(state.checkpoint.pausedAt, observed);
  if (remaining <= 0) {
    void goHome();
  } else if (!eligible) {
    state.expiryTimer = window.setTimeout(() => {
      if (currentPause(state)) reconcilePause(state);
    }, remaining);
  } else if (!state.attempt) {
    const attempt = { eligibleAt: observed };
    state.attempt = attempt;
    state.pending = state.pending.then(() => resumePractice(state, attempt));
  }
}

async function resumePractice(state, attempt) {
  if (!currentPause(state) || state.attempt !== attempt) return;
  try {
    if (!(await resumeCheckpoint(lifecycle, attempt.eligibleAt, state.checkpoint))) {
      if (currentPause(state)) void goHome({ finalized: true });
      return;
    }
  } catch {
    if (currentPause(state)) {
      state.resumeFailed = true;
      void goHome();
    }
    return;
  }
  if (!currentPause(state)) return;
  if (!canResume() || state.attempt !== attempt) {
    await saveCheckpoint(state);
    return;
  }
  paused = undefined;
  startPracticeTimer();
  updatePracticeAvailability();
  void requestWakeLock();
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
  if (portraitCardError) portraitCardError.hidden = true;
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
      if (!lifecycle || generation !== displayGeneration || !practiceFlow || !activePiece) return;
      displayed = false;
      updateControls();
      cardImageEl.alt = "Card unavailable. Return Home and reopen the Piece to retry.";
      portraitCardError.textContent = cardImageEl.alt;
      portraitCardError.hidden = false;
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
  if (opening || finishing || !practiceEl.hidden) return;
  if (lifecycle && (document.visibilityState !== "visible" || !isLandscape())) {
    lifecycle.onUnavailable?.("Rotate your device to landscape to open this Piece.");
    return;
  }
  opening = new AbortController();
  const { signal } = opening;
  const usesSheet = piece.sheet || piece.coordination;
  let preparedDrillCards;
  try {
    if (usesSheet && lifecycle) {
      // Cached Student entries still supply the original Orange-only callbacks.
      if (lifecycle.openSheet) await lifecycle.openSheet(piece);
      else if (piece.coordination) await lifecycle.coordination(piece);
      return;
    }
    // Fetch all three cards before starting the clock or opening a journal entry.
    async function prepare() {
      if (!piece.drill) return true;
      try {
        preparedDrillCards = await readUntilCancelled(signal, () => piece.drill.prepare(piece));
        return !signal.aborted;
      } catch {
        lifecycle?.onUnavailable?.(piece.drill.unavailable);
        return false;
      }
    }
    // A delayed drill must never make a new claim after a different window
    // has taken over. Older and public hosts have no ownership protocol.
    if (!lifecycle?.ownsTiming && !await prepare()) return;
    if (signal.aborted || (lifecycle && !(await lifecycle.open(piece, signal, undefined, prepare)))) return;
    if (lifecycle && (signal.aborted || lifecycle.canContinue?.() === false || !mayTimePractice())) {
      await lifecycle.cancel?.();
      return;
    }
  } catch {
    lifecycle?.onUnavailable?.("Practice could not be saved. Please try again.");
    return;
  } finally {
    opening = undefined;
    if (signal.aborted) void lifecycle?.onHome?.();
    else if (usesSheet) {
      if (lifecycle?.onSheetHome) lifecycle.onSheetHome();
      else lifecycle?.onCoordinationHome?.();
    }
  }
  resetPracticeTimer();
  drillCards = preparedDrillCards;
  countedCard = undefined;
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
  updatePracticeAvailability();
  await requestWakeLock();
}

const activeEnd = (state, observedAt) => observedAt - (state.overtimeMs ?? 0);

function userHome() {
  // A missed intermediate deadline caps duration but does not end the visit.
  const runningFinalCard = !paused && practiceFlow?.snapshot().finalCard;
  return goHome({ homeAt: runningFinalCard ? undefined : manualHomeEnd(paused?.checkpoint) });
}

function goHome({ finalized = false, homeAt } = {}) {
  if (finishing) return finishing;
  finishing = closePractice(finalized, homeAt).finally(() => { finishing = undefined; });
  return finishing;
}

async function closePractice(finalized, homeAt) {
  let failed = false;
  const resumeFailed = paused?.resumeFailed;
  if (paused) clearTimeout(paused.expiryTimer);
  if (!finalized && lifecycle && practiceFlow) {
    pausePracticeTimer();
    practiceEl.inert = true;
    const state = practiceFlow.snapshot();
    pendingEnd ??= { elapsed: state.elapsedPracticeMs,
      endedAt: homeAt ?? paused?.checkpoint.lastActiveAt ?? activeEnd(state, Date.now()) };
    const { elapsed, endedAt } = pendingEnd;
    const canRetry = () => !paused && !practiceEl.hidden && !pendingEnd.interrupted;
    await paused?.pending;
    // A restore or access change can hide the sheet during a retryable write.
    // In that case settle the frozen visit once more without retaining ownership.
    let closeWithoutRetry = !canRetry();
    while (true) {
      try {
        await lifecycle.finish(elapsed, { closedSheet: closeWithoutRetry, endedAt });
        break;
      } catch {
        if (closeWithoutRetry) {
          failed = true;
          break;
        }
        if (canRetry()) {
          pendingEnd.dialog ??= showEndRetry();
          return;
        }
        closeWithoutRetry = true;
      }
    }
  }
  pendingEnd?.dialog?.remove();
  pendingEnd = undefined;
  paused = undefined;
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
  updatePracticeAvailability();
  await releaseWakeLock();
  if (failed) lifecycle.onUnavailable?.("Practice could not be saved. Reopen Practice to recover the last checkpoint.");
  else if (resumeFailed) lifecycle.onUnavailable?.("Could not resume Practice. Your Practice Session ended at the last checkpoint.");
  else void lifecycle?.onHome?.();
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
  const recalling = checkTimedSet(state);
  haptic(state.isBrowsing ? 12 : 24);
  practiceFlow.dispatch({ type: "advance" });
  if (practiceFlow.snapshot().status === "complete") {
    await goHome();
    return;
  }
  if (recalling) updateActiveTiming();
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
homeBtn.addEventListener("click", userHome);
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
  if (lifecycle) opening?.abort();
  updateActiveTiming(true);
});

export function mountPractice({ pieces: availablePieces, lifecycle: visitLifecycle = null, presentation = null }) {
  // Cached public entry modules pass the entire catalogue, before curation.
  pieces = visitLifecycle ? availablePieces : availablePieces.filter(piece => !piece.assignmentOnly);
  lifecycle = visitLifecycle;
  if (lifecycle && !document.getElementById("assigned-rotation-style")) {
    // Cached and public styles hide the hint on fine-pointer screens.
    // Assigned Practice requires landscape regardless of input device.
    const style = document.createElement("style");
    style.id = "assigned-rotation-style";
    style.textContent = "#rotate-hint:not([hidden]) { display: grid !important; }";
    document.head?.append(style);
    const home = document.createElement("button");
    home.type = "button";
    home.className = "text-btn";
    home.textContent = "Home";
    home.addEventListener("click", userHome);
    portraitCardError = document.createElement("p");
    portraitCardError.setAttribute("role", "status");
    portraitCardError.hidden = true;
    rotateHintEl.append(portraitCardError, home);
  }
  cardPresentation = presentation;
  renderHome();
  renderPracticeMode();
  updatePracticeAvailability();
  return Object.freeze({
    async timingChanged() {
      updateActiveTiming();
      await paused?.pending;
      await finishing;
    },
    isHome: () => practiceEl.hidden && !opening,
    updatePieces(list) {
      pieces = list;
      renderHome([...pieceListEl.children].filter(entry => !entry.hasAttribute('data-practice-piece')));
    },
    finish: () => goHome(),
    stop: () => goHome({ finalized: true }),
  });
}
