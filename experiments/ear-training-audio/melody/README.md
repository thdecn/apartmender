# Seeded melody-quality review — sludge-ri6.4 / Apartmender113

Bounded generation experiment. **The owner provisionally accepts the current
mechanically valid melodies and waives the up-front listening gate (5 December).**
No completed listening audit or validated musical-quality result is claimed.
No production Home entry, Student configuration, saved attempts or audio files.

Future [post-correct-answer melody-quality feedback](https://github.com/thdecn/apartmender/issues/126)
is tracked separately as `sludge-0xr`: offer a rating after a correct submission
and store feedback through separately scoped Sludge support. Rating scale,
payload, identity/privacy and retention still need design. This epic adds no
rating UI or database feedback writes. Its current no-attempt/history persistence
boundary and all mechanical generation/grading checks remain in force.

## Reproduce and inspect

From `experiments/ear-training-audio`: `npm ci --ignore-scripts`,
`node tools/review-pack.mjs` (verifies the committed corpus), `npm run build`,
then `npm run serve -- --host 0.0.0.0` on trusted Wi-Fi. Open
`http://YOUR_MAC_WIFI_IP:8780/ear-training-spike/editor/?review=melodies`.
Use the Mac's actual address/available port; keep the server running, Ctrl-C
stops it. No public tunnel, credentials or hosted operation is needed.

The review-only sample selector/Next button chooses a deterministic specimen,
not a learner key chooser. Reset selected sample reproduces it unchanged.
The existing plain editor and audio routes keep their accepted fixtures/defaults.
Use Replay original to hear the intended phrase after its key-appropriate cadence;
answer edits stay silent and only Check grades/plays the submitted snapshot.
Wrong positions are marked without fixes. Context is fixed across edits/replays.

[Corpus](review-pack.json) retains60 seeds/model examples: five allowed key
signatures in major/minor, both clefs and both exercise types, with natural and
raised-leading-tone variants for each minor combination. Regenerate deliberately
with `node tools/review-pack.mjs --write`; verify without that flag. `generate.mjs`
and the shared spelling model can recreate the MusicXML; the review route uses
the accepted Verovio engine to engrave it. There are no per-exercise recordings.
Each corpus specimen pins both seed and context: reproduce it with
`generate(specimen.seed, specimen)`. A bare seed instead chooses its own random
key/clef/type/form and is a different generation request.

## Proposed generation rules (provisionally accepted baseline)

Unsigned32 seeds drive an LCG; default generation samples uniformly from ten
keys and two clefs. Opening degree is tonic/third/fifth/upper tonic, with the
minor third in minor. Later notes can use the whole scale and constrained
non-signature pitches. A five-note interior walk samples moves -1/+1 twice as
often as -2/+2/-3/+3, and reverses with one/two steps after a diatonic third skip.
The last pair approaches a nearby tonic through degree7: natural minor uses
the unraised seventh; raised minor uses a semitone leading tone.

Reject fewer than three distinct pitches, spans above12 semitones, adjacent
intervals above7 semitones, or a5+-semitone leap without opposite-direction
recovery of at most4 semitones. This moves the octave window with the phrase;
it is not fixed tonic-to-tonic. Register is chosen for the clef, within editable
octaves3–5 for treble or2–4 for bass. Attempts are bounded at256 per seed.

Optional semitone approaches/borrowed inflections enter transcription in about
one quarter of attempts. These are candidate heuristics, not an assertion that
random constraints prove tasteful music. Minor degree6 may be raised, and major
third/sixth/seventh lowered, subject to spelling, approach and span checks.

Correction starts with signature-only notation and exactly one/two single-
semitone sounding mismatches. Raised-minor leading tone counts as one. Select
additional chromatic changes at final occurrences of their letter+octave, so
repair does not silently alter a later correct note. Reject double accidentals,
extra collateral mismatches, unrepaired carry or the above phrase violations.
The retained repair operations are checked through the real spelling model;
that author corpus is separate from wrong-note-only learner feedback.

The natural/raised distinction and minor-tonic/major-dominant cadence follow
[Open Music Theory's minor-triad explanation](https://viva.pressbooks.pub/openmusictheory/chapter/triads/).
The concrete weights, phrase filter and inflections are our proposed experiment,
not quotations or standards from that source. The owner accepts them provisionally
for this epic without claiming their musical quality was independently assessed.

## Optional listening review

The owner replaced this mandatory listening review with provisional acceptance.
The protocol below remains available for diagnostics; completing all60 examples
is not a current merge/closure requirement. Future feedback is outside this epic.

Listen through the corpus across all ten keys, treble/bass and minor forms.
For each sample or group, retain its ID/seed and say whether tonal center,
beginning/ending, steps/skips and chromatic motion sound plausible. Name awkward,
monotonous or unidiomatic examples so the same seed can be revised/replayed.
Inspect the initial notation and accidental-only repair, including any repeated
letter/octave carry. Model/canonical notes in the author corpus are available
for score verification; the exercise itself does not reveal the fixes.

Check original/cadence versus Check-only answer playback, stable replay after
silent edits, Stop/new sample/background cancellation and tempo without pitch
change. Report actual device/OS/browser/revision and audible observations; old
phone reports are not relabelled a new musical review. The safe editor report
adds specimen metadata without storing attempt notes/history. No in-app verdict
is persisted; return the review in the issue/chat.

The melody review loads the reusable zones needed for MIDI35–84, including
cadence and all allowed editor accidentals. Preset coverage is mechanical;
new-zone download, actual phone memory/latency and sample quality remain actual
observations, not inferred from synthetic browser audio. Existing licenses,
source pins and notices remain in the parent README/build.

## Local preparation evidence — 5 December 2026

The mechanical suite passes16 Node checks, including3000 seeded contexts,
all60 corpus reproductions, pitch/carry/repair, fixed rhythm/span and minor
cadence constraints. Chromium and WebKit each pass15 experiment cases: all60
initial and60 canonical author scores actually engrave per engine, plus selection,
repair, reset/loading cancellation, viewport fit and accepted editor/audio cases.
No browser cases are skipped or claimed as heard physical-phone evidence.
Frontend Node passes220 with one existing opt-in skip; catalogue6/157 validates.
Production docs/runtime/edition bindings are unchanged by this experiment.

`npm run probe:melodies` separately fetched33 commit-pinned real AAC assets
(4,388,375 encoded bytes) and decoded33 nonzero buffers in EACH native desktop
Chromium/WebKit engine. Verified cached bytes were supplied to the browser probe;
this proves neither phone networking/CORS, heard piano quality, latency nor
device memory. The old14-sample probe remains historical. Current proof is in
`evidence.json`; generated bundles, sample caches and temporary captures stay
ignored. A first browser attempt hit a test-fixture timeout; the corrected
visibility assertion passes in final runs and that earlier result is retained.

The corpus's PENDING quality field records its pre-decision generation snapshot;
current owner policy is recorded here, in evidence.json, issue113 and Beads.
Keep .4/#113 OPEN until fresh review of this handoff revision and incorporation.
Production models/UI, public/Student entry, backend configuration and operator
rollout remain separate gated children. Rhythm dictation, adaptive learning,
full-piece playback and saved learning history remain deferred.
