# Basic Pitch listening experiment, round 1

On 21 December 2026 the owner reported an unplayed low C and multiple attacks where C and G had each been played once. The two home recordings sounded quiet, and the owner preferred Magenta overall. The screenshots label neither the engine nor the take. Those observations motivated a higher Basic Pitch onset threshold. Round 1 awaits listening feedback. [Tracking issue #176](https://github.com/thdecn/apartmender/issues/176)

## Fixed inputs and settings

Used the full two original home WAVs, nine Julian Lambert Grade 1 chapters, and two K. 545 performances. Both passes used identical WAV bytes, Chromium's recording-demo resampler at 22,050 Hz, and identical resampled PCM hashes per take. No amplification, trimming, tempo adjustment or grid snapping. The home MIDI exports use 90.5 BPM and 4/4. The external exports use a 120 BPM audition grid, 3/4 for A3 and 4/4 otherwise. These grids preserve elapsed time and make no claim about performed meter or tempo. [Lambert chapters](https://www.youtube.com/watch?v=ML2lt5IXIzw) · [William Zhang](https://www.youtube.com/watch?v=1gRxxt4fYO4) · [BachScholar](https://www.youtube.com/watch?v=0G-Cl-xu3VQ)

The accepted source is Apartmender `370dc07326cc42b11cfb1b76077edefbf4a1f729`. The comparison used its equivalent PR #175 build `e5e707f180c48586`, Basic Pitch 1.0.1 and TensorFlow.js CPU 3.21.0. Baseline onset is 0.25. Round 1 changes only the onset threshold to 0.50 in the local inference worker. Both retain frame threshold 0.25, minimum note length 5 frames, and the library defaults for inferred onsets and remaining-energy note extraction. The Magenta reference files for the two home takes come directly from the accepted comparison. [Worker settings](../src/inference-worker.mjs) · [MIDI exporter](../src/performance-midi.mjs)

## MIDI exports

Counts are exported note attacks. A smaller count alone does not distinguish an eliminated false attack from a lost real one. Every MIDI was decoded and checked against the engine's pitches, onsets and releases at MIDI tick resolution. Both home baselines reproduced the accepted .3 MIDI files byte for byte. The WAV column gives the first 12 hex digits of SHA-256. The full hashes identify the WAV, the shared model input and both MIDIs for each row. Local audition JSON files also retain the timed note events. [Full results and hashes](basic-pitch-round-1.csv)

| Take | WAV SHA-256 prefix | Baseline | Round 1 |
| --- | --- | ---: | ---: |
| Home 1 | `10d32118e5bf` | 61 | 38 |
| Home 2 | `5b42a034f106` | 49 | 34 |
| A1 - Allegretto in C | `a04c05c1e644` | 207 | 163 |
| A2 - Dragonflies | `95ef82714c7b` | 221 | 141 |
| A3 - Minuet in C | `7bd448b4c591` | 183 | 127 |
| B1 - Fresh Air | `fa06d06e6dcb` | 389 | 251 |
| B2 - A Morning Sunbeam | `55b60b859d3e` | 403 | 251 |
| B3 - The Quiet Wood | `c8705af384de` | 160 | 118 |
| C1 - Virginia Hall | `8ba1f1380721` | 273 | 191 |
| C2 - Sneaky Business | `b4e3a8e984a4` | 514 | 294 |
| C3 - Little Whale Explores the Calm Sea | `4e56ca1e8cc2` | 386 | 257 |
| K545 - BachScholar - Super Slow | `b86105647baf` | 3673 | 1806 |
| K545 - William Zhang | `27cfdf9f7692` | 3560 | 1805 |

The take 2 count for MIDI 48 fell from 8 to 5 attacks, MIDI 72 from 9 to 5, and MIDI 79 from 2 to 1. For example, the two attacks of MIDI 79 at 2.15 and 2.25 s became one at 2.15 s. MIDI 36 in take 1 persisted at 7.64 s. Use key numbers or timestamps when comparing to a piano roll because octave labels depend on the display convention. Some suppressed attacks may be genuine.

On A3, 20 baseline and 12 round-one events used a pitch absent anywhere in the 16 written bars of Reinagle's Op. 1 No. 10. This check is independent of the tempo and repeats. The three written G4 quarter notes in bar 2 offer a positive control for intentional repeats. Both passes retained three MIDI 67 attacks at 3.68, 4.08 and 4.47 s. These two checks do not measure accuracy over the whole performance. [Historical score, printed page 4](https://archive.org/details/hartley00535538/page/n261/mode/1up)

## Audition and reproduction

On the capture Mac open `~/Music/Apartmender/Basic-Pitch-86p.4/round-1/`. The external recordings stay in the local example library; the original WAV links in their audition folders point there. Each take directory contains `original.wav`, `baseline.mid`, `round-1.mid` and both JSON event lists. The home folders also contain `magenta-reference.mid`. Place the original audio and the MIDIs at project start, set the project to the export tempo above, and use the same piano patch for both MIDI tracks. Solo each against the original. For the home takes listen for the low C, extra C/G attacks, lost soft entrances and genuine repeated notes. Use A3 or a Mozart passage to hear whether the higher threshold preserves the faster runs.

To repeat manually, build the locked demo at the accepted revision, open **Compare saved takes**, select the identified WAV, set the same timing grid, and export the Basic Pitch MIDI and comparison details. In a separate local build, change `thresholds.onset` in the inference worker from 0.25 to 0.50 before rebuilding and repeat on the same WAV. Compare event times measured from WAV sample zero.

The first change uses one of three allowed rounds. The next decision is the owner's GarageBand verdict, including a take and timestamp for any remaining error or lost note. An accepted setting can then be recorded, or the listening evidence can guide a second trial. The released demo still uses its baseline setting.
