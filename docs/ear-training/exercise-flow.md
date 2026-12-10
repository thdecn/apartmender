# Shared ephemeral exercise flow — #120 / sludge-ri6.11

`createEarTrainingFlow({root, origin, onHome})` in the on-demand `flow.js`
artifact mounts the same flow for `public` or `student` launch tokens. Home
disposes the view/audio before returning that token to the owner callback;
the [entry host](entries.md) owns actual routes and Student visibility.
The shared flow itself knows no Auth, route URLs or backend client.

The chooser starts no audio or generation. Selecting either exercise generates
one example from an unsigned32 browser-crypto seed. Only New example/choosing a
kind generates again. Replay always uses its immutable canonical notes and a
key/clef-appropriate cadence. Check alone snapshots, grades and plays the current
answer without cadence. Wrong note targets/numbers are marked without correct
pitch hints; each actual edit clears that grade and stays silent. A submission
already loading/playing remains its original snapshot despite subsequent edits.
Stop, mode/new-example changes and disposal cancel owned playback. Tempo changes
stop current playback and alter timing only. The accepted browser player stops
on pagehide/background; the flow owner must dispose on route teardown.

The pure `createExerciseSession` boundary owns canonical/answer/submission state
and authorizes player calls. The controlled editor routes edits into the latest
session model before asynchronous re-engraving. Marking feedback reads the latest
submission after engraving so an older render cannot restore cleared grading.
No attempts/progress/ratings/Practice/timing or learning history are persisted.

Run `npm ci --ignore-scripts --prefix tools/ear-training`, then
`npm run ear-training:build`. The ignored artifact now includes `flow.js`, the
existing `player.js`, editor/flow CSS, pins/hashes and notices. Flow keeps the
accepted sibling `../notation/score-renderer.js` as an external module: any
later publication must retain that renderer, CSS and complete Verovio vendor
cohort. It neither changes their bytes/pins nor bundles a competing renderer.
The complete on-demand site now contains both entry hosts; publication and
actual integrated acceptance remain owner-controlled gates.

Source-only hosts/tests may call `createExerciseFlow` with the accepted player
factory; `nextSeed` is a deterministic reproduction seam, not a learner picker.
Automated native desktop audio uses synthetic sample responses for lifecycle
checks, not a claim of heard phone audio/network/memory. The owner waived the
subjective melody audit only; integrated phone/editor, entry/operator and final
release acceptance remain .13–.15. Existing Practice/Auth/Warm Up and published
compatibility cohorts are untouched.
