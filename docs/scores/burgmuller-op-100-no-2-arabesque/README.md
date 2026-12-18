# Burgmüller’s Arabesque, Op. 100 No. 2

The existing Piece retains its 33 hands-together images. A single-hand assignment uses this MusicXML transcription of the Artmender card edition. Written bars 1–33 include both pairs of first and second endings, each counted once. Each hand’s cue includes its leading rests and first sounding chord. Bar 33 has no cue. The left hand changes to treble clef in bar 17 and returns to bass in bar 20. Printed fingering digits retain the source assignments. Parentheses identify Artmender suggestions.

Bas Wassink typeset the public-domain Collection Litolff edition for Mutopia. The retained Artmender manifest records the original source and reference PDF digests. The bundled original LilyPond, extracted measure data and fingering records supply the reproducible transcription. [Source inputs](../../../artmended/burgmuller-op-100-no-2-arabesque/) · [Mutopia edition](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=203) · [Original card PR](https://github.com/thdecn/apartmender/pull/21)

## Verification and rollout

From the repository root, run the following with the locked dependencies and Chromium installed.

```sh
python3 tools/build-arabesque-score.py
node tools/build-score-index.mjs burgmuller-op-100-no-2-arabesque
npm run validate:catalog
npx playwright test e2e/arabesque-hand-cards.spec.js e2e/student-fingerings.spec.js
```

Before enabling separate-hand assignments, the Sludge operator registers this exact edition using `app_private.register_fingering_edition_v1`. Use the slug, edition ID and manifest hash in this directory’s provenance. For the fourth argument, run `python3 tools/build-arabesque-score.py --registration-inventory` to validate both digests and compare all 285 pitched ordinals across 33 measures against the MusicXML, counting rests in source order. Verify an existing registration before reuse. Enable left, right and together on the Arabesque row in `app_private.practice_piece_capabilities` when the supporting Student launch and frontend are available. The written range is 1–33.
