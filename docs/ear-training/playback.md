# Sampled-piano transport — #116 / sludge-ri6.7

`playback.js` consumes copied normalized `{midi, beat, beats}` events from the
accepted exercise model. Chords share onsets; rests are gaps. `planPlayback`
converts beats to seconds at 60–160 BPM without changing pitches. Pass
`cadence: {key, clef}` only for canonical original playback/replay of either
exercise kind. It adds the accepted three-beat I–V–I (minor i–V–i) voicing;
submitted Check events have no cadence. Snapshotting happens before loading.

The transport knows no answer-editing or Check authorization. The subsequent
controller must supply `originalEvents(exercise)` for Replay, and only a
`submitAnswer(exercise).events` snapshot for Check. Every edit remains silent.
On source replacement/new exercise/navigation call `stop()`; call `dispose()`
when leaving the owner. Stop/replay fence stale loading and cancel scheduled
voices. One ready instrument is reused; a failed instrument is discarded for
the next explicit gesture. States are stopped/loading/scheduled/error/disposed;
scheduled is not a claim that the user heard sound or that playback finished.

## Browser artifact

Run `npm ci --ignore-scripts --prefix tools/ear-training`, then
`npm run build --prefix tools/ear-training`. This builds the browser ESM at
`tools/ear-training/.build/site/ear-training/player.js` with its notices and
integrity descriptor. Import `createPianoTransport({onState})` from that artifact;
its `play(events, {bpm, cadence})` must run directly from a user gesture. Import
and construction are silent. Its browser owner stops on pagehide/background
and removes those listeners on disposal. Existing published cohorts/entries
are unchanged; later entry/release work must incorporate this on-demand build.
Do not serve the bare-import `piano.js` as an unbundled browser entry.

The package lock pins **smplr 1.3.0** (MIT, upstream danigb) and esbuild 0.28.2.
The artifact retains supplied smplr README/package metadata and bundled legal
comments. Reusable Splendid Grand Piano samples pin
`009793ebf849aee57f9a213aeaf8f2d1e2178f4f` in
`smpldsnds/sfzinstruments-splendid-grand-piano`; that upstream attributes the
AKAI piano recordings as public domain. The accepted spike's AAC-first/Ogg
fallback and actual-buffer completeness check are retained. The instrument
loads supported MIDI 24–108 at velocity 80, including later source changes;
these are instrument samples, never stored exercise recordings.

Cold loading needs external network/CORS and decoded memory. Reuse is within
the ready instrument, not an application offline/cache promise. The historical
iPhone 14 Pro / iOS 26.6.1 / Safari 26.6.1 observation belongs to the bounded
spike. Synthetic browser samples/tests establish lifecycle behavior only;
integrated phone audio, cold loading/memory, mute policy and owner release
acceptance remain later gates. No Auth, Supabase, private state, Practice,
attempt/rating persistence or production entry is added here.

## iPhone Silent Mode

During integrated rollout, the owner confirmed that playback reported started
but remained inaudible with iPhone Silent Mode on; turning Silent Mode off
restored audible playback. If this occurs, turn Silent Mode off and check media
volume before replaying. A scheduled state alone does not establish audibility.
