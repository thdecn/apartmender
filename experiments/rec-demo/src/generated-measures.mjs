import { indexScore, scoreEditionId } from '../../../docs/notation/score-index.js';

// readReferenceTiming verifies timing values. Only those directions may be
// removed before indexing; other instructions could change the saved music.
function isTempoDirection(direction) {
  const allowedChildren = {
    direction: ['direction-type', 'sound', 'staff', 'voice', 'offset'],
    'direction-type': ['metronome'],
    metronome: ['beat-unit', 'per-minute'],
  };
  const metronomes = direction.querySelectorAll(':scope > direction-type > metronome');
  const units = direction.querySelectorAll('metronome > beat-unit');
  const rates = direction.querySelectorAll('metronome > per-minute');
  const sounds = direction.querySelectorAll(':scope > sound[tempo]');
  if (metronomes.length !== 1 || units.length !== 1 || rates.length !== 1 || sounds.length !== 1 ||
      units[0].textContent.trim() !== 'quarter' ||
      Number(rates[0].textContent) !== Number(sounds[0].getAttribute('tempo'))) return false;
  return [...direction.querySelectorAll('*')].every(node => {
    if (!allowedChildren[node.parentElement.localName]?.includes(node.localName)) return false;
    return node.localName !== 'sound' || (node.hasAttribute('tempo') &&
      [...node.attributes].every(attribute => ['tempo', 'id', 'xml:id'].includes(attribute.name)));
  });
}

// The caller has already checked the known tempo/meter. The shared piano index
// resolves pitches and rational musical time without binding results to layout.
export async function generatedMeasures(doc) {
  if (doc.documentElement.querySelectorAll(':scope > part-list').length !== 1) {
    throw new Error('Expected one piano part list.');
  }
  // The builders emit ties and simple tuplet brackets. The
  // general notation index accepts some markings without exposing their values.
  if (doc.querySelector('note > notations > :not(tied, tuplet), note[dynamics], note[end-dynamics], note[attack], note[release], note[pizzicato]')) {
    throw new Error('Unsupported expression in saved score.');
  }
  const directions = doc.querySelectorAll('part > measure > direction');
  if (directions.length !== 1 || !isTempoDirection(directions[0])) {
    throw new Error('Expected the generated quarter-note tempo marking and matching playback tempo.');
  }
  directions[0].remove();
  const bytes = new TextEncoder().encode(new XMLSerializer().serializeToString(doc));
  const { index } = await indexScore(bytes, { slug: 'midi-lab', editionId: await scoreEditionId(bytes) });
  const measures = doc.querySelectorAll('part > measure');
  return index.measures.map((measure, ordinal) => {
    const written = measures[ordinal].querySelectorAll(':scope > note');
    const ordered = [...measure.notes, ...measure.rests].sort((a, b) =>
      a.staff - b.staff || a.voice.localeCompare(b.voice) || a.sourceNoteOrdinal - b.sourceNoteOrdinal);
    const events = ordered.map(note => {
      const source = written[note.sourceNoteOrdinal - 1];
      const writtenType = source.querySelector(':scope > type')?.textContent.trim() ?? null;
      const normalTypes = source.querySelectorAll(':scope > time-modification > normal-type');
      if (normalTypes.length > 1) throw new Error('Ambiguous tuplet normal type in saved score.');
      return {
        pitch: note.pitch, onset: note.onset, duration: note.duration, staff: note.staff, voice: note.voice,
        chord: note.chord, grace: note.grace,
        playbackTies: Array.from(source.querySelectorAll(':scope > tie'), tie => tie.getAttribute('type')).sort(),
        writtenTies: Array.from(source.querySelectorAll(':scope > notations > tied'), tie => tie.getAttribute('type')).sort(),
        tupletMarks: Array.from(source.querySelectorAll(':scope > notations > tuplet'), mark => {
          if (mark.children.length || [...mark.attributes].some(a => !['type', 'id', 'xml:id', 'default-x', 'default-y', 'relative-x', 'relative-y'].includes(a.name))) {
            throw new Error('Unsupported tuplet marking in saved score.');
          }
          return mark.getAttribute('type');
        }),
        beams: note.beams,
        tuplet: note.tuplet && { ...note.tuplet, normalType: normalTypes[0]?.textContent.trim() ?? writtenType,
          normalDots: source.querySelectorAll(':scope > time-modification > normal-dot').length }, accidental: note.accidental, context: note.context,
        type: writtenType,
        dots: source.querySelectorAll(':scope > dot').length,
      };
    });
    return { duration: measure.duration, events };
  });
}
