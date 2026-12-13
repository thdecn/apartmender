# MIDI laboratory verification

## Reproduce the report

From the repository root on macOS or Linux, install the locked demo dependencies and browsers once.

```sh
npm ci --prefix experiments/rec-demo
npm ci --ignore-scripts --prefix tools/ear-training
cd experiments/rec-demo
npx playwright install chromium webkit
```

From `experiments/rec-demo`, run the verification and open its local HTML report. Run the repository-wide `npm test` separately because its build tests replace the local preview directory.

```sh
npm run lab:verify
npx playwright show-report
```

The command builds the demo, checks the original files and runs a required recording control on both browsers before the [four lab suites](../package.json). The recording result appears in the terminal. In the HTML report, open **compare every starter pair** for five labelled desktop screenshots from the actual lab. Under each **MIDI reconstruction** result, `structure.json` contains independent reference and generated pitch, onset, duration, written note type and dot count, bar and voice durations, and the silence false-positive count where applicable.

## Starter results

The 13 December 2026 run used the demo from Apartmender main `9f21867` with these verification tests. All five pairs use 480 ticks per quarter, 60 quarter-note BPM, 4/4 and MIDI tick zero as score origin. Both engravings rendered in Chromium and WebKit.

| Original pair | Imported MIDI events and actual timing | Reconstructed notation |
| --- | --- | --- |
| Silence | 0 events over 4 s | 1 complete rest bar, **0 false-positive pitches** |
| Isolated C3, C4 and C5 | 1 event per pair, MIDI 48, 60 and 72 respectively. Attack at 4 s and release at 3743/480 s | 1 full rest bar, then 1 whole note at the matching pitch |
| C-major eighths | MIDI 60, 62, 64, 65, 67, 69, 71, 72. Attacks every 0.5 s starting at zero, each held for 227/480 s | 8 eighth notes from C4 to C5 in 1 bar |

Every generated bar and each voice in it spans four quarters. The comparison uses sounding pitch, onset, duration and the written type and dots of every pitched note read independently from the reference and generated notation. Original file identities are checked separately. For export provenance and the short-release convention see the [fixture notes](../fixtures/notation-lab/README.md).

The bypass check changes reference voice, staff, spelling/pitch and written duration while keeping the MIDI and known timing fixed. It compares the reduced generator input and the resulting indexed measures. The file-picker run inspects events and both labelled engravings, retries bad input and a renderer failure, and observes no model worker or model download. Reopening a saved bundle in a fresh browser context reproduces the source files and musical structure. The recording control takes one synthetic microphone recording through both local engines and displays each result.

A separate two-take WebKit check previously intermittently observed an open synthetic audio context after recording. The one-take recording control in this suite covers a different scenario. Physical-phone audio, acoustic accuracy, mixed rhythms, triplets, ambiguous articulation, polyphonic repertoire and model ranking are outside this result.

## Owner readability review

Open the five labelled screenshots above, or run `npm run serve` from `experiments/rec-demo` and open [the local recording demo](http://127.0.0.1:4178/apartmender/rec-demo/). Choose **Open MIDI laboratory**, select the matching `.mid` and `.musicxml` from [the fixture directory](../fixtures/notation-lab/), then **Compare scores**. A wide window shows both scores side by side. Use **Score zoom** for detail. To repeat from a single file, choose **Save experiment bundle**, open a fresh lab page, select the JSON under **Or reopen an experiment bundle**, then choose **Open bundle**.

Owner verdict pending for all five pairs. Can you read the silent bar, the initial rest and note in each register, and the scale rhythm and beaming comfortably? Are the generated grand staff and rest placement musically acceptable? Record your verdict in [issue #148](https://github.com/thdecn/apartmender/issues/148) or the routine chat. For any change, name the pair, bar and staff and describe what you would prefer. The final Bead stays open for this feedback and owner incorporation.
