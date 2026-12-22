import { prepareMusicXMLForLocalParsing } from './local-score-xml.mjs';

const semitones = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const value = (node, name) => node.querySelector(':scope > ' + name)?.textContent.trim();
const near = (a, b) => Math.abs(a - b) < 1e-7;
export { near };

function integer(text, minimum) {
  const number = Number(text);
  if (!text || !Number.isSafeInteger(number) || number < minimum) throw new Error('Invalid written pitch or duration.');
  return number;
}

// A printed tie can lead along a repeat jump the written-once performance
// omits. Keep its two endpoints sounding separately unless a written-order
// predecessor also matches. Ordinary broken ties still surface as errors.
function markRepeatTies(measures, bars, segments) {
  const starts = bars.map(() => []), stops = bars.map(() => []);
  for (const note of segments) {
    if (note.tieStart && near(note.end, bars[note.bar].end)) starts[note.bar].push(note);
    if (note.tieStop && near(note.onset, bars[note.bar].start)) stops[note.bar].push(note);
  }
  function markJump(from, to) {
    for (const start of starts[from] ?? []) {
      for (const stop of stops[to] ?? []) {
        if (start.midi !== stop.midi) continue;
        start.repeatExit = true;
        stop.repeatEntry = true;
      }
    }
  }
  const repeatStarts = [];
  let beforeFirstEnding;
  for (const [index, measure] of measures.entries()) {
    for (const barline of measure.querySelectorAll(':scope > barline')) {
      const boundary = barline.getAttribute('location') === 'left' ? index : index + 1;
      if (barline.querySelector('repeat[direction="forward"]')) repeatStarts.push(boundary);
      const ending = barline.querySelector('ending[type="start"]');
      if (ending) {
        const passes = ending.getAttribute('number')?.split(',').map(Number) ?? [];
        if (passes.includes(1)) beforeFirstEnding = boundary - 1;
        else if (passes.some(n => n > 1)) markJump(beforeFirstEnding, boundary);
      }
      if (barline.querySelector('repeat[direction="backward"]')) markJump(boundary - 1, repeatStarts.pop() ?? 0);
    }
  }
}

function joinWrittenTies(segments) {
  const notes = [], openByPitch = new Map();
  for (const segment of segments.sort((a, b) => a.onset - b.onset)) {
    const { midi, name, onset, bar } = segment;
    const open = openByPitch.get(midi) ?? [];
    let note;
    if (segment.tieStop) {
      let candidates = open.filter(previous => near(previous.end, onset));
      for (const field of ['voice', 'staff']) {
        const same = candidates.filter(previous => previous.segments.at(-1)[field] === segment[field]);
        if (same.length) candidates = same;
      }
      if (candidates.length > 1 || (!candidates.length && !segment.repeatEntry)) throw new Error('Unmatched or ambiguous tied continuation.');
      [note] = candidates;
      if (note) open.splice(open.indexOf(note), 1);
    }
    if (!note) {
      note = { midi, name, onset, bar, attackStaff: segment.staff, rolled: segment.chordGroup.rolled, segments: [] };
      notes.push(note);
    }
    note.end = segment.end;
    note.segments.push(segment);
    if (segment.detached) note.detached = true;
    if (segment.tieStart) open.push(note);
    if (open.length) openByPitch.set(midi, open);
    else openByPitch.delete(midi);
  }
  for (const open of openByPitch.values()) {
    if (open.some(note => !note.segments.at(-1).repeatExit)) throw new Error('Unfinished tie in score.');
  }
  return notes;
}

