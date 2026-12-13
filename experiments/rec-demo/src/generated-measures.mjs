import { indexScore, scoreEditionId } from '../../../docs/notation/score-index.js';

// The caller has already checked the known tempo/meter. The shared piano index
// resolves pitches and rational musical time without binding results to layout.
export async function generatedMeasures(doc) {
  if (doc.documentElement.querySelectorAll(':scope > part-list').length !== 1) {
    throw new Error('Expected one piano part list.');
  }
  for (const direction of doc.querySelectorAll('part > measure > direction')) {
    direction.remove();
  }
  const bytes = new TextEncoder().encode(new XMLSerializer().serializeToString(doc));
  const { index } = await indexScore(bytes, { slug: 'midi-lab', editionId: await scoreEditionId(bytes) });
  const measures = doc.querySelectorAll('part > measure');
  return index.measures.map((measure, ordinal) => {
    const written = measures[ordinal].querySelectorAll(':scope > note');
    const events = [...measure.notes, ...measure.rests].map(note => {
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
