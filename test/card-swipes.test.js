import test from "node:test";
import assert from "node:assert/strict";
import { attachCardSwipes } from "../docs/card-swipes.js";

function fixture() {
  const frame = new EventTarget();
  const captured = [], moves = [];
  frame.setPointerCapture = (id) => captured.push(id);
  const swipes = attachCardSwipes({ frame, onMove: (move) => moves.push(move) });
  function event(type, x, y = 0, options = {}) {
    frame.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, pointerType: "touch", button: 0,
      clientX: x, clientY: y, ...options }));
  }
  return { swipes, moves, captured, event };
}

test("shared card swipes preserve 50px/horizontal thresholds and chronological directions", () => {
  const f = fixture();
  f.event("pointerdown", 100); f.event("pointerup", 50);
  f.event("pointerdown", 50); f.event("pointerup", 100);
  f.event("pointerdown", 100); f.event("pointerup", 51);
  f.event("pointerdown", 100); f.event("pointerup", 0, 81);
  f.event("pointerdown", 100); f.event("pointerup", 0, 80);
  assert.deepEqual(f.moves, [1, -1, 1]);
  assert.equal(f.captured.length, 5);
});

test("mouse button filtering, pointer identity, cancellation, reset and disposal retain no stale gesture", () => {
  const f = fixture();
  f.event("pointerdown", 100, 0, { pointerType: "mouse", button: 2 }); f.event("pointerup", 0);
  assert.deepEqual(f.moves, []);
  f.event("pointerdown", 100); f.event("pointerup", 0, 0, { pointerId: 2 });
  assert.deepEqual(f.moves, []);
  f.event("pointercancel", 0); f.event("pointerup", 0);
  f.event("pointerdown", 100); f.swipes.reset(); f.event("pointerup", 0);
  f.event("pointerdown", 100); f.swipes.dispose(); f.swipes.dispose(); f.event("pointerup", 0);
  f.event("pointerdown", 100); f.event("pointerup", 0);
  assert.deepEqual(f.moves, []);
});
