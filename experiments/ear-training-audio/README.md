# Phone piano playback spike — sludge-ri6.2 / Apartmender111

PR123's bounded playback findings are accepted/incorporated on4December, with
owner-reconfirmed iPhone14Pro/iOS26.6.1/Safari26.6.1. The exported safe report and
separate post-fix owner refresh observation were not supplied; those limits remain
recorded in issue111. This is not broad phone/browser certification.
This local-only page is not linked or published as a production Ear Training feature.

The next [mobile editor prototype](editor/README.md), at
`/ear-training-spike/editor/`, is a separate .3/#112 acceptance gate. The original
page retains its numeric controls, sample subset and default C-major cadence.
Its historical local-verification source hashes refer to the accepted PR123
revision, while the editor's separate evidence records current shared-module checks.

PR124's bounded editor/layout findings were accepted/incorporated on4December.
The next [seeded melody review](melody/README.md), at
`/ear-training-spike/editor/?review=melodies`, keeps actual musical-quality
approval separate. Historical editor evidence hashes stay pinned to PR124;
current generation checks and raw-sample findings live with that new review.

## Run

From this directory: `npm ci --ignore-scripts`, `npm run build`, `npm run serve`.
Open http://127.0.0.1:8780/ear-training-spike/ on the computer. For the actual
phone pass from the reviewed PR checkout (or accepted main after merge), the
owner can explicitly serve on trusted Wi-Fi:
`npm run serve -- --host 0.0.0.0`, then open `http://YOUR_MAC_WIFI_IP:8780/ear-training-spike/`
on the phone. Phone loopback is not the Mac. Stop the static server with Ctrl-C;
no public tunnel, Auth, Supabase or privileged endpoint is involved.

## Candidate decision and provenance

Evaluate smplr **1.3.0**, pinned in package-lock, using normalized MIDI pitch,
beat offset and duration; Web Audio's clock schedules notes after samples load.
The candidate becomes selected for production only after actual phone findings
and owner review. No production transport is shipped by this spike.

[smplr upstream](https://github.com/danigb/smplr) declares MIT; retain its supplied
README/package metadata in the build notices. Source and bundled legal comments
are retained. The [sample pack](https://github.com/smpldsnds/sfzinstruments-splendid-grand-piano/tree/009793ebf849aee57f9a213aeaf8f2d1e2178f4f)
attributes the AKAI piano recordings as public domain. Fetch URLs pin that commit;
only needed pitch zones/velocity80 are loaded, preferring AAC with Ogg fallback.
Samples are external reusable instrument assets, not per-exercise recordings.
Cold loading requires network/CORS and decoded sample memory; no offline claim
or transfer/latency/device-memory estimate is fabricated. Cache reuse is in the
same instrument instance only; no application CacheStorage/attempt persistence.

The build checks/copies the accepted Verovio6.3.0-425dd7b vendor manifest/license.
It renders generated single-staff MusicXML directly with that toolkit; the
production fingering-card wrapper assumes a registered two-staff edition and is
not extended here. Generated bundles stay ignored and are rebuilt from sources.

## Bounded behavior

Two deterministic C-major phrases exercise eight eighth notes, including an
F-sharp leading to G; this is not the approved production melody generator.
Transcription starts with seven answer pitches matching the locked first note;
correction begins with the F-sharp rendered F-natural (one semitone mismatch).
Numeric MIDI editing is a spike control, not the upcoming mobile editor or full
accidental-carry resolver. Model, renderer, player and submitted snapshot are
separate. Editing is silent; only Check grades/plays a frozen answer, without
cadence. Replay always uses the unchanged canonical phrase preceded by I–V–I,
for both modes. Check reports wrong positions without giving correct pitches.
Changing tempo cancels current audio and changes next-play time scale, not pitch.
Stop, rapid Replay, new example, background and navigation invalidate pending
loading/schedules. A later tap resumes the AudioContext; nothing auto-resumes.

Potential reuse: normalized event/snapshot and cancellation seams plus findings
about sample loading and gesture startup. UI, C-major fixtures and numeric edit
controls are throwaway; .3/.4 and later children retain their accepted scopes.

## Phone reproduction checklist

Record physical model, OS/build, browser/version, date, exact source revision and
connection. On the first cold Replay, verify audible piano after the cadence and
sample readiness; note loading delay, silence/mute policy or failures honestly.
In both modes: rapid repeated Replay; Stop during loading and during sound;
60/96/160BPM replay without pitch change; silent edits before and after Check;
Check plays its submitted snapshot without cadence; edit during playback and
verify scheduled audio remains unchanged; Replay returns to canonical audio.
Start another example, background and navigate away: no stale notes may start.
Return and explicitly tap to restart. Try a blocked sample request/offline cold
load, then restore network and retry. A computer/emulator success is not phone
or musical-quality approval. Return the safe report plus actual heard/observed
results, original/corrected-answer distinction and remaining limitations.

The owner accepted the bounded .2 findings after the phone report and PR123
incorporation. The separate .3 editor, .4 generation and production children
retain their own acceptance/dependency gates.

## Retained local findings

[Local verification](evidence/local-verification.json) records six Node passes,
five Chromium and five WebKit lifecycle checks. Their deterministic sample
responses are synthetic WAV, not an assertion about the external AAC content.
`npm run probe:samples` separately fetched fourteen pinned real AAC assets
(1,700,835 encoded bytes) and decoded nonzero samples through native desktop
Chromium and WebKit, routing those verified bytes from a local cache for the
native decode probe. This does not establish phone network/CORS behavior.
It caches instrument originals only in ignored .build;
no per-exercise audio file is generated. This is not heard physical-phone output
or a measurement of cold mobile latency/peak memory.

An initial503 regression exposed smplr1.3.0 treating failed fetch/decode attempts
as completed progress/readiness. The wrapper now rejects any incomplete returned
buffer map before scheduling, with a successful fresh-instrument retry. Other
regressions cover stop/disposal during pending loading and immutable snapshots.
The build/probe scripts and sample selection are reproducible; generated output
and sample caches remain ignored. No production Home, Auth or persistence file
is changed, and all later .3/.4/production acceptance gates remain in force.

On 4 December the owner reported expected behavior during the guided checks,
except a refresh crashed the static server with `ERR_HTTP_HEADERS_SENT` on
Node26.7.0. A missing asset such as `/favicon.ico` reproduced the same failure:
the server set success headers before awaiting a file read, then tried to set
404 headers when it failed. Reading before responding fixes the crash. The new
real-HTTP regression fails before the fix and passes after it, checking missing
favicon/script/directory requests and successful subsequent page refreshes.
All six Node checks and five cases per browser engine passed after the fix.
The owner's general report is retained without inventing exact device metadata,
individual audible observations or a completed cold-network failure check.
