// Existing Practice thresholds, shared with unrecorded chronological card browsing.
// A left swipe reports +1 (forward); the reverse-order Practice host adapts it.
export function attachCardSwipes({ frame, onMove }) {
  let start = null;
  function reset() { start = null; }
  function down(event) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    start = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    frame.setPointerCapture?.(event.pointerId);
  }
  function up(event) {
    if (!start || start.pointerId !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    reset();
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.25) return;
    onMove(dx < 0 ? 1 : -1);
  }
  frame.addEventListener("pointerdown", down);
  frame.addEventListener("pointerup", up);
  frame.addEventListener("pointercancel", reset);
  return Object.freeze({ reset, dispose() {
    reset();
    frame.removeEventListener("pointerdown", down);
    frame.removeEventListener("pointerup", up);
    frame.removeEventListener("pointercancel", reset);
  } });
}
