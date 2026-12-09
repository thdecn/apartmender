# Controlled mobile notation editor — #119 / sludge-ri6.10

`createExerciseEditor(container, {onEdit})` uses the accepted generated-measure
MusicXML/Verovio renderer and production exercise model. Load
`../notation/score-renderer.css` and `notation-editor.css` in its host.
`editor.render(exercise)` displays the current immutable model; `dispose()`
invalidates pending engraving, destroys the renderer and removes the view.

The owner/controller holds the latest model. `onEdit({noteId, action, value})`
must synchronously apply `editAnswer` to that latest model, then call
`editor.render(updatedExercise)`; rendering may finish asynchronously. The view
does not mutate, grade, generate or play. It imports no audio, Auth, persistence,
private fingering or Practice module. Subsequent lifecycle/Check/entry work
retains its own dependency and acceptance gates.

Eight numbered touch targets supplement actual engraved-head touch/keyboard
selection. Transcription starts at note2 and locks the revealed note1; letter,
octave and accidental groups sit beneath the score. Correction starts at note1,
allows every note to select, and hides letter/octave controls. Natural and
Follow key signature remain separate actions through the accepted model.
Octave controls respect the current clef's model bounds.

Same-canonical revisions preserve the latest selection and focus through
engraving. An edit never restores an older captured selection. A different
canonical array means a new exercise: old renderer requests/targets are
destroyed and selection resets. Numbered targets work while a cold engine or
font load is pending. The renderer returns its normal rendered/error/cancelled/
superseded outcomes; the owner can retain honest loading/error/retry feedback.

The accepted prototype's wrapping layout and 44px numbered/control targets are
retained at 320px/390px portrait and 844px landscape. SVG width follows its host
without replacing shared renderer code or changing established asset/descriptor
pins. Automated touch/keyboard/reflow checks are supplementary: the historical
owner phone acceptance belongs to the prototype, and actual integrated mobile
audio/editor acceptance remains `.15`. This component adds no live entry,
network publication, saved answer or claim of new physical-device acceptance.
