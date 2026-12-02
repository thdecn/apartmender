# Public Warm Up entry

Issue [#94](https://github.com/thdecn/apartmender/issues/94), Bead `sludge-5l8.8`.
The existing `/apartmender/` Home now offers Warm Up first, using the same
`.piece-btn` style. The curated six Pieces retain their order and Normal/Hard
behavior. The chooser connects all three Slow Practice and six Technical
Exercises passages to the accepted activity screens, countdown and completion.
Trills and Scales open directly. No additional exercises or automatic sequence
are added. Chopin remains separate repertoire.

`mountPublicWarmUp` owns the extra tile, screen root and route listener. It
creates its own markup, supporting the existing cached entry HTML. It disposes
the previous chooser/activity before every route replacement; public Practice
is stopped before a direct Warm Up route replaces it. Recorded Practice behavior
and the s16 score renderer remain unchanged.
The shared routing host is also used by the separately guarded Student entry.

The chooser uses `#warm-up/public`; selecting an activity replaces the fragment
with `#warm-up/public/<fixed-activity-id>`. A valid reload retains that selection
and public origin, starts at its first card and creates a fresh five-minute
countdown. The fragment stores neither elapsed time nor card/progression state.
Only exact library IDs and the public origin are accepted here. Malformed Warm
Up fragments, Student origins, arbitrary URLs and Piece IDs return public Home.
Internal navigation replaces the history entry, avoiding expired exercise visits
in Back history. Chooser Back remains the explicit way to change branches.
Reloading a chooser returns to its first branch screen; reloading completion
starts the identified activity fresh.

Home before or after expiry clears the fragment and immediately focuses the
public Warm Up tile, even when login-like state exists in this browser. Public
entry imports no Auth/Supabase adapter or private session policy, accesses no
Student flag and creates no Practice/Session/journal/report/scoring/fingering
operation. No storage is used for Warm Up; the existing Normal/Hard preference
remains independent. No backend migration or operator action is needed.
The [Student entry](student-entry.md) supplies its own #93 Auth/visibility policy.
Fresh physical-device and
owner acceptance belong to #95; local Chromium/WebKit emulation is not that evidence.

Checks: `node --test test/warm-up-public-route.test.js` and
`npx playwright test e2e/warm-up-public.spec.js e2e/public-practice.spec.js
 e2e/catalog.spec.js --browser=chromium --workers=1` (or WebKit). The real
base-path journeys cover all nine selections, card bounds, chooser timing,
reload/reset, public Home, completion, background/overlay overlap, invalid
routes and disposal. Network and storage/IndexedDB probes verify no private
requests or writes, including with existing synthetic login-like storage.
