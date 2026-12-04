# Mobile note editor prototype — sludge-ri6.3 / Apartmender112

Question: can a phone user reliably select an engraved note, enter letters,
octaves and accidentals, and distinguish Natural from Follow key signature?
This is a bounded, throwaway validation page. **Actual owner phone usability
of this editor is pending.** PR123's accepted audio observations do not test it.

## Run from the reviewed checkout

From `experiments/ear-training-audio`, run `npm ci --ignore-scripts`, then
`npm run build` and `npm run serve -- --host 0.0.0.0` on trusted Wi-Fi.
Open `http://YOUR_MAC_WIFI_IP:8780/ear-training-spike/editor/` on the phone.
Use the Mac's actual active-interface address (`en1` on the last session),
not phone loopback. Keep the server running; Ctrl-C stops it. No public tunnel,
login, Supabase operation or database migration is involved. Nothing is linked
from production Home. The build remains ignored and reproducible from the lock.

## Proposed interaction and limits

The selectable SVG and its selection/focus/lifecycle machinery are shared with
the accepted score-card renderer through a narrow generated-measure adapter.
There is no copied fingering editor, registered edition or fingering save.
Eight large numbered buttons supplement tapping the engraved heads. Letter
buttons sit below the score; octave and accidental controls stay in normal
document flow and wrap on narrow screens. The selected note has an orange head
and frame; keyboard focus has a distinct dashed frame. This layout is proposed,
not an owner-validated production design. Scrolling is allowed in landscape.

Fixtures deliberately stay G-major/treble with eight eighth notes. Transcription
starts all seven editable notes on the locked G4 reference. Letter changes
follow the signature; octave3–5 controls preserve spelling. Natural explicitly
cancels a signature; Follow key signature restores it, with an explicit sign
when an earlier accidental carries. Ordinary implicit notes inherit earlier
accidentals of the same letter AND octave. Editing/re-engraving preserves IDs
and the latest selection. Correction hides letter/octave controls; its two F4
events begin F-sharp under the signature, but the canonical audio has F-natural.
One Natural edit on the first F carries to both; resetting it restores both.
This is a semantic test fixture, not an accepted melody-quality decision.

Canonical pitches, editable spelling and frozen Check snapshots stay separate
in memory. Edits are silent, even after Check. Check grades sounding MIDI pitches
including carry/octave, plays only that snapshot without cadence, and identifies
wrong positions without revealing fixes. Both originals/replays use the same
unchanged canonical phrase with a G-major I–V–I cadence. Stop, new example,
background and navigation cancel owned audio. Tempo affects time, not pitch.

The shared PR123 player/sample-loader guard is reused; the editor additionally
loads the zones needed for C3–B5 with single accidentals and the cadence. That
requires more reusable samples than the old C4–C5 audio fixture. No cold-phone
latency, transfer-size, memory or offline guarantee is inferred from desktop
tests. Player/sample licenses and commit pins remain in the parent README and
built notices; Verovio modules, source and notices stay together. The original
audio page retains its old sample subset and default C-major cadence.

## Actual phone checklist and acceptance (pending)

Record exact phone/OS/browser, source revision, connection and date; reconfirm
the previously logged device metadata if unchanged. On the physical phone:

1. In Transcription, tap each engraved head and the numbered alternatives.
   Selection follows the intended note. Select note1: the reference cannot edit.
2. Select another note; try C D E F G A B, octave down/up, Flat/Natural/Sharp and
   Follow key signature. Changes appear immediately without audio. Selected note
   and focus remain coherent through rapid edits and switching notes.
3. Specifically change a note to F: it follows G-major's F-sharp. Natural changes
   it to F-natural; Follow key signature restores F-sharp. These differ visibly.
4. In Correction, letter/octave controls are absent. Select note3 and Natural:
   both F4 events sound natural by carry. Check reports all correct. Restore
   Follow key signature: Check marks notes3/4 wrong, without showing fixes.
5. Replay original before/after edits: same original and cadence. Check plays
   only the submitted answer; later edits stay silent and do not rewrite that
   scheduled snapshot. Stop, new example and background prevent stale audio.
6. Try portrait/landscape, scrolling, actual note targeting and toolbar reach.
   Report clipping, confusing feedback, small targets or other friction honestly.
7. Refresh; the fixture resets with no saved answer/history. Collect
   **Show safe editor report** plus your actual touch/readability/audible verdict.

Automated narrow-screen/touch/browser checks are supplementary. Keep .3/#112
OPEN pending actual owner usability findings, selected integration/layout
decisions, fresh HIGH review and owner incorporation. .4 and production remain
behind their dependency gates. Production random keys/clefs, musical-quality
generation, Student flags and public integration belong to later Beads.

## Local preparation evidence — 4 December 2026

[Evidence](evidence.json) retains12 Node passes (six editor semantics plus the
six accepted playback/server checks),11 experiment browser passes per engine
(six editor cases plus five accepted audio cases), and25 shared-renderer/public
Practice/descriptor cases per engine. Chromium and WebKit have no skipped,
failed or flaky cases in these final runs. Root frontend Node tests pass220
with one existing opt-in skip; catalogue6/157 passes against accepted main.
The generated score uses1000-unit page width for phone readability; existing
card engraving settings are unchanged. Visual inspection used390px emulation,
not an actual owner device. Targets also fit320px and844px automated layouts.

Initial integration checks caught missing `.js` MIME support in the local server
and the need to align the public pilot pin with the rebuilt descriptor. Both
have failing-before/passing-after regressions. The shared renderer's authored
source digest changes, so descriptor/catalogue/pilot bindings advance together;
accepted score, index, PNG identity and archived cache cohorts are unchanged.
The original PR123 evidence remains pinned to its historical source revision.

The pinned smplr preset covers all editor pitches47–84. This editor requests27
sample zones at velocity80, versus14 in the old audio probe; actual new-zone
download/phone latency and memory are not measured here. Synthetic WAV browser
responses test lifecycle; they do not prove the real new sample files or phone
audio. The accepted14-sample probe is not silently relabelled as a new27-sample
probe. Actual editor touch/readability/audible findings and approval are pending.
