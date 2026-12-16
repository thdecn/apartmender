# Chopin hand-study edition

The Chopin Prelude in E minor, Op. 28 No. 4 keeps its permanent Piece slug and its 26 original hands-together PNGs. In Student Practice, an assignment for one hand uses editable single-staff notation. Written bar 0 is the pickup. Bar 25 is the ending. The cards run from 25 back to 0 and preview the next written bar’s downbeat, including the tied G♯ from bar 8 into bar 9. Both hands address the same edition and Student fingering history. Assigned-passage launch is tracked in Sludge Bead `sludge-8rs.10`.

The source is Magnus Lewis-Smith’s public-domain Mutopia edition after Peters (1879). The retained package includes the reference PDF, LilyPond score, native pitch/duration records and card fingering data. The final two bars place several right-hand notes on the lower staff. The single-hand transcription combines these with the right-hand melody. The left hand keeps the bass. Parentheses identify the original card suggestions. Personal edits address the pitched source note, including each member of a chord. [Source package](../../../artmended/chopin-op28-no4-prelude/) · [Mutopia edition](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=468)

## Reproduce the checks

From the repository root with its locked dependencies and Playwright Chromium installed, run the commands below. The first compares regenerated MusicXML with the published bytes and verifies the 602 pitched notes against the native source. The second rebuilds the index in Chromium and compares it byte for byte. The browser checks render every hand and written bar and exercise Student saves across reloads.

```sh
python3 tools/build-chopin-score.py
node tools/build-score-index.mjs chopin-op28-no4-prelude
npm run validate:catalog
npx playwright test e2e/chopin-hand-cards.spec.js e2e/student-fingerings.spec.js
```

## Owner rollout

Before enabling assigned Chopin hand practice, apply the Sludge migrations from PRs #57, #58 and #59 in order. Register this edition through the private operator function `app_private.register_fingering_edition_v1(slug, edition_id, manifest_sha256, pitched_note_ordinals)`. Take the first three values from this directory’s provenance. For the fourth argument, run `python3 tools/build-chopin-score.py --registration-inventory` from the repository root at the reviewed commit. It verifies both SHA-256 digests, independently enumerates every pitched note from the MusicXML (counting rests in the ordinal), compares its measure and note identities against the published index, and prints the JSON array only after they match. Verify the registration has 26 measures and 602 pitched targets. If already registered, verify its identity and inventory before proceeding.

Once the frontend and assigned-session launch support are available, enable `{left,right,together}` on the existing Chopin row in Sludge’s private `practice_piece_capabilities` table. Its written range is 0 through 25. PR #59 initially seeds only hands together for this Piece. Both operations belong to the backend operator.
