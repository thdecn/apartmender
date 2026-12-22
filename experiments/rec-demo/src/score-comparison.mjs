import { markedScore, near, readComparisonScore } from './comparison-musicxml.mjs';

export const findingSections = Object.freeze({
  pitch: 'Missing and extra pitches',
  rhythm: 'Rhythm differences',
  decisions: 'Musical decisions for owner review',
  spelling: 'Tie spelling · information',
  staff: 'Staff placement · information',
});

const roundQuarterBeats = n => Number(n.toFixed(5));
const length = note => note.end - note.onset;

// The importer permits one microsecond per quarter of integer SMF tempo
// rounding. Its effect on positions grows with elapsed written score time.
function matchesMidiTime(measured, nominal, tempoBPM) {
  return measured != null && Math.abs(measured - nominal) <= 1e-7 + nominal * tempoBPM / 60_000_000;
}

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

// A coincident onset can belong to the next attack in a shifted repeated
// passage. Preserve attack order and match as many occurrences as possible.
// When one side has extras, choose the alignment with the smallest total
// onset displacement, breaking ties by duration and then staff.
function pairAttacks(reference, generated, compare, unmatched) {
  const missing = reference.length > generated.length;
  const longer = missing ? reference : generated;
  const shorter = missing ? generated : reference;
  const surplus = longer.length - shorter.length;
  if (!surplus) {
    reference.forEach((note, i) => compare(note, generated[i]));
    return;
  }
  if (!shorter.length) {
    longer.forEach(note => unmatched(note, missing));
    return;
  }
  // The number of discarded attacks fixes the width of the alignment band.
  // Keep the viewers available when an unusually large comparison exceeds it.
  const width = surplus + 1;
  if (shorter.length * width > 2_000_000) throw new Error('Too many unmatched repeated attacks for automatic alignment.');
  const skip = new Uint8Array(shorter.length * width);
  const onsets = new Float64Array(width), durations = new Float64Array(width), staffs = new Uint32Array(width);
  for (let i = shorter.length - 1; i >= 0; i--) {
    for (let extra = surplus; extra >= 0; extra--) {
      const first = shorter[i], second = longer[i + extra];
      const onset = onsets[extra] + Math.abs(first.onset - second.onset);
      const duration = durations[extra] + Math.abs(length(first) - length(second));
      const staff = staffs[extra] + Number(first.segments[0].staff !== second.segments[0].staff);
      const next = extra + 1;
      const preferSkip = next < width && (near(onset, onsets[next])
        ? (near(duration, durations[next]) ? staff > staffs[next] : duration > durations[next])
        : onset > onsets[next]);
      skip[i * width + extra] = Number(preferSkip);
      onsets[extra] = preferSkip ? onsets[next] : onset;
      durations[extra] = preferSkip ? durations[next] : duration;
      staffs[extra] = preferSkip ? staffs[next] : staff;
    }
  }
  let extra = 0;
  for (const [i, note] of shorter.entries()) {
    while (skip[i * width + extra]) unmatched(longer[i + extra++], missing);
    const match = longer[i + extra];
    if (missing) compare(match, note);
    else compare(note, match);
  }
  for (let i = shorter.length + extra; i < longer.length; i++) unmatched(longer[i], missing);
}

