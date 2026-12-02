# Warm Up library and choosers

Issue [#89](https://github.com/thdecn/apartmender/issues/89), Bead `sludge-5l8.4`.
`library.js` contains the fixed nine activities and four ordered technical
categories, with immutable written-measure ranges and explicit landing labels.
The Bach final passage includes all of bar 34; technical selections match the
accepted 23-measure Mozart map. This model contains no reverse export indices.

An entry host imports `createWarmUpChooser` from `chooser.js` and passes
an empty owned root, `origin: "public" | "student"`, and `onActivity`/`onHome`
callbacks. The component uses existing `.home`, `.piece-list` and `.piece-btn`
styles. Its native buttons expose accessible text, keyboard activation and
heading focus on each screen. Dispose it when the host replaces its screen; cleanup removes only chooser-owned content.

`onActivity` receives only `{activityId, origin}` after one explicit passage
choice. Single-passage categories open directly; choosing a branch/category
otherwise emits no activity. `onHome` receives the validated origin token;
the host owns its fixed Home destinations. These tokens are not URLs.
`warmUpLaunch` rejects unknown IDs/origins for later host/reload validation.
Callbacks own activity mounting; this component supplies no timer or activity
screen. Selection disables the old chooser until its host replaces/disposes it.

The [public entry](public-entry.md) now mounts this component and the accepted
activity screens. The [Student entry](student-entry.md) uses the same component
with its separate #93 visibility policy.
The Technical category/passage chooser retains the linked Mozart score
attribution; the activity itself has no bottom credit sentence.
Both origins use the same library; importing or choosing makes no Auth/backend/Practice/storage request.

Checks: `node --test test/warm-up-library.test.js` and
`npx playwright test e2e/warm-up-chooser.spec.js --browser=chromium --workers=1`
(or `--browser=webkit`). The browser harness is test-only, serving the real
modules/styles; no harness page is published in the application.
