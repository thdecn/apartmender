# Slow Practice and shared completion screens

Issue [#90](https://github.com/thdecn/apartmender/issues/90), Bead `sludge-5l8.6`.
The [public](public-entry.md) and [Student](student-entry.md) entries mount these
components under their own origin/visibility policy.

`createSlowPractice({ root, activityId, origin, overlay, onHome })` validates
the fixed Bach selection and public/Student origin before changing the DOM.
It renders only the selected Piece/range sentence, inline live M:SS and Home.
Labels come from the accepted library, including landing context and the whole
final bar 34. The dedicated timer starts on mounting. Supply the host's actual
rotate overlay with its current `hidden` state already set; hidden/background
and overlay pauses use the accepted lifecycle adapter. There is no manual timer
control, elapsed storage, Practice coupling or private request.

At expiry the activity is replaced by `createWarmUpCompletion({ root, origin,
onHome })`, the same presentation available to the Technical Exercises screen.
It focuses the exact “Warm up complete” heading and places Home below it.
Home disposes the mounted screen/controller before calling `onHome(origin)`
once, including before expiry. Retained buttons cannot navigate after disposal.
Both factories return `{ dispose() }`; call it before host replacement,
route/session/logout teardown. Disposal removes only owned content, preserving
any replacement the host has already rendered. Countdown ticks do not move focus
or repeatedly announce the timer to assistive technology.

The entry host owns routing/session policy and retention of validated activity
and origin identity across reload. Remount a new screen with that identity to
restart at 5:00; never persist or restore elapsed time. No URL, arbitrary
redirect, Auth or session policy is introduced here. Public entry integration
is #94; Student entry is #93 with its independent visibility policy.

The served-browser fixture retains selection in its URL only for testing. It
imports these production components and checks all passages/both origins,
ticks, expiry, Home, pause overlap/covered entry, reload and teardown. Tests
make no production test route. Local emulation is not final physical-device,
hosted deployment or owner acceptance.
