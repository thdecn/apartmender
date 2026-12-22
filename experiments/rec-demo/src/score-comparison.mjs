import { markedScore, near, readComparisonScore } from './comparison-musicxml.mjs';

const roundQuarterBeats = n => Number(n.toFixed(5));
const length = note => note.end - note.onset;

function byPitch(notes) {
  const groups = new Map();
  for (const note of notes) {
    if (!groups.has(note.midi)) groups.set(note.midi, []);
    groups.get(note.midi).push(note);
  }
  for (const group of groups.values()) group.sort((a, b) => a.onset - b.onset || a.end - b.end ||
    a.segments[0].staff.localeCompare(b.segments[0].staff));
  return groups;
}

// Reserve coincident attacks first so a missing repeat cannot shift every
// subsequent pairing. Pair remaining nearby attacks monotonically by pitch.
function pairAttacks(reference, generated, compare, unmatched) {
  function alignBetween(left, right) {
    let i = 0, j = 0;
    while (i < left.length && j < right.length) {
      const a = left[i], b = right[j], gap = Math.abs(a.onset - b.onset);
      const nextLeft = left[i + 1], nextRight = right[j + 1];
      if (left.length - i > right.length - j && nextLeft && Math.abs(nextLeft.onset - b.onset) < gap) unmatched(left[i++], true);
      else if (right.length - j > left.length - i && nextRight && Math.abs(nextRight.onset - a.onset) < gap) unmatched(right[j++], false);
      else { compare(a, b); i++; j++; }
    }
    for (; i < left.length; i++) unmatched(left[i], true);
    for (; j < right.length; j++) unmatched(right[j], false);
  }

  let i = 0, j = 0, left = [], right = [];
  while (i < reference.length && j < generated.length) {
    const a = reference[i], b = generated[j];
    if (!near(a.onset, b.onset)) {
      if (a.onset < b.onset) left.push(reference[i++]);
      else right.push(generated[j++]);
      continue;
    }
    alignBetween(left, right);
    left = []; right = [];
    // Preserve exact durations in simultaneous unisons before matching by order.
    const unisons = [];
    while (j < generated.length && near(generated[j].onset, a.onset)) unisons.push(generated[j++]);
    const remaining = [];
    while (i < reference.length && near(reference[i].onset, a.onset)) {
      const note = reference[i++];
      let match = unisons.findIndex(other => near(note.end, other.end) && note.segments[0].staff === other.segments[0].staff);
      if (match < 0) match = unisons.findIndex(other => near(note.end, other.end));
      if (match >= 0) compare(note, unisons.splice(match, 1)[0]);
      else remaining.push(note);
    }
    alignBetween(remaining, unisons);
  }
  alignBetween(left.concat(reference.slice(i)), right.concat(generated.slice(j)));
}