export function compareNotation(score, referenceXML, handoff) {
  const generatedXML = score.musicXML;
  const toQuarterBeats = q => q.numerator / q.denominator;
  const gridSize = toQuarterBeats(score.quantization.gridQuarterNotes);
  const reference = readComparisonScore(referenceXML, handoff.meter.beats);
  const generated = readComparisonScore(generatedXML, handoff.meter.beats);
  const rows = Object.fromEntries(Object.keys(findingSections).map(key => [key, []]));
  const marked = { reference: new Set(), generated: new Set() };
  const ref = byPitch(reference.notes), gen = byPitch(generated.notes);
  // The builder retains the source event ID through quantization. Match its
  // written spans to the parsed attacks even when the raw onset was off-grid.
  const sourceEvents = new Map();
  const spanKey = (midi, onset, duration) => [midi, roundQuarterBeats(onset), roundQuarterBeats(duration)].join('/');
  for (const note of score.notes) {
    const key = spanKey(note.pitchMidi, toQuarterBeats(note.onsetQuarters), toQuarterBeats(note.durationQuarters));
    if (!sourceEvents.has(key)) sourceEvents.set(key, []);
    sourceEvents.get(key).push(handoff.notes[note.id - 1]);
  }
  for (const note of generated.notes) {
    note.performance = sourceEvents.get(spanKey(note.midi, note.onset, length(note)))?.shift();
  }

  function record(category, referenceNote, generatedNote, explanation, location = referenceNote ?? generatedNote) {
    const source = referenceNote ?? generatedNote;
    const bar = (location === referenceNote ? reference : generated).bars[location.bar];
    const beatInBar = roundQuarterBeats(location.onset - bar.start + 1);
    const name = referenceNote && generatedNote && referenceNote.name !== generatedNote.name ? `${referenceNote.name} (reference), ${generatedNote.name} (generated)` : source.name;
    rows[category].push(`Bar ${bar.label}, beat ${beatInBar} · ${name} · ${explanation}`);
    for (const [side, score, note] of [
      ['reference', reference, referenceNote], ['generated', generated, generatedNote],
    ]) {
      if (note) {
        for (const segment of note.segments) marked[side].add(segment.bar);
      } else {
        const bar = score.bars.findIndex(bar => source.onset >= bar.start && source.onset < bar.end);
        if (bar >= 0) marked[side].add(bar);
      }
    }
  }

  function compare(referenceNote, generatedNote) {
    const addFinding = (category, text) => record(category, referenceNote, generatedNote, text);
    const raw = generatedNote.performance;
    const playedOnset = raw && raw.onsetSeconds * handoff.tempoBPM / 60;
    const playedLength = raw && (raw.offsetSeconds - raw.onsetSeconds) * handoff.tempoBPM / 60;
    const aligned = near(referenceNote.onset, generatedNote.onset);
    if (!aligned) {
      addFinding('rhythm', `Onset moved by ${roundQuarterBeats(generatedNote.onset - referenceNote.onset)} quarter beats (generated minus reference).`);
      if (referenceNote.segments[0].chordGroup.rolled && raw && Math.abs(playedOnset - referenceNote.onset) < length(referenceNote)) {
        addFinding('decisions', 'The staggered attack can express the marked rolled chord, so I recommend keeping the reference chord pending your judgment.');
      } else if (matchesMidiTime(playedOnset, (referenceNote.onset + generatedNote.onset) / 2, handoff.tempoBPM)) {
        addFinding('decisions', 'The performed attack lies halfway between the two written onsets, so I recommend retaining the reference onset pending your judgment.');
      }
    }
    if (!near(length(referenceNote), length(generatedNote))) {
      addFinding('rhythm', `Duration is ${roundQuarterBeats(length(generatedNote))} quarter beats versus the reference’s ${roundQuarterBeats(length(referenceNote))}.`);
      const referenceLength = length(referenceNote);
      const midpoint = (referenceLength + length(generatedNote)) / 2;
      const shortened = raw && playedLength < referenceLength && !matchesMidiTime(playedLength, referenceLength, handoff.tempoBPM);
      if (matchesMidiTime(playedLength, midpoint, handoff.tempoBPM)) {
        addFinding('decisions', 'The performed duration lies halfway between the two written durations, so I recommend retaining the reference duration pending your judgment.');
      } else if (shortened && (referenceNote.detached ||
        !matchesMidiTime(playedLength, Math.round(playedLength / gridSize) * gridSize, handoff.tempoBPM))) {
        addFinding('decisions', 'The early release could indicate articulation or a shorter written note, so I recommend retaining the reference duration pending your judgment.');
      }
    } else if (aligned && (referenceNote.segments.length !== generatedNote.segments.length ||
      referenceNote.segments.some((part, i) => !near(part.end, generatedNote.segments[i].end)))) {
      addFinding('spelling', 'Different tie spelling preserves the attack and release.');
    }
    const staffRoute = n => n.segments.filter((s, i, all) => !i || s.staff !== all[i - 1].staff);
    const from = staffRoute(referenceNote), to = staffRoute(generatedNote);
    if (from.length !== to.length || from.some((s, i) => s.staff !== to[i].staff ||
      (i > 0 && !near(s.onset - referenceNote.onset, to[i].onset - generatedNote.onset)))) {
      addFinding('staff', `Reference staff ${from.map(s => s.staff).join(' → ')}, generated staff ${to.map(s => s.staff).join(' → ')}.`);
    }
  }

  function unmatched(note, missing) {
    const opposite = (missing ? gen : ref).get(note.midi) ?? [];
    const sustained = opposite.find(other => other.onset < note.onset && other.end > note.onset && !near(other.end, note.onset));
    const referenceNote = missing ? note : sustained, generatedNote = missing ? sustained : note;
    const category = sustained ? 'rhythm' : 'pitch';
    const difference = sustained ? 'reattack' : 'pitch';
    record(category, referenceNote, generatedNote,
      `${missing ? 'Missing' : 'Extra'} ${difference} at quarter beat ${roundQuarterBeats(note.onset)} from score zero.`, note);
  }

  for (const midi of new Set([...ref.keys(), ...gen.keys()])) {
    pairAttacks(ref.get(midi) ?? [], gen.get(midi) ?? [], compare, unmatched);
  }
  // Written downbeats matter even when all absolute attacks and the final
  // release agree (for example a pickup merged into the first full bar).
  let nextReferenceBar = 1, nextGeneratedBar = 1;
  while (nextReferenceBar < reference.bars.length || nextGeneratedBar < generated.bars.length) {
    const referenceStart = reference.bars[nextReferenceBar]?.start ?? Infinity;
    const generatedStart = generated.bars[nextGeneratedBar]?.start ?? Infinity;
    if (near(referenceStart, generatedStart)) { nextReferenceBar++; nextGeneratedBar++; continue; }
    const missing = referenceStart < generatedStart;
    const index = missing ? nextReferenceBar++ : nextGeneratedBar++;
    const bar = (missing ? reference : generated).bars[index];
    rows.rhythm.push(`${missing ? 'Missing' : 'Extra'} barline at quarter beat ${roundQuarterBeats(bar.start)} from score zero (start of ${missing ? 'reference' : 'generated'} bar ${bar.label}).`);
    marked.reference.add(missing ? index : nextReferenceBar - 1);
    marked.generated.add(missing ? nextGeneratedBar - 1 : index);
  }
  if (!near(reference.bars.at(-1)?.end, generated.bars.at(-1)?.end)) {
    const lastReferenceBar = reference.bars.length - 1, lastGeneratedBar = generated.bars.length - 1;
    rows.rhythm.push(`Score ends at quarter beat ${roundQuarterBeats(generated.bars[lastGeneratedBar].end)} (generated bar ${generated.bars[lastGeneratedBar].label}) versus ${roundQuarterBeats(reference.bars[lastReferenceBar].end)} (reference bar ${reference.bars[lastReferenceBar].label}).`);
    marked.generated.add(lastGeneratedBar); marked.reference.add(lastReferenceBar);
  }
  return { rows, generatedXML: markedScore(generated, marked.generated, generatedXML),
    referenceXML: markedScore(reference, marked.reference, referenceXML) };
}
