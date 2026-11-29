import test from "node:test";
import assert from "node:assert/strict";
import { createWarmUpTimer, formatWarmUpTime } from "../docs/warm-up/timer.js";
import { attachWarmUpTimer } from "../docs/warm-up/timer-lifecycle.js";

function clock(options = {}) {
  let time = 0;
  const changes = [];
  const completions = [];
  const timer = createWarmUpTimer({ now: () => time, onChange: (state) => changes.push(state),
    onComplete: (state) => completions.push(state), ...options });
  return { timer, changes, completions, advance(ms) { time += ms; }, setTime(ms) { time = ms; } };
}

test("activity entry automatically begins at 5:00 and completes once at 300000 visible milliseconds", () => {
  const c = clock();
  assert.deepEqual(c.timer.snapshot(), { status: "active", remainingMs: 300000, text: "5:00", running: true });
  c.advance(299999); c.timer.tick();
  assert.equal(c.timer.snapshot().text, "0:01");
  assert.equal(c.completions.length, 0);
  c.advance(1); c.timer.tick();
  assert.equal(c.timer.snapshot().text, "0:00");
  assert.equal(c.completions.length, 1);
  c.advance(999999); c.timer.tick(); c.timer.setConditions({ visible: true, obscured: false });
  assert.equal(c.timer.snapshot().remainingMs, 0);
  assert.equal(c.completions.length, 1);
});

test("irregular ticks and delayed delivery use actual clock differences without interval drift or negatives", () => {
  const c = clock();
  const gaps = [17.5, 1024.25, 0.25, 10001, 5, 123456, 165496];
  for (const gap of gaps) { c.advance(gap); c.timer.tick(); }
  assert.equal(gaps.reduce((a, b) => a + b), 300000);
  assert.equal(c.timer.snapshot().remainingMs, 0);
  assert.equal(c.completions.length, 1);
  assert.equal(formatWarmUpTime(-100), "0:00");
  assert.equal(formatWarmUpTime(299001), "5:00");
  assert.equal(formatWarmUpTime(60000), "1:00");
});

for (const firstPause of ["hidden", "overlay"]) {
  test(`${firstPause}: overlapping pauses resume only after BOTH visibility and overlay clear`, () => {
    const c = clock();
    c.advance(15000);
    c.timer.setConditions({ visible: firstPause !== "hidden", obscured: firstPause === "overlay" });
    assert.equal(c.timer.snapshot().remainingMs, 285000);
    c.advance(60000); c.timer.setConditions({ visible: false, obscured: true });
    c.advance(60000); c.timer.setConditions({ visible: firstPause === "hidden", obscured: firstPause === "hidden" });
    c.advance(60000); c.timer.tick();
    assert.equal(c.timer.snapshot().remainingMs, 285000);
    c.timer.setConditions({ visible: true, obscured: false });
    c.advance(284999); c.timer.tick(); assert.equal(c.completions.length, 0);
    c.advance(1); c.timer.tick(); assert.equal(c.completions.length, 1);
  });
}

for (const options of [{ visible: false }, { obscured: true }, { visible: false, obscured: true }]) {
  test(`entry under pause conditions ${JSON.stringify(options)} consumes no hidden time`, () => {
    const c = clock(options);
    c.advance(1000000); c.timer.tick();
    assert.equal(c.timer.snapshot().remainingMs, 300000);
    c.timer.setConditions({ visible: true, obscured: false });
    c.advance(1000); c.timer.tick(); assert.equal(c.timer.snapshot().text, "4:59");
  });
}

test("reload means a fresh controller; Home/unmount stops callbacks and exposes no manual timer controls", () => {
  const c = clock();
  c.advance(120000); c.timer.tick();
  c.timer.dispose(); c.timer.dispose();
  const count = c.changes.length;
  c.advance(500000); c.timer.tick(); c.timer.setConditions({ visible: true, obscured: false });
  assert.equal(c.changes.length, count);
  assert.equal(c.completions.length, 0);
  assert.equal(c.timer.snapshot().running, false);
  assert.equal(clock().timer.snapshot().text, "5:00");
  for (const method of ["start", "pause", "resume", "reset"]) assert.equal(c.timer[method], undefined);
});

