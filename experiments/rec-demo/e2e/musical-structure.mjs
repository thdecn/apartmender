// The existing notation index resolves measure-relative onsets, durations,
// rests, ties and independent voices without relying on generated XML IDs.
export async function musicalStructure(page, xml) {
  return page.evaluate(async musicXML => {
    const { indexScore, scoreEditionId } = await import('/apartmender/notation/score-index.js');
    const doc = new DOMParser().parseFromString(musicXML, 'application/xml');
    const tempo = doc.querySelector('direction sound')?.getAttribute('tempo');
    doc.querySelectorAll('direction').forEach(direction => direction.remove());
    const bytes = new TextEncoder().encode(new XMLSerializer().serializeToString(doc));
    const { index } = await indexScore(bytes, { slug: 'midi-lab', editionId: await scoreEditionId(bytes) });
    const sourceMeasures = doc.querySelectorAll('part > measure');
    const measures = index.measures.map(({ duration, notes, rests }, position) => {
      const written = sourceMeasures[position].querySelectorAll(':scope > note');
      const musicalEvent = event => {
        const { pitch, onset, duration, staff, voice, chord, tieStart, tieStop, beams, accidental } = event;
        const note = written[event.sourceNoteOrdinal - 1];
        return { pitch, onset, duration, staff, voice, chord, tieStart, tieStop, beams, accidental,
          type: note.querySelector(':scope > type')?.textContent ?? null, dots: note.querySelectorAll(':scope > dot').length };
      };
      return { duration, notes: notes.map(musicalEvent), rests: rests.map(musicalEvent) };
    });
    return { tempo, measures };
  }, xml);
}
