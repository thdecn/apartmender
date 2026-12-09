# Accidental-correction generation — #118 / sludge-ri6.9

`generateCorrection(seed, options?)` returns an immutable production exercise
with eight eighth notes, signature-only initial notation and exactly one or two
one-semitone sounding mismatches. Every note is selectable, with accidental-only
edits; no changed position is revealed by an initial inline accidental. The
canonical sequence is the intended audio, including permitted chromatic notes.

Both production generators reuse `phrase-generator.js`: the accepted key/clef
selection, seeded walk, phrase filters, register/span bounds and inflection
choices are shared. The existing transcription exports and seed/context output
are preserved. Correction uses the same optional diagnostic `keyId`, `clef`
and `minorForm` context and reproduces all thirty retained correction cases.
The original sixty-case corpus is unchanged.

Each candidate is resolved through the production model, not judged from glyphs.
`isSolvableCorrection(exercise)` checks an already normalized correction model:
one/two wrong events, each one semitone, repair via the actual accidental edits,
no collateral changes to initially correct notes, and complete sounding equality
with canonical pitches. The generator rejects a wrong target count, extra
carry mismatches, failed repair, double accidentals or invalid phrase constraints
within the retained 256-attempt bound. The predicate never mutates its input.

Explicit natural cancels the signature; Follow key signature remains a separate
reset. Carry is scoped by letter AND octave. An enharmonic symbol alone is not
the grading rule: `submitAnswer` compares resolved MIDI including octave. Tests
include flat, natural and sharp repairs, repeated-letter/octave carry, two wrong
events repaired together, semitone/count rejection and all supported contexts.

No renderer/player/controller/entry is activated by this generator. No Auth,
private calls, attempt/rating persistence or Practice is added. The owner waived
the subjective listening audit and provisionally accepted valid heuristics;
these tests do not claim a musical-quality audit or integrated phone acceptance.