export function compareNotation(score, referenceXML, handoff) {
  const generatedXML = score.musicXML;
  const grid = score.quantization.gridQuarterNotes;
  const gridSize = grid.numerator / grid.denominator;
  const reference = readComparisonScore(referenceXML, handoff.meter.beats);
  const generated = readComparisonScore(generatedXML, handoff.meter.beats);
  const rows = { pitch: [], rhythm: [], decisions: [], spelling: [], staff: [] };
  const marked = { reference: new Set(), generated: new Set() };
  const ref = byPitch(reference.notes), gen = byPitch(generated.notes);
  // The builder retains the source event ID through quantization. Match its
  // written spans to the parsed attacks even when the raw onset was off-grid.
  const sourceEvents = new Map();
  const fraction = q => q.numerator / q.denominator;
  const spanKey = (midi, onset, duration) => [midi, roundQuarterBeats(onset), roundQuarterBeats(duration)].join('/');
  for (const note of score.notes) {
    const key = spanKey(note.pitchMidi, fraction(note.onsetQuarters), fraction(note.durationQuarters));
    if (!sourceEvents.has(key)) sourceEvents.set(key, []);
    sourceEvents.get(key).push(handoff.notes[note.id - 1]);
  }
  for (const note of generated.notes) {
    note.performance = sourceEvents.get(spanKey(note.midi, note.onset, length(note)))?.shift();
  }

  function record(category, a, b, explanation, location = a ?? b) {
    const source = a ?? b;
    const bar = (location === a ? reference : generated).bars[location.bar];
    const beatInBar = roundQuarterBeats(location.onset - bar.start + 1);
    const name = a && b && a.name !== b.name ? `${a.name} (reference), ${b.name} (generated)` : source.name;
    rows[category].push(`Bar ${bar.label}, beat ${beatInBar} · ${name} · ${explanation}`);
    for (const [side, score, note] of [
      ['reference', reference, a], ['generated', generated, b],
    ]) {
      if (note) {
        for (const segment of note.segments) marked[side].add(segment.bar);
      } else {
        const bar = score.bars.findIndex(bar => source.onset >= bar.start && source.onset < bar.end);
        if (bar >= 0) marked[side].add(bar);
      }
    }
  }

  function compare(a, b) {
    const aligned = near(a.onset, b.onset);
    if (!aligned) {
      record('rhythm', a, b, `Onset moved by ${roundQuarterBeats(b.onset - a.onset)} quarter beats (generated minus reference).`);
    }
    if (!near(length(a), length(b))) {
      record('rhythm', a, b, `Duration is ${roundQuarterBeats(length(b))} quarter beats versus the reference’s ${roundQuarterBeats(length(a))}.`);
      // A detached MIDI release can support either a short written note or
      // articulation of a longer note. Exact nominal MIDI is clear evidence.
      const raw = b.performance;
      const playedLength = raw && (raw.offsetSeconds - raw.onsetSeconds) * handoff.tempoBPM / 60;
      const shortened = playedLength != null && playedLength < length(a) - 1e-7;
      if (shortened && (a.detached || !near(playedLength / gridSize, Math.round(playedLength / gridSize)))) {
        record('decisions', a, b, 'The early release could indicate articulation or a shorter written note, so I recommend retaining the reference duration pending your judgment.');
      }
    } else if (aligned && (a.segments.length !== b.segments.length ||
      a.segments.some((part, i) => !near(part.end, b.segments[i].end)))) {
      record('spelling', a, b, 'Different tie spelling preserves the attack and release.');
    }
    const staffRoute = n => n.segments.filter((s, i, all) => !i || s.staff !== all[i - 1].staff);
    const from = staffRoute(a), to = staffRoute(b);
    if (from.length !== to.length || from.some((s, i) => s.staff !== to[i].staff ||
      (i > 0 && !near(s.onset - a.onset, to[i].onset - b.onset)))) {
      record('staff', a, b, `Reference staff ${from.map(s => s.staff).join(' → ')}, generated staff ${to.map(s => s.staff).join(' → ')}.`);
    }
  }

  function unmatched(note, missing) {
    const opposite = (missing ? gen : ref).get(note.midi) ?? [];
    const sustained = opposite.find(other => other.onset < note.onset && other.end > note.onset && !near(other.end, note.onset));
    const a = missing ? note : sustained, b = missing ? sustained : note;
    if (sustained) {
      record('rhythm', a, b, `${missing ? 'Missing' : 'Extra'} reattack at quarter beat ${roundQuarterBeats(note.onset)} from score zero.`, note);
    } else {
      record('pitch', a, b, `${missing ? 'Missing' : 'Extra'} pitch at quarter beat ${roundQuarterBeats(note.onset)} from score zero.`, note);
    }
  }

  for (const midi of new Set([...ref.keys(), ...gen.keys()])) {
    pairAttacks(ref.get(midi) ?? [], gen.get(midi) ?? [], compare, unmatched);
  }
  if (!near(reference.bars.at(-1)?.end, generated.bars.at(-1)?.end)) {
    const last = reference.bars.length - 1, other = generated.bars.length - 1;
    rows.rhythm.push(`Score ends at quarter beat ${roundQuarterBeats(generated.bars[other].end)} (generated bar ${generated.bars[other].label}) versus ${roundQuarterBeats(reference.bars[last].end)} (reference bar ${reference.bars[last].label}).`);
    marked.generated.add(other); marked.reference.add(last);
  }
  return { rows, generatedXML: markedScore(generated, marked.generated, generatedXML),
    referenceXML: markedScore(reference, marked.reference, referenceXML) };
}
