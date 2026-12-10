# Ear Training MVP: agreed requirements and spike decisions

Status: requirements and upfront decisions retained on 6 December 2026 for
[issue #114](https://github.com/thdecn/apartmender/issues/114) / `sludge-ri6.5`.
The three upfront experiments are accepted/incorporated. This documentation
does not ship the production feature, enable a Student, or approve deployment.

## Sources and authority

The owner-approved interview requirements and later decisions live in Sludge
Beads epic `sludge-ri6`. This document retains their frontend feature snapshot
and accepted technical findings so Downloads and temporary worktrees are not
required to recover them. The 5 December melody policy below supersedes older
requirements for subjective listening; it does not relax mechanical constraints.

Follow the existing [domain and backend authority](agents/domain.md): Ember
remains the broader product vocabulary/specification reference; Sludge owns
backend contracts, persistence, authorization, migrations and privileged
operations. This feature snapshot introduces no product-wide vocabulary or
backend contract. Apartmender owns the browser experience and static assets.
Beads owns selection, dependencies and overall status; linked GitHub issues
retain repository-specific specifications and acceptance discussion.

The original rough proposal was clarified during the interview: existing-Piece
playback is excluded, later pitches are not limited to the tonic triad, opening
notes need not be tonic, editable placeholders are sounding notes, toolbar input
replaces dragging, and correction audio may be chromatic against signature-only
notation. The requirements below retain those final decisions.

## Experience and persistence

Provide mobile-first, generated single-measure melodic transcription and
accidental-correction exercises. Learners can already read both staves and key
signatures; the exercises teach listening rather than notation literacy.
Existing-Piece/Practice Card playback is outside this epic.

Exercises and correctness feedback are ephemeral. Generate a new example only
when starting another exercise; replay, editing, Check and revision retain the
same example, key and clef. Keep canonical notes, editable answer and last
submitted snapshot separate in memory. Do not save attempts, progress, ratings,
learning history, exercise recordings, Practice records or timing.

The only new durable state in this epic is Student entry configuration. Reusable
instrument samples may be downloaded/cached; this is not saved exercise audio or
an offline feature guarantee. Preserve existing Warm Up, Practice, Auth,
Assignments, unacknowledged Practice and offline-client behavior.

## Public and Student entry

Public Home always offers Ear Training. Public exercise use initializes no Auth
or Supabase operation, makes no Auth/Supabase/private-data requests, and neither
reads nor writes private/authenticated state. Preserve the accepted public root
at `/apartmender/`; this work does not introduce a `/general/` relocation.

Authenticated Student entry is controlled by its own per-Student Boolean,
default false for existing and new Students. Both entries offer the same
ephemeral exercises. The Boolean affects Student-page visibility, not public
availability or saved learning progress; it is separate from Warm Up enablement.

An authorized Supabase operator manages it manually. There is no new Teacher or
Student settings screen, browser write capability or privileged browser credential.
Sludge must supply accepted additive storage/read support before Apartmender
consumes it. Coordinate with the explicitly shaped
[browser contract](https://github.com/thdecn/Sludge/blob/main/docs/apartmender-browser-contract.md)
and [Student ownership contract](https://github.com/thdecn/Sludge/blob/main/docs/student-ownership-contract.md);
do not silently extend existing Student responses or invent a wire API here.
Operator rollout remains owner-controlled.

## Shared musical requirements

- Randomly select major/minor keys with at most two sharps or flats. The current
  allowed set is B-flat/F/C/G/D major and G/D/A/E/B minor; no learner key chooser.
- Randomly select treble/bass clef and a suitable register; no learner clef chooser.
  Preserve that context throughout the example.
- Include natural minor and idiomatic raised leading tones, without requiring a
  raised leading tone in every minor example. Permit tasteful non-signature
  pitches/modal inflections without adding mode-identification exercises.
- Bound the total lowest-to-highest span to twelve semitones. Move the range with
  the phrase; it is not a fixed tonic-to-tonic window and may cross the tonic.
- Seek a recognizable tonal center, sensible steps/skips and plausible beginning
  and ending. Numerical weights were not interview requirements; the accepted
  experimental baseline and its provisional quality policy are recorded below.

## Melodic transcription

Use eight eighth notes in one 4/4 measure. Rhythm is supplied, not edited or graded.
Choose the opening pitch from tonic, tonic-triad third, fifth or upper tonic;
the third follows major/minor. Later pitches can use the broader scale and
permitted inflections, rather than only the tonic triad plus leading tone.

Reveal the correct first pitch and lock it. Initially place all seven editable
notes at that same pitch and octave with the supplied rhythm: actual sounding
answer notes, not rests or hidden staff positions.

Select a note and use controls beneath the score: C D E F G A B, octave down/up,
and flat/natural/sharp. Update notation immediately and retain stable note
identity, latest selection and focus through re-engraving. Precise dragging or
clicking a destination pitch is not required. The accepted prototype supplements
engraved-head selection with eight numbered note targets and wrapping controls.

Natural explicitly cancels a signature accidental. A separate Follow key
signature action clears an edit back to signature behavior; Natural must not
double as that reset. Changing letters follows the signature by default. Ordinary
implicit notes inherit an earlier accidental for the same letter and octave in
the measure; resetting a particular note may require an explicit sign to restore
its signature pitch after a carried accidental.

Grade the resulting sounding pitch, including octave, at each position. The
first reference stays locked; spelling alone and rhythm do not determine grading.

## Accidental correction

Original audio is the intended melody, which may contain chromatic pitches.
Initially display the key signature and signature-only notes without inline
accidentals that reveal the discrepancies. After resolving notation, exactly
one or two sounding note events differ from the canonical audio, each by one
semitone. Reject generated challenges that fail this condition.

Allow selection of any note and accidental-only editing: flat/natural/sharp and
Follow key signature. No letter or octave editing is needed. Compare resolved
sounding pitches, not glyphs. Account for ordinary within-measure carry scoped
by letter and octave, including later notes affected by an edit. Reject hidden
collateral mismatches and double-accidental requirements; verify that actual
editing operations can repair the intended one/two mismatches.

## Playback, Check and lifecycle

Use sampled piano playback with tempo control and Stop. Original playback and
unlimited replays of BOTH exercise types start with a brief I–V–I cadence;
the accepted minor implementation uses minor tonic/major dominant (i–V–i).
Replay always uses the unchanged canonical phrase, never the editable answer.

Editing is silent, including after an earlier Check. Check snapshots the current
answer, grades it and plays that submitted snapshot without cadence. Mark wrong
positions without revealing correct pitches or fixes. Each subsequent revision
stays silent until Check again. Do not offer note audition or an answer-playback
path that bypasses Check. Further edits cannot mutate already scheduled audio
for the submitted snapshot.

Stop or replace owned schedules/voices cleanly on Stop, replay, navigation,
backgrounding or a new exercise; stale asynchronous loading cannot start notes
later. Tempo changes affect timing, not pitch. Respect gesture-required audio
startup and asynchronous readiness; report loading/failure honestly and allow
retry. Do not generate/store an MP3/WAV or other recording for each exercise.

## Accepted upfront findings

Accepted `main` for this retention work is
`11c41c9f81d127e4e7441ab58f33a7f7b87ebd79` (PR125). Its complete tree equals
reviewed head `4e24a4fe35e82e62b2c01b80fa8cd20a9787e547`. The source on accepted
main, rather than a stale saved checkout or former reconstruction worktree,
is the integration baseline. Later work must verify its current accepted base.

| Bead / specification | Incorporated PR | Accepted finding |
| --- | --- | --- |
| `.2` / [#111](https://github.com/thdecn/apartmender/issues/111) | [PR123](https://github.com/thdecn/apartmender/pull/123), `890e190` | Reuse sampled-piano loading, normalized events, snapshots and cancellation seams. |
| `.3` / [#112](https://github.com/thdecn/apartmender/issues/112) | [PR124](https://github.com/thdecn/apartmender/pull/124), `5f3cbbf` | Reuse generated-measure rendering, selection and proposed toolbar/layout. |
| `.4` / [#113](https://github.com/thdecn/apartmender/issues/113) | [PR125](https://github.com/thdecn/apartmender/pull/125), `11c41c9` | Reuse the bounded seeded generator/repair baseline with provisional melody acceptance. |

The owner accepted bounded audio/editor behavior on 4 December using the
reconfirmed iPhone 14 Pro / iOS 26.6.1 / Safari 26.6.1. Raw safe reports and a
separate post-fix owner server-refresh observation were not supplied; no exact
per-case measurements or broader device/browser certification are inferred.
The missing-asset server crash has a separate real-HTTP regression/fix.

### Renderer and sampled piano

Reuse the accepted [MusicXML/Verovio renderer](notation/score-renderer.md),
specifically `createGeneratedMeasureRenderer` in
[`score-renderer.js`](notation/score-renderer.js). It shares engraving,
note hit targets, selection/focus and request lifecycle; it is not a copied
fingering editor or a registered Piece. Keep pitches/spelling/octaves, stable
IDs, onsets, durations and measure boundaries independent of renderer/player.
Derive MusicXML and playback events from the same model, rather than recovering
canonical answers from edited notation. MIDI conversion was a candidate, not a
requirement: the accepted spike schedules normalized events directly.

The [pure exercise model](ear-training/exercise-model.md) retains the production
data/answer boundary for #115; it does not activate a player, generator or entry.
The [controlled mobile editor](ear-training/notation-editor.md) integrates
selection and silent pitch controls for #119 without adding a live entry.
The [shared exercise flow](ear-training/exercise-flow.md) connects generation,
silent editing, original replay and Check for #120. The [entry hosts](ear-training/entries.md)
wire the public Home and default-off Student tile to that same flow for #121.
The [sampled-piano transport](ear-training/playback.md) extracts the accepted
playback path for #116 without activating a production entry.

The accepted piano path uses `smplr` 1.3.0 and commit-pinned Splendid Grand Piano
samples. Preserve [source pins, licenses, notices and loader limitations](../experiments/ear-training-audio/README.md#candidate-decision-and-provenance).
Verovio 6.3.0 modules, source, fonts and notices remain together under the existing
distribution contract. Build bundles on demand from source/pinned lockfiles;
do not commit generated snapshots or replace published compatibility cohorts.
Reuse seams; the original numeric controls and fixed C/G-major fixtures are
throwaway diagnostics, not the production exercise interface or generator.

### Generator baseline and evidence limits

The [seeded transcription generator](ear-training/transcription-generator.md)
integrates the accepted melodic baseline for #117 without adding a live entry.
The [accidental-correction generator](ear-training/correction-generator.md)
shares those phrase heuristics and validates sounding mismatches and repair.

The [generator findings](../experiments/ear-training-audio/melody/README.md)
retain the deterministic 60-case seed-plus-context corpus, generation weights,
256-attempt bound, register/span/interval/recovery filters, natural/raised minor
forms and carry-safe repair operations. Preserve reproducibility and rejection
checks when integrating. The reviewed baseline favors steps, purposeful skips
and tonic endings; these concrete choices are provisional implementation
heuristics, not universal music-theory requirements.

Its mechanical evidence includes 3,000 seeded contexts and actual engraving of
all 60 initial and canonical author scores per desktop engine. A separate probe
decoded 33 pinned AAC assets (4,388,375 encoded bytes) in desktop Chromium/WebKit
from verified cached responses. Automated engraving, synthetic browser audio and
desktop decode do not prove heard phone quality, phone network/CORS, cold latency
or device memory. Retain the detailed [audio evidence](../experiments/ear-training-audio/evidence/local-verification.json),
[editor evidence](../experiments/ear-training-audio/editor/evidence.json) and
[melody evidence](../experiments/ear-training-audio/melody/evidence.json) with
their historical source revisions; older dated pending statements do not undo
the later owner acceptance recorded in the linked issues and this snapshot.

## Owner melody policy and future feedback

On 5 December the owner waived the upfront subjective listening audit of all
60 examples and provisionally accepted the current mechanically valid melodies
and heuristics. This also supersedes a mandatory subjective melody audit at
final `.15`; no listening pass or independent musical-quality validation is
claimed. The corpus's raw `PENDING` field is its earlier generation snapshot.
Mechanical pitch/rhythm/range/key/clef/carry/repair checks, actual integrated
audio/editor usability, code review and owner incorporation/rollout gates remain.

Future [issue #126](https://github.com/thdecn/apartmender/issues/126) / `sludge-0xr`
tracks offering a melody-quality rating after a correctly submitted answer and
storing feedback through separately scoped Sludge support. It is outside this
epic and unimplemented. Rating scale, optional/skip behavior, idempotency,
reproducible melody/version reference, identity/privacy and retention need later
design. Those future questions do not block this MVP or authorize ratings,
database feedback or saved attempts here.

## Remaining delivery and deferred scope

The interview's product questions are settled. Production models, playback,
generators, mobile editing, lifecycle/Check, Student configuration, public/Student
entry and operator rollout remain dependency-gated children of `sludge-ri6`.
This document adds no implementation permission, flag value, API or deployment
claim. Additive Sludge support must be accepted before frontend consumption;
preserve supported cached clients and existing response/authorization contracts.

For source/document work retain a focused tested draft PR and fresh independent
HIGH Standards/Spec reviews of the full current-head diff. Fix/test/push/review
until both axes have zero outstanding findings; later source edits invalidate
clearance. Owner review/merge and actual integrated device/operator/release
acceptance remain separate. The existing routine retains its two-distinct-Beads
per Brussels-day cap; this document does not configure or expand that routine.

Final acceptance needs honest integrated phone audio/notation usability and
Practice/Auth/Warm Up/Assignment/offline regressions, reviewed release/rollback
instructions and owner-controlled publication. Accepted prototype observations
are inputs to that gate, not evidence that the full feature is shipped.

Rhythmic dictation is deferred: one repeated pitch or clave-like sound entered
on a rhythm staff, with rhythmic cells/meter/controls/grading still unspecified.
Anki-inspired adaptation for intervals/rhythmic cells and saved learning history
are also future scope, with Sludge owning persistence. Existing-Piece/full-piece
or multi-measure playback, ongoing accompaniment, explicit mode identification,
answer highlighting during playback and advanced adaptive generation remain
outside this release.
