# Seeded melodic transcription — #117 / sludge-ri6.8

`generateTranscription(seed, options?)` returns an immutable production exercise
through the accepted `exercise-model.js`. It generates eight eighth notes in
one 4/4 measure, with exactly seven editable positions initialized at the locked
first sounding pitch. It has no DOM, player, Auth, persistence or experiment
imports. It does not activate a production entry.

An unsigned32 seed selects uniformly among the ten allowed keys and two clefs.
Minor examples select natural/raised-leading-tone form. For diagnostic corpus
reproduction, options may fix `keyId`, `clef` and `minorForm`; this is not a
learner key/clef chooser. Seed plus fixed context reproduces that request; a
bare seed chooses its own context and need not reproduce a context-pinned case.
Invalid seeds/contexts fail rather than silently selecting a different key.

The accepted spike's LCG, opening degrees 0/2/4/7, weighted interior walk,
tonic endings, clef register, 256-attempt bound, twelve-semitone moving span,
step/skip recovery and optional carry-safe chromatic inflections are retained.
Natural minor ends with the unraised seventh; raised minor resolves a semitone
leading tone to tonic. Diatonic spelling and accidental carry are resolved by
the production model, not copied from the throwaway editor. Each accepted
phrase has at least three pitches, adjacent leaps at most seven semitones, and
opposite-direction recovery of at most four after a five-plus-semitone leap.

The thirty transcription cases from the original sixty-case corpus reproduce
their canonical sounding pitches/spellings exactly. That historical corpus is
unchanged; its older pending listening field is not a current merge gate. The
owner provisionally accepted mechanically valid melodies on 5 December, without
claiming a listening audit or independently validated musical quality.

Call generation only for a new exercise. Replay uses `originalEvents(exercise)`;
editing uses `editAnswer` and Check uses `submitAnswer`. These operations retain
the generated context and canonical phrase; they do not call the generator or
regenerate from an edited staff. Playback and controller integration remain
their own children. No rhythm authoring, key/clef picker, logging, saved
learning history, ratings or adaptive difficulty is added. Accidental-correction
generation remains #118/.9; future quality feedback remains #126/sludge-0xr.
