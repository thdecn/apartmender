# MuseScore starter corpus

Five compact pairs cover the three fixture families in `sludge-2n4.2` /
[Apartmender issue 104](https://github.com/thdecn/apartmender/issues/104).
Each pair is an untouched MIDI and uncompressed UTF-8 MusicXML export from the
same authored MuseScore native score (`.mscx`). All music and metadata are
synthetic. The scores and exports are CC0 test data; no recordings are included.
These are original test inputs. Browser build output remains ignored.

## Origin and expectations

All scores use **60 quarter-note BPM, 4/4, score origin at MIDI tick zero**.
MIDI resolution is 480 ticks per quarter. Never shift the first attack to zero.
`manifest.json` separates written reference expectations from measured MIDI
events and records SHA-256/byte identities for every native score and export.
It is inspection evidence, not input to notation reconstruction.

| Pair | Written reference | Actual MIDI |
| --- | --- | --- |
| `silence` | One whole-rest measure, 4 seconds | No pitched events; non-pitched marker at 1919, end-of-track at 1920 (4 seconds) |
| `isolated-c3` | Whole-rest measure, then whole C3 in bass clef | Pitch 48; onset 1920, release 3743, end-of-track 3744 |
| `isolated-c4` | Whole-rest measure, then whole C4 | Pitch 60; same timings |
| `isolated-c5` | Whole-rest measure, then whole C5 | Pitch 72; same timings |
| `c-major-eighths` | C4 D4 E4 F4 G4 A4 B4 C5, eight eighth notes in one measure | Onsets 0, 240, ..., 1680; each release 227 ticks after attack; end-of-track 1908 |

The three isolated pitches check register coverage and preservation of the
initial **four-second silence**. They are variants of the isolated-note family,
not an expanded mixed-rhythm corpus. No pedal, articulation, swing, humanization,
count-in, tempo changes or repeats are authored. MIDI attack velocities are 80.

### Exported durations are not written durations

The source instrument explicitly uses the normal piano gate time of 95%.
This export places note-off one tick before that gate boundary: an eighth
note holds for `227/480` seconds (about 0.472917), not 0.5 seconds; an isolated
whole note holds for `1823/480` seconds (about 3.797917), not four seconds.
The MIDI timelines end at 3.975 seconds for the scale and 7.8 seconds for the
isolated cases, rather than the reference's four/eight seconds.

### A complete silent timeline

MuseScore 4.6.5 normally exports an all-rest score with end-of-track at tick 1.
The authored `silence.mscx` therefore includes a hidden rehearsal marker
(`timeline-end`) one tick before the bar ends: tick 1919 at 480 PPQ. MuseScore
writes it as a non-pitched MIDI marker and ends the track at tick 1920, exactly
four seconds. The MusicXML still contains one whole-rest measure. There are no
note-on or note-off events, extra measures or tempo changes.

This marker is part of the native source, not a byte patch to the export. Both
exports are retained untouched. The importer ignores marker text; its duration
comes from the raw MIDI event timeline, without reading reference expectations.
The regression requires the imported silent timeline to cover the full measure.

## Recorded export provenance

- MuseScore Studio **4.6.5**, build **653f38d**, macOS; exported 1 December 2026,
  with the silence pair regenerated on 2 December 2026 after adding its source
  marker (recorded on that fixture in the manifest).
- Native score format 4.60; one piano staff, General MIDI program 1.
- One batch job loads each `.mscx` once and exports both `.mid` and `.musicxml`.
- CLI flags: `--test-mode --sound-profile "MuseScore Basic" -j <job.json>`.
- Fresh temporary configuration for every reproduction. On macOS,
  `CFFIXED_USER_HOME` isolates application preferences/data; Linux uses the
  temporary XDG config/data/cache directories. User preferences are not reset.
- The source supplies all titles, composer (`Synthetic fixture`), rights,
  clefs, constant tempo/meter and piano gate time. No personal metadata is used.
- Exports are retained exactly as MuseScore wrote them. Encoding date/platform
  and layout details may differ on reproduction; event and written-structure
  checks remain exact. A version/build mismatch fails instead of refreshing goldens.

The installed CLI options and pinned exporter are authoritative; the general
[MuseScore CLI handbook](https://handbook.musescore.org/en_gb/appendix/command-line-usage)
contains legacy options absent from 4.6.5, including `--config-folder`.

## Inspect the original pair files

From `experiments/rec-demo`, after installing its locked dependencies:

```sh
npm run fixtures:inspect
node --test test/notation-fixtures.test.mjs
npm run fixtures:test:browser
```

The Node inspection validates all original byte identities and measured MIDI
pitch/onset/release/velocity/duration through the shared import boundary.
The Chromium/WebKit checks reopen the actual files with fresh browser state,
extract the reference's allowed timing through `importMidiPair`, and inspect
reference measures/rests/pitches/written durations separately on the evaluation
side. They verify the original files remain untouched and the handoff has only
reduced events plus allowed timing context. Install the pinned Playwright
browsers as described in the parent README when needed.

## Reproduce exports

Use the recorded MuseScore version/build and an **empty** output directory:

```sh
npm run fixtures:export -- .build/notation-lab-reexport
npm run fixtures:inspect -- --reexport .build/notation-lab-reexport
NOTATION_FIXTURE_EXPORT_DIR=.build/notation-lab-reexport npm run fixtures:test:browser
```

Set `MUSESCORE_BIN` to the MuseScore executable if it differs from the macOS
default `/Applications/MuseScore 4.app/Contents/MacOS/mscore` or Linux `mscore`.
The helper uses a fresh temporary profile, verifies the version/build, exports
both formats, then removes only that temporary profile. It refuses to overwrite
the original corpus or reuse a nonempty output directory. Reexports live under
ignored `.build/`; nothing is automatically committed or promoted to a golden.

The `--reexport` inspection intentionally permits changed export bytes while
checking original source identities and exact MIDI performance expectations.
Run the browser command as well to verify the reexported MusicXML's timing and
written structure. Deliberate source/export updates require inspecting both
formats and reviewing any new manifest identities and expectations.
