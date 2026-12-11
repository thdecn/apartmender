# Ear Training entries — #121 / sludge-ri6.13

Public Home always offers Ear Training independently of login or Student flags.
Student Home offers it only after a fresh, strict true result from the accepted
Sludge `student_ear_training_v1({})` own-row read. Its flag is independent of
Warm Up and controls visibility, not access to public music. No setting UI,
Student selector, browser flag write, attempt/rating/history storage or Practice
recording is added. Existing Piece and Warm Up order remains unchanged; the
new entry sits below that list.

Both entries lazy-load the same generated `ear-training/flow.js` and shared
renderer. `#ear-training/public` and `#ear-training/student` carry only a fixed
launch token. Home disposes playback/editor state, clears that token and focuses
the launching button. Reload creates a fresh chooser. Foreign/malformed tokens
are discarded; they cannot choose an external return URL or bypass a false flag.
The Student wrapper rechecks before opening and on foreground/online events;
offline or unknown/malformed/failed reads hide entry, while already recorded
Practice and queues keep their existing behavior. Account changes and access
loss dispose the view; late reads/imports cannot resurrect it. No durable true
flag is cached. Missing support in an older adapter hides the new tile.

The existing Auth/data adapter owns all private requests. Warm Up and Ear
Training share the same strict, identity-generation guarded setting reader,
with separate RPC names, outcomes and subscriptions. The seven-field Student
response is unchanged. Public entry imports no Auth module or private client.
The accepted backend is Sludge PR55, migration
`20261207090000_student_ear_training_setting.sql`; it is already owner-applied
and authenticated baseline/enabled/restored checks passed on 8 December.
This frontend change requires no new migration and does not change hosted flags.

## Build and preview before merge

From the task checkout:

```sh
npm ci --ignore-scripts
npm ci --ignore-scripts --prefix tools/ear-training
npm run ear-training:build
python3 -m http.server 8780 --bind 0.0.0.0 --directory tools/ear-training/.build/site
```

Open `http://localhost:8780/` on the Mac or its LAN address on the phone.
The static site can also live under `/apartmender/`: assets and navigation stay
relative to that prefix. Preview public flow without login; authenticated
Student checks use the site's existing configuration/session policy and remain
owner-operated. The automated synthetic browser fixture is not hosted proof.

`npx playwright test --config=playwright.ear-training.config.mjs` verifies the
built site in Chromium and WebKit. It needs their matching Playwright binaries.
It uses the actual generated flow, renderer and native desktop AudioContext,
with synthetic piano samples and synthetic Auth/RPC responses. It does not
establish heard phone audio, real hosted flags, mobile network or memory behavior.

## Publication and remaining gates

The build prepares a **complete site**, copying the current `docs/` baseline
and retaining its published recording-demo cohorts, renderer and complete
Verovio source/font/notices distribution byte-for-byte, then adding the piano
runtime and notices. No generated snapshot is committed. CI uploads
`ear-training-site-<commit>` as a seven-day review artifact; it does not deploy.
Build again from the exact accepted revision for any eventual publication.

The current Pages setup serves `main:/docs`. Merging source alone does not add
`flow.js` to that directory. On that source-only deployment the entry reports
unavailability and still offers Home; Practice/Warm Up remain usable. Working
Ear Training publication therefore requires an explicit owner-controlled hosting
step to serve the complete artifact via the [manual publication workflow](../pages-publication.md),
while retaining every previously published
cohort and the existing Auth origin/redirect configuration. Do not copy bundles
into tracked `docs/` or change Pages configuration as part of this PR. Do not
replace a later recording-demo release with this artifact's older baseline.

After owner review and incorporation, `.14` still verifies actual deployed
public independence and enabled-candidate/off-control Student entry behavior;
`.15` retains final integrated device/audio/editor and existing-app acceptance.
The prior Proton-enabled / Student C-off report is dated operator evidence,
not a claim about their current state. The waived exhaustive melody-quality
listening review stays waived; future quality ratings remain separate #126.
