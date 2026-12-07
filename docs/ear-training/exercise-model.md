# Generated exercise model — #115 / sludge-ri6.6

`exercise-model.js` is the pure in-memory boundary for the
[agreed exercises](../ear-training-mvp.md). It has no DOM, audio, Auth, persistence
or generator imports and is not connected to a production entry yet. Historical
experiment models remain reproducible; production consumers use this module
after its acceptance rather than importing a throwaway experiment.

`createExercise({kind, key:{fifths,mode}, clef, notes, seed?, bpm?, intro?})`
copies/freeze-normalizes eight canonical `{noteId,step,alter,octave}` pitches.
Optional `beat`/`beats` must match the supplied rhythm: eight eighth notes in 4/4.
IDs are unique XML-safe identifiers; single accidentals, allowed signatures and
clef-specific octaves (3–5 treble, 2–4 bass) match the accepted spike baseline.
Seed is an optional unsigned32 reproduction value. Tempo is 60–160 BPM; intro is
an optional copied array of normalized `{midi,beat,beats}` events, not generated
or played by this model. Phrase/span/opening/challenge-generation rules belong
to the subsequent generators, not to an answer-editing interface.

The immutable result contains canonical notes, a separate answer, meter/key/clef,
tempo/seed/intro and editable IDs. Transcription reveals/locks the first pitch
and initializes seven sounding answer notes at it. Correction starts with
signature-only notation and permits accidental edits only.

`editAnswer(exercise, noteId, action, value)` returns a new exercise; denied or
unchanged edits return the original. Actions are `letter` (C–B), `octave` (-1/1)
and `accidental` (-1/0/1 or `'key'`). No input or earlier revision is mutated.
Explicit natural (`0`) cancels the signature. `'key'` resets to the signature,
printing a sign when needed to defeat earlier carry. A `null` answer accidental
inherits ordinary carry for its letter AND octave, otherwise the signature.
Changing letters uses `'key'`; octave changes preserve the accidental intent.

`resolveNotes(answer,key)` gives immutable sounding/spelling/glyph values for
one measure. `displayMusicXML(exercise)` derives only the answer display, keeping
IDs stable and rendering those exact resolved pitches. It never parses edited
XML to recover an answer key. `originalEvents(exercise)` derives immutable
canonical `{noteId,midi,beat,beats}` events independently of answer changes.

`submitAnswer(exercise)` captures immutable resolved notes and event copies,
and compares MIDI pitch including octave against canonical notes. It returns
`wrongNoteIds` and `correct`, never correct-pitch hints. Enharmonic spellings with
the same sounding pitch compare equal; rhythm/glyph choice are not graded.
Subsequent edits cannot change a previous submission or the original melody.
Later lifecycle/UI code must call this only on Check and play that submission
without cadence; edits remain silent. This module itself plays nothing.

Run `node --test test/ear-training-model.test.js`. The tests cover real signature,
carry/reset, octave, enharmonic, lock, input isolation and submission scenarios.
No saved attempts, rating feedback, public tile, Student flag or runtime/vendor
distribution change is included. Later generator/player/editor integration,
actual integrated device evidence and owner incorporation keep their own gates.