// This reader follows written score time, including voices, without asking the
// practice catalogue index to validate fingering, clefs or a two-staff edition.
export function readComparisonScore(xml, beatsPerBar) {
  const doc = new DOMParser().parseFromString(prepareMusicXMLForLocalParsing(xml), 'application/xml');
  const parts = doc.querySelectorAll('score-partwise > part');
  if (parts.length !== 1 || doc.querySelector('parsererror, grace, unpitched, transpose, measure-repeat, multiple-rest')) {
    throw new Error('Comparison requires one pitched piano part in written playback order without grace notes or transposition.');
  }
  // Review each written measure once, including separate written endings.
  const measures = [...parts[0].querySelectorAll(':scope > measure')];
  const segments = [], bars = [];
  let divisions, start = 0;
  for (const [bar, measure] of measures.entries()) {
    let cursor = 0, extent = 0, chordStart = null, chordGroup;
    for (const item of measure.children) {
      if (item.localName === 'attributes' && value(item, 'divisions')) divisions = integer(value(item, 'divisions'), 1);
      if (!['note', 'backup', 'forward'].includes(item.localName)) continue;
      if (!divisions) throw new Error('Score divisions are missing.');
      const duration = integer(value(item, 'duration'), 1) / divisions;
      if (item.localName !== 'note') {
        cursor += item.localName === 'backup' ? -duration : duration;
        if (cursor < -1e-7) throw new Error('Score cursor moved before the bar.');
        extent = Math.max(extent, cursor);
        chordStart = null;
        continue;
      }
      const chord = item.querySelector(':scope > chord');
      if (chord && chordStart === null) throw new Error('Chord has no leading note.');
      const onset = start + (chord ? chordStart : cursor);
      if (!chord) { chordStart = cursor; cursor += duration; }
      extent = Math.max(extent, onset - start + duration);
      if (item.querySelector(':scope > rest')) { chordStart = null; continue; }
      const pitch = item.querySelector(':scope > pitch');
      if (!pitch || !Object.hasOwn(semitones, value(pitch, 'step'))) throw new Error('Unsupported pitch.');
      const alter = integer(value(pitch, 'alter') ?? '0', -2);
      const octave = integer(value(pitch, 'octave'), 0);
      const step = value(pitch, 'step');
      const midi = 12 * (octave + 1) + semitones[step] + alter;
      const accidental = alter < 0 ? '♭' : '♯';
      if (Math.abs(alter) > 2) throw new Error('Unsupported pitch alteration.');
      if (!chord) chordGroup = { rolled: false };
      if (item.querySelector('notations > arpeggiate')) chordGroup.rolled = true;
      const types = [...item.querySelectorAll(':scope > tie, :scope > notations > tied')].map(t => t.getAttribute('type'));
      segments.push({ midi, name: step + accidental.repeat(Math.abs(alter)) + octave, onset, end: onset + duration,
        staff: value(item, 'staff') ?? '1', voice: value(item, 'voice') ?? '1', bar, chordGroup,
        tieStart: types.includes('start') || types.includes('continue'), tieStop: types.includes('stop') || types.includes('continue'),
        detached: !!item.querySelector('articulations > staccato, articulations > staccatissimo, articulations > detached-legato') });
    }
    // The written contents place the next downbeat, including a numbered
    // pickup without an implicit attribute. Only an empty measure needs meter.
    const length = extent || beatsPerBar;
    bars.push({ start, end: start + length, label: measure.getAttribute('number') || String(bar + 1) });
    start += length;
  }
  if (doc.querySelector('barline > repeat, barline > ending')) markRepeatTies(measures, bars, segments);
  return { notes: joinWrittenTies(segments), bars, doc, measures };
}

// Annotate a display-only copy. Original and bundled XML remain byte-for-byte intact.
export function markedScore(score, indices, original) {
  if (!indices.size) return original;
  for (const index of indices) {
    const measure = score.measures[index];
    if (!measure) continue;
    const direction = score.doc.createElement('direction');
    direction.setAttribute('placement', 'above');
    const type = score.doc.createElement('direction-type'), words = score.doc.createElement('words');
    words.setAttribute('color', '#9E3800');
    words.setAttribute('font-weight', 'bold');
    words.textContent = 'Compare bar ' + score.bars[index].label;
    type.append(words); direction.append(type);
    measure.insertBefore(direction, measure.querySelector(':scope > note, :scope > forward, :scope > backup'));
  }
  return new XMLSerializer().serializeToString(score.doc);
}
