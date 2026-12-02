# Technical Exercises screen

Issue [#92](https://github.com/thdecn/apartmender/issues/92), Bead `sludge-5l8.7`.
The [public entry](public-entry.md) mounts it under #94. The [Student entry](student-entry.md)
adds its #93 visibility, reload identity and session/logout policy.

`createTechnicalExercises({ root, activityId, origin, onHome })` accepts only
fixed technical library IDs and public/Student origins. Each mount begins at
its first written measure with a fresh automatic five-minute timer. The screen
uses the existing Practice header/card styles without scoring, streak, mode,
controls row, personal fingering editor, pedagogical prompt or bottom provenance
sentence. The Technical chooser retains the linked CC BY-SA 3.0 attribution. Existing approved
PNG bytes contain both staves and the next-bar first-onset landing context.
Their tall native page margins are clipped only at display time using a padded
ink viewport, so notation fills the available landscape frame. No PNG bytes
are rewritten. `display-bounds.json` binds each viewport to its source checksum;
`node tools/warm-up-display-bounds.mjs --check` reproduces every bound from the
approved PNG pixels in Chromium. A ResizeObserver refits the same crop on size
changes, including returning from the rotation overlay.

The selected passage is resolved against the accepted public measure map. Its
piece/version, unique selected measures, exact local image names and landings
are validated before loading. No guessed card or catalogue/renderer fallback is
used. Navigation is chronological and bounded; reaching the last card does not
complete or restart the timer. `card-swipes.js` extracts the existing 50px and
1.25 horizontal/vertical pointer thresholds. Practice adapts chronological swipe
direction to its existing reverse card order, preserving its old behavior.

Each card request removes the previous visible image. Generation guards keep
late map/image success or failure from changing a newer selection, a completed
screen or a disposed host. Loading failures remain visible with Retry card and
Home; retry preserves the selected bar and running countdown. If the countdown
expires while its current card is unavailable, a separate “Warm up unavailable”
screen retains the error and Home exit in either orientation, instead of claiming
successful completion. It does not use the portrait-hidden Practice layout or
require the rotate overlay. Home returns to the chooser's origin.
Return Home and choose again for a new activity. A successfully visible card
at expiry uses the exact shared completion screen.

The screen owns a rotate hint using the existing portrait/coarse-pointer policy,
setting its hidden state before attaching the timer. Visibility and overlay
pause conditions must both clear. Completion/Home/disposal removes gesture,
rotation, timer and image callback effects. Hosts must call `dispose()` before
route/session replacement; owned-node removal preserves replacement content.
No API creates Practice, Auth, Session, scoring, Assignment, report or fingering
operations, and nothing persists elapsed time or a mode. The entry host
retains validated activity/origin identification and remounts on reload.

Automated browser checks use the real served modules/assets in a test-only host.
They are local emulation, not fresh physical-device or final owner acceptance.
