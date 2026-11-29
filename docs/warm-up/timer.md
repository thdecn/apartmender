# Inactive Warm Up countdown and lifecycle controller

Issue [#91](https://github.com/thdecn/apartmender/issues/91), Bead `sludge-5l8.5`.
No entrypoint imports these modules. This change is independent of the unmerged
chooser work; it neither imports nor duplicates that activity library.

`createWarmUpTimer` in `timer.js` starts automatically at 300000 ms. Its clock
is monotonic, and each tick/lifecycle boundary subtracts actual foreground,
unobscured elapsed time rather than counting interval callbacks. Remaining
time is clamped at zero and displayed as ceiling seconds in M:SS. Completion
is delivered once. `setConditions` is a lifecycle seam, not a player control;
there are no Start/Pause/Resume/Reset commands.

`attachWarmUpTimer` in `timer-lifecycle.js` connects document visibility,
resize/orientation and pagehide/pageshow signals, and observes the existing
host's rotate-hint `hidden` attribute. Supply the real overlay element and set
its current hidden state before mounting. No portrait heuristic or recorded
Practice host is modified. The adapter reads both conditions on entry, so an
already-visible overlay prevents any initial countdown. An optional explicit
`refresh()` handles host-driven changes; overlapping pause conditions must
both clear. Paused timers have no interval. Completion/disposal remove all
listeners, the overlay observer and queued tick effects.

A later activity screen mounts this adapter only after the selected activity
opens, passing `onChange` to render the inline countdown and `onComplete` to
replace the activity with the separately owned completion screen. Call
`dispose()` on Home or unmount, before releasing the host. This controller
performs no navigation or confirmation and creates no audio, Practice,
Session, Auth/backend, journal or storage operation.

The entry host owns validated activity/origin identification and its reload
retention. On reload it mounts a NEW controller with that selection; there is
no elapsed-time restoration input or persistence in this module. The browser
fixture retains a known valid identity/origin in its URL and verifies the
new controller starts at 5:00. Production entry/URL and completion UI integration
remain the separately gated host/screen issues, not a new public test page.

Checks: `node --test test/warm-up-timer.test.js` uses deterministic clocks and
lifecycle targets. `npx playwright test e2e/warm-up-timer.spec.js --browser=chromium
--workers=1` (or WebKit) tests real timer/visibility/observer wiring with a
controlled browser clock and test-only activity host. Local/emulated browser
results do not replace the final physical-device or operator acceptance gates.
