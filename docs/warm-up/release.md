# Warm Up release handoff

Issue [#95](https://github.com/thdecn/apartmender/issues/95), Bead `sludge-5l8.11`.
**Preparation only: `.11` and the epic remain OPEN.** Fresh physical-device
observations, operator test-flag evidence, owner usability/release approval,
focused handoff review and incorporation remain required. This document does
not declare those gates complete or retire the shared routine.

## Accepted application and backend

| Boundary | Accepted revision / evidence |
| --- | --- |
| Frontend application | Apartmender [PR105](https://github.com/thdecn/apartmender/pull/105), merge `f135ae44eb6465dff7b07c53ed11cf62fcb02495`; complete tree equals reviewed `e834c1deeab1f94085659b34922d465e79465cb9`, final HIGH Standards/Spec 0/0 |
| Public entry | [PR103](https://github.com/thdecn/apartmender/pull/103), merge `85c98b5249df6cf0cf58f939966d99888cce80fa` |
| Backend contract | Sludge [PR53](https://github.com/thdecn/Sludge/pull/53), merge `396056d31221ef9a7e0625149d94049a03df1de2`; [strict own-row contract](https://github.com/thdecn/Sludge/blob/396056d31221ef9a7e0625149d94049a03df1de2/docs/student-warm-up-v1.md) |
| Migration | `20261128090000_student_warm_up_setting.sql`, additive default-off boolean and no-argument `student_warm_up_v1` |
| Actual backend rollout | `.10` accepted by the owner on 30 November 2026 after reported migration/schema/grant/default-off/real-Auth/isolation/enable-restore/regression/denial checks; operator handoff [PR54](https://github.com/thdecn/Sludge/pull/54), merge `8adc84a88e7b00a3e8fbbcf2044c1d024fc8d32b` |
| Confirmed target | Supabase project `jxhxerchsxonsgmqsatd`; no new database deployment or hosted mutation performed by `.11` preparation |

The tested application candidate is `068c6d492c6a02cf8202a2c5f91c22c80c968030`,
based on accepted `f135ae4`. Alongside tests and verification tooling, it includes
one six-line Teacher-host correction: if a viewport reflow supersedes initial
layout while fonts load, the same opening context retries layout before reading
fingerings. Closing or changing identity still invalidates that context. The
renderer, trusted edition hashes, Warm Up application, assets and backend are
unchanged. Accepted laboratory-fixture PR106 merged while verification ran. It is
incorporated from main at `415c6de`; every tracked `docs/` byte is identical
between browser-tested `df19db6` and candidate `068c6d4`. The Node suite is rerun
on that integrated candidate. Laboratory fixtures are outside this PR's diff.

See the [retained verification summary](release-evidence.json),
[53-file local candidate identity report](candidate-identity.json), and
[52-file published Warm Up baseline report](published-identity.json). The latter
was captured before the Teacher correction and does not include that host.
GitHub Pages reported `main:/docs`, status `built`, commit `f135ae4`, created
`2026-12-02T08:56:37Z`, finished `2026-12-02T08:57:22Z`; all 52 selected files
matched. **The candidate Teacher fix has not been merged or published by this
handoff.** After owner review/merge, check the normal Pages build and rerun the
53-file check against the actual merge revision before final device acceptance.
These reports check selected static bytes, not a complete site deployment,
actual Auth/database behavior or refresh of every previously cached browser.

## Reproduce the final automated gates

Final synthetic evidence: **259 Node passes, one existing opt-in integration
skip; 236 Chromium and 236 WebKit passes, zero browser skips/retries/flakes**.
The final public no-write assertion was additionally checked in all 17 public
journeys per engine after main integration. Asset/catalogue/bounds and local
candidate identity gates pass. Actual operator/device approval remains pending.

Use this clean verification checkout and Node/Python with existing browser
prerequisites. No hosted credentials or live Supabase project are required.
The accepted recording demo is included by the root Node test discovery;
install its pinned dependencies too. Do not copy the saved dirty checkouts.

```sh
npm install --ignore-scripts --no-package-lock
npm ci --prefix experiments/rec-demo --ignore-scripts
npm test
npm run validate:catalog
python3 -B tools/validate-warm-up-assets.py
node tools/warm-up-display-bounds.mjs --check
node tools/check-notation-evidence.mjs
npm run test:warm-up -- --browser=chromium --reporter=json \
  --output=/private/tmp/warm-up-chromium > /private/tmp/warm-up-chromium.json
npm run test:warm-up -- --browser=webkit --reporter=json \
  --output=/private/tmp/warm-up-webkit > /private/tmp/warm-up-webkit.json
node tools/check-warm-up-release.mjs \
  --revision 068c6d492c6a02cf8202a2c5f91c22c80c968030 \
  --report /private/tmp/warm-up-candidate-identity.json
```

The last command checks local candidate bytes only. After merge/Pages, substitute
that merge SHA and add `--site https://thdecn.github.io/apartmender/` to verify
published bytes. A pre-merge candidate comparison against the live baseline
correctly fails for the Teacher host; do not describe it as deployed.

Install Playwright's matching Chromium/WebKit browsers if absent. Local macOS
browser/loopback execution may require the normal approved execution context.
Keep failure traces; do not mark a failing or skipped required case as a pass.
The explicit matrix in `playwright.warm-up.config.mjs` includes all six Warm Up
suites plus catalogue, recorded/public Practice, Auth/recovery, Student/Teacher
fingerings/notes/pages and the accepted s16 pilot. It deliberately excludes
separate local-Supabase setup suites; the one existing root opt-in integration
skip and prior actual backend rollout are identified in the evidence.

The current probes inspect all nine real public and Student entry journeys.
They compare local/session storage before and after reload/Home, and Student
journal partitions/Practice upload arrays before reload as well as after expiry.
Public network/storage interception rejects Auth/private requests and writes.
Student synthetic network interception permits only the strict no-argument
visibility read; extra write requests fail. Existing recorded-Practice tests
separately create legitimate synthetic Practice events. These are local mock
actors, not fresh hosted read/write authorization evidence.

The first broad run exposed an old notation fixture routing the new setting
read into its fingering decoder, plus an initial ResizeObserver test race.
The fixture now returns default false for the additive read without changing
fingering assertions. The pagination fixture waits initial frame/resize delivery
before its explicit render; production renderer behavior is unchanged.

A subsequent full WebKit run passed 234/235 and exposed an existing Teacher
opening failure. A minimized background-tab loop failed 3/12 times. Targeted
instrumentation then captured initial layout returning `superseded`; the host
threw instead of waiting for a current layout. A deterministic real-host test
holds fonts, resizes the viewport and releases fonts: it failed with the same
unavailable message before the scoped host correction, then passed three times
in each engine afterward. Debug instrumentation and the throwaway loop were
removed. One separate diagnostic occurrence reported only `Load failed`; its
cause remains unknown and is not claimed resolved. Initial failed runs and
fixture-development failures are not counted as passes. Final matrix outcomes
are retained separately in the verification summary.

## Library, licenses and limits

The [MVP](../focused-practice-mvp.md), [design audit](../focused-practice-review.md)
and [deferred roadmap](../focused-practice-roadmap.md) retain product authority.
There are exactly three text-only Bach Slow passages and six Mozart Technical
activities; the source table is in the verification summary. Direct Trills and
Scales skip passage selection. All activities start automatically at five
minutes and use foreground/unobscured time, fresh reload and origin Home.
No Warm Up Session/scoring/report/fingering record, audio, configuration or
manual timer control is added.

- Mozart's 73 native cards and the separate 26-card Chopin Prelude bundle retain
  sources, editable notation, reference PDFs, runtime/lock, source anchors and
  archive checksums: [incorporation report](../warm-up-asset-incorporation.md).
- The 23 selected Mozart PNGs and their map remain unchanged. The
  [CC BY-SA 3.0 attribution](mozart-k545-1-allegro/LICENSE-AND-ATTRIBUTION.md)
  remains adjacent and visible from Technical Exercises. Display-only padded
  ink bounds reproduce from the original PNG checksums; they rewrite no PNG.
- Chopin Prelude in E minor Op. 28 No. 4 remains separate repertoire, never a Warm Up
  choice or new catalogue entry. Its retained encoding is public domain.
- Excerpt-boundary slurs/hairpins/spanners and normalized barlines retain the
  [source bundle's documented warnings](../../artmended/mozart-k545-1-allegro/README.md).
  Landing context is the next first sounding onset per staff with preceding
  rests, not a whole extra bar. Bach's final Slow range includes all of bar 34.
  Visual samples are not exhaustive editorial/fingering certification. Do not
  extrapolate the fixed-range checks to cadenzas/free-time material or other
  repertoire outside this library.
- Readability is locally inspected/emulated; fresh actual Mac Safari, iPhone
  Safari and iPad Firefox observations remain pending. The historical
  [notation handoff](../notation/pilot-release.md) records base-reproduced
  initial Teacher-load instability and the separate `sludge-lgi` diagnostic.
  This handoff fixes the specifically reproduced superseded-layout path only;
  it does not retroactively diagnose the historical samples or the separate
  resource-load failure.

## Operator/device acceptance and retention

Follow the [exact walkthrough](manual-acceptance.md). Last operator-retained B/C
flags were false on 30 November; `.11` has not rechecked them. A protected operator
must verify current aliases/eligibility and may temporarily enable only the
approved B row, retaining C as false control. No Assignment or Teacher linkage
is necessary for fixed Warm Up. Restore B's prior false setting afterward unless
the owner explicitly chooses another retention state; keep accounts/Assignments.

Record each required physical platform's exact device/OS/browser metadata,
application revision, observations and final usability/release decision. A
missing/failed check keeps this task open. The final owner statement and
operator results will be incorporated as supplied; no placeholder below is a
passing observation. A handoff PR merge alone does not close missing manual
acceptance, and device approval alone does not replace focused review/merge.

## Release and compatible rollback

Warm Up is already accepted on main/Pages. The small Teacher correction still
requires owner review/merge and the normal Pages build. This preparation does
not deploy code or enable Students. No schema/RPC drop or migration is needed.
Before wider Student enablement, the owner approves the intended cohort and an
operator changes only those exact rows under the accepted guarded procedure.
Default false remains the safe behavior for everyone else; public Warm Up is
independently available.

For rollback, an operator restores the affected approved flags to false using
exact UUID/previous-value/Active-Student guards from the walkthrough. This hides
Student entry after a fresh check; it does not hide public content. If public
entry itself must be withdrawn, prepare a focused reviewed frontend patch
removing only the `mountPublicWarmUp` import/call in `docs/app.js`, preserving
`mountPractice`, the catalogue and notation presentation. Keep additive backend
support and default false for supported clients. Owner review/merge and the
normal Pages build are required; verify published bytes afterward. Do not reset
main, revert unrelated MIDI/s16 changes, drop the flag/RPC, replay a database
seed or clear Auth/IndexedDB/unacknowledged Practice to hide a tile. Finish an
existing recorded visit normally before loading a rollback build.

After actual owner/device evidence, reviewed handoff incorporation and all five
#95 criteria are satisfied, close `.11` and the Warm Up epic. Check whether an
authorized successor exists before retiring the shared automation. Keep the
current routine active while any of those gates remain unmet.


## Owner acceptance feedback follow-up — 2 December 2026

PR108 was accepted on main as `fda11595fa7e05bf54be581aadceece3e9c26890`;
its complete tree matched reviewed `6641d1e`, Pages built that merge, and all
53 selected published files matched. The owner then reported an eligible
B/C preflight and enabled/disabled/public visibility working. B is enabled and
C remains disabled. Additional Proton-account enablement was requested; its
actual outcome and final retention have not been explicitly reported.

The owner reported two changes needed before final acceptance: Slow/Technical
activities should keep the device awake like Piece Practice, and the activity’s
bottom “Score: …” sentence should be removed. This follow-up adds lifecycle-owned
screen wake locks and moves the unchanged linked attribution to the Technical
chooser. A regression first demonstrated zero screen-lock requests on active
Slow Practice; both branches now acquire while running. Background/overlay
pauses, expiry and teardown release ownership; a late response cannot keep an
exited activity awake or clear a newer activity’s lock. Browser support and
battery/permission policies remain best-effort limitations.

The original PR108 reports above are historical evidence, not publication or
physical acceptance of these follow-up changes. The selected-file checker now
includes the additional `screen-awake.js` module automatically: after this PR’s
owner review/merge and Pages build, verify **54** selected files at that exact
merge revision. Use the revised physical checklist to retest the two affected
behaviors on the required platforms and supply the actual metadata/completion
observations. The preexisting WebKit pagination-fixture limitation remains
recorded. Final owner approval, account restore/explicit retention and reviewed
incorporation of actual evidence still keep `.11` and the epic open. No new
migration or hosted account/flag operation is performed by this follow-up.

The [follow-up verification summary](acceptance-feedback-evidence.json) pins
the tested application revision, the initial failing regression and all
150 passing relevant browser checks per engine. It does not replace the
remaining actual operator/device/owner gates.
