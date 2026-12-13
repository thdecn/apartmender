import { indexScore, scoreEditionId } from '../../../docs/notation/score-index.js';

// readReferenceTiming verifies timing values. Only those directions may be
// removed before indexing; other instructions could change the saved music.
function isTempoDirection(direction) {
  const allowedChildren = {
    direction: ['direction-type', 'sound', 'staff', 'voice', 'offset'],
    'direction-type': ['metronome'],
    metronome: ['beat-unit', 'per-minute'],
  };
  return [...direction.querySelectorAll('*')].every(node => {
    if (!allowedChildren[node.parentElement.localName]?.includes(node.localName)) return false;
    return node.localName !== 'sound' || (node.hasAttribute('tempo') &&
      [...node.attributes].every(attribute => ['tempo', 'id', 'xml:id'].includes(attribute.name)));
  }) && Boolean(direction.querySelector('metronome, sound[tempo]'));
}

// The caller has already checked the known tempo/meter. The shared piano index
// resolves pitches and rational musical time without binding results to layout.
export async function generatedMeasures(doc) {
  if (doc.documentElement.querySelectorAll(':scope > part-list').length !== 1) {
    throw new Error('Expected one piano part list.');
  }
  // The straight-rhythm builder emits ties but no expressive markings. The
  // general notation index accepts some markings without exposing their values.
  if (doc.querySelector('note > notations > :not(tied), note[dynamics], note[end-dynamics], note[attack], note[release], note[pizzicato]')) {
    throw new Error('Unsupported expression in saved score.');
  }
  for (const direction of doc.querySelectorAll('part > measure > direction')) {
    if (!isTempoDirection(direction)) throw new Error('Unsupported musical direction in saved score.');
    direction.remove();
  }
  const bytes = new TextEncoder().encode(new XMLSerializer().serializeToString(doc));
  const { index } = await indexScore(bytes, { slug: 'midi-lab', editionId: await scoreEditionId(bytes) });
  const measures = doc.querySelectorAll('part > measure');
  return index.measures.map((measure, ordinal) => {
    const written = measures[ordinal].querySelectorAll(':scope > note');
    const ordered = [...measure.notes, ...measure.rests].sort((a, b) =>
      a.staff - b.staff || a.voice.localeCompare(b.voice) || a.sourceNoteOrdinal - b.sourceNoteOrdinal);
    const events = ordered.map(note => {
      const source = written[note.sourceNoteOrdinal - 1];
      return {
        pitch: note.pitch, onset: note.onset, duration: note.duration, staff: note.staff, voice: note.voice,
        chord: note.chord, grace: note.grace, tieStart: note.tieStart, tieStop: note.tieStop,
        beams: note.beams, tuplet: note.tuplet, accidental: note.accidental, context: note.context,
        type: source.querySelector(':scope > type')?.textContent.trim() ?? null,
        dots: source.querySelectorAll(':scope > dot').length,
      };
    });
    return { duration: measure.duration, events };
  });
}