test("duplicate lifecycle events, backward clock readings and malformed conditions cannot add time", () => {
  const c = clock();
  c.advance(1000); c.timer.tick();
  for (let i = 0; i < 4; i++) c.timer.setConditions({ visible: true, obscured: false });
  c.setTime(0); c.timer.tick(); assert.equal(c.timer.snapshot().remainingMs, 299000);
  c.setTime(2000); c.timer.tick(); assert.equal(c.timer.snapshot().remainingMs, 298000);
  assert.throws(() => c.timer.setConditions({ visible: "true", obscured: false }), TypeError);
  assert.throws(() => createWarmUpTimer({ now: () => NaN }), TypeError);
  assert.throws(() => attachWarmUpTimer({ onComplete: null }), /callbacks must be functions/);
});

function lifecycle({ hidden = false, overlayHidden = true } = {}) {
  let time = 0;
  let id = 0;
  const intervals = new Map();
  const allCallbacks = [];
  const document = new EventTarget();
  document.visibilityState = hidden ? "hidden" : "visible";
  const window = new EventTarget();
  window.performance = { now: () => time };
  window.setInterval = (fn) => { intervals.set(++id, fn); allCallbacks.push(fn); return id; };
  window.clearInterval = (key) => intervals.delete(key);
  let observer;
  window.MutationObserver = class {
    constructor(callback) { observer = this; this.callback = callback; }
    observe() { this.connected = true; }
    disconnect() { this.connected = false; }
  };
  const overlay = { hidden: overlayHidden };
  const changes = [];
  const completions = [];
  const timer = attachWarmUpTimer({ document, window, overlay,
    onChange: (state) => changes.push(state), onComplete: (state) => completions.push(state) });
  return { timer, document, window, overlay, intervals, allCallbacks, changes, completions,
    observer, advance(ms) { time += ms; }, flush() { for (const fn of [...intervals.values()]) fn(); },
    event(target, type) { target.dispatchEvent(new Event(type)); } };
}

test("browser adapter handles visibility, actual overlay mutation, resize/orientation and overlapping pagehide", () => {
  const c = lifecycle();
  assert.equal(c.intervals.size, 1);
  c.advance(10000); c.document.visibilityState = "hidden"; c.event(c.document, "visibilitychange");
  assert.equal(c.intervals.size, 0);
  c.advance(60000); c.overlay.hidden = false; c.observer.callback();
  c.document.visibilityState = "visible"; c.event(c.document, "visibilitychange");
  assert.equal(c.intervals.size, 0);
  c.advance(60000); c.overlay.hidden = true; c.observer.callback();
  assert.equal(c.intervals.size, 1);
  c.event(c.window, "resize"); c.event(c.window, "orientationchange");
  assert.equal(c.intervals.size, 1);
  c.advance(10000); c.event(c.window, "pagehide");
  c.advance(60000); c.event(c.window, "pageshow");
  assert.equal(c.timer.snapshot().remainingMs, 280000);
  c.advance(280000); c.flush();
  assert.equal(c.completions.length, 1);
  assert.equal(c.intervals.size, 0);
  assert.equal(c.observer.connected, false);
  const count = c.changes.length;
  c.event(c.window, "resize"); c.event(c.document, "visibilitychange");
  for (const fn of c.allCallbacks) fn();
  assert.equal(c.changes.length, count);
});

test("browser adapter starts paused under an existing overlay and disposal prevents queued callbacks", () => {
  const c = lifecycle({ overlayHidden: false });
  assert.equal(c.intervals.size, 0);
  c.advance(999999); c.event(c.window, "resize");
  assert.equal(c.timer.snapshot().remainingMs, 300000);
  c.overlay.hidden = true; c.observer.callback();
  assert.equal(c.intervals.size, 1);
  c.advance(500); c.timer.dispose(); c.timer.dispose();
  const count = c.changes.length;
  c.advance(300000); c.flush(); c.observer.callback();
  c.event(c.window, "orientationchange"); c.event(c.document, "visibilitychange");
  for (const fn of c.allCallbacks) fn();
  assert.equal(c.changes.length, count);
  assert.equal(c.completions.length, 0);
  assert.equal(c.intervals.size, 0);
});
