// Musical projection only. Consume a validated indexScore() result, never edited XML.
const check = (value, message) => { if (!value) throw Error(`Measure card: ${message}`); };
const sourceStaves = Object.freeze({ together: null, left: 2, right: 1 });
export const supportedHands = Object.freeze(Object.keys(sourceStaves));

const direct = (node, name) => [...node.children].filter(child => child.localName === name);
const childText = (node, name) => direct(node, name)[0]?.textContent.trim();
const append = (parent, name, value, attributes = {}) => {
  const element = parent.ownerDocument.createElement(name);
  for (const [key, val] of Object.entries(attributes)) element.setAttribute(key, val);
  if (value !== null) element.textContent = String(value);
  parent.append(element);
  return element;
};
const ticks = (time, divisions) => {
  const value = BigInt(time.numerator) * BigInt(divisions), divisor = BigInt(time.denominator);
  check(value % divisor === 0n && value >= 0n && value <= BigInt(Number.MAX_SAFE_INTEGER), 'nonintegral source time');
  return Number(value / divisor);
};

function contextAttributes(measure, context) {
  const attrs = measure.ownerDocument.createElement('attributes');
  append(attrs, 'divisions', context.divisions);
  const key = append(attrs, 'key', null);
  append(key, 'fifths', context.key.fifths);
  append(key, 'mode', context.key.mode);
  const time = append(attrs, 'time', null);
  append(time, 'beats', context.time.beats);
  append(time, 'beat-type', context.time.beatType);
  append(attrs, 'staves', 2);
  for (const staff of [1, 2]) {
    const clef = append(attrs, 'clef', null, { number: staff });
    append(clef, 'sign', context.clefs[staff].sign);
    append(clef, 'line', context.clefs[staff].line);
  }
  const leftBarline = direct(measure, 'barline').find(line => line.getAttribute('location') === 'left');
  if (leftBarline) leftBarline.after(attrs);
  else measure.prepend(attrs);
}

function completeCurrent(measure, entry) {
  // Materialize inherited context. Keep timed changes, all notes/rests and source notation.
  let cursor = 0;
  for (const child of [...measure.children]) {
    if (child.localName === 'print') child.remove();
    if (child.localName === 'attributes' && cursor === 0) child.remove();
    if (child.localName === 'backup') cursor -= Number(childText(child, 'duration'));
    if (child.localName === 'forward') cursor += Number(childText(child, 'duration'));
    if (child.localName === 'note' && !direct(child, 'chord').length && !direct(child, 'grace').length)
      cursor += Number(childText(child, 'duration'));
  }
  measure.removeAttribute('width');
  contextAttributes(measure, entry.contextAtStart);
}

const projectionRules = {
  1: {writtenDownbeat:false, firstSoundingCue:false, clipSlursToCard:false},
  2: {writtenDownbeat:true, firstSoundingCue:false, clipSlursToCard:false},
  3: {writtenDownbeat:true, firstSoundingCue:true, clipSlursToCard:true},
};

function previewSelection(entry, {writtenDownbeat, firstSoundingCue}) {
  if (firstSoundingCue) {
    // The Arabesque cards keep each staff's leading rests through its first chord.
    const events = [...entry.notes, ...entry.rests].sort((a,b) => a.sourceNoteOrdinal - b.sourceNoteOrdinal);
    const first = new Map();
    for (const note of entry.notes) {
      if (!first.has(note.staff)) first.set(note.staff, ticks(note.onset, entry.contextAtStart.divisions));
    }
    return events.filter(note => ticks(note.onset, entry.contextAtStart.divisions) <= (first.get(note.staff) ?? Infinity));
  }
  const downbeatNotes = entry.notes.filter(note => !note.grace && (writtenDownbeat || !note.tieStop) && note.onset.numerator === 0);
  const mainIds = new Set(downbeatNotes.map(note => note.noteId));
  return entry.notes.filter(note => mainIds.has(note.noteId)
    || (note.grace && mainIds.has(note.graceMainNoteId)));
}

function trimSpans(note) {
  // Keep the incoming tie when a written-downbeat preview includes its continuation.
  for (const item of note.querySelectorAll('tie, tied')) {
    if (item.getAttribute('type') !== 'stop') item.remove();
  }
}

function validateGraceBeams(group) {
  for (const level of new Set(group.flatMap(node => direct(node, 'beam').map(beam => beam.getAttribute('number') ?? '1')))) {
    const members = group.map(node => direct(node, 'beam').find(beam => (beam.getAttribute('number') ?? '1') === level)).filter(Boolean);
    let open = false;
    for (const beam of members) {
      const value = beam.textContent.trim();
      if (value === 'begin') { check(!open, 'overlapping grace beams'); open = true; }
      if (value === 'continue' || value === 'end') check(open, 'grace beam outside selected group');
      if (value === 'end') open = false;
    }
    check(!open, 'grace beam outside selected group');
  }
}

const spanKey = mark => `${mark.localName}:${mark.getAttribute('number') ?? '1'}`;

// Both note-attached slurs and written directions can end on the preview note.
function openAtBarline(marks) {
  const open = new Set();
  for (const mark of marks) {
    if (mark.getAttribute('type') === 'stop') open.delete(spanKey(mark));
    else open.add(spanKey(mark));
  }
  return open;
}

function closePreviewSpans(notes, incomingSlurs, clipCardSlurs) {
  const open = new Map(), tuplets = new Set();
  for (const [position, note] of notes.entries()) for (const mark of [...note.querySelectorAll('slur, tuplet')]) {
    if (clipCardSlurs && mark.localName === 'slur') continue;
    const key = spanKey(mark);
    const type = mark.getAttribute('type');
    if (type === 'start') {
      check(!open.has(key), 'overlapping notation span'); open.set(key, { mark, position });
    } else if (type === 'stop' && open.has(key)) {
      if (mark.localName === 'tuplet') for (let i = open.get(key).position; i <= position; i++) tuplets.add(notes[i]);
      open.delete(key);
    }
    else if (!(mark.localName === 'slur' && type === 'stop'
      && incomingSlurs?.delete(key))) mark.remove();
  }
  for (const { mark } of open.values()) mark.remove();
  for (const note of notes) {
    if (direct(note, 'time-modification').length && !direct(note, 'chord').length && !tuplets.has(note)) {
      const notations = direct(note, 'notations')[0] ?? append(note, 'notations', null);
      append(notations, 'tuplet', null, { type: 'start', number: '1' });
      append(notations, 'tuplet', null, { type: 'stop', number: '1' });
    }
    for (const empty of [...note.querySelectorAll('notations')]) if (!empty.children.length) empty.remove();
  }
}

// The Chopin cards print directions at the written downbeat, including pedal
// starts. Close an open line at the end of the cue, as in the retained excerpts.
function writtenCueDirections(note, incomingLines) {
  const starts = [], ends = [];
  for (let el = note.previousElementSibling; el?.localName === 'direction'; el = el.previousElementSibling) {
    if (Number(childText(el, 'offset') ?? 0) !== 0) continue;
    const direction = el.cloneNode(true);
    const span = direction.querySelector('pedal, wedge, bracket');
    const isStop = span?.getAttribute('type') === 'stop';
    if (isStop && !incomingLines.has(spanKey(span))) continue;
    starts.unshift(direction);
    if (span && !isStop) {
      const ending = direction.cloneNode(true);
      ending.querySelector('pedal, wedge, bracket').setAttribute('type', 'stop');
      ends.push(ending);
    }
  }
  return {starts, ends};
}

function previewMeasure(source, entry, selected, {writtenDownbeat, clipSlursToCard}) {
  const measure = source.cloneNode(false);
  measure.removeAttribute('width');
  contextAttributes(measure, entry.contextAtStart);
  const sourceNotes = new Map(direct(source, 'note').map(note => [note.getAttribute('id'), note]));
  const voices = new Map();
  for (const note of selected) {
    if (!voices.has(note.voice)) voices.set(note.voice, []);
    voices.get(note.voice).push(note);
  }
  const usedStaves = new Set(selected.map(note => note.staff));
  const extent = ticks(entry.duration, entry.contextAtStart.divisions);
  let layer = 0;
  const startLayer = () => {
    if (layer++) append(append(measure, 'backup', null), 'duration', extent);
  };
  for (const [voice, notes] of voices) {
    startLayer();
    const emitted = [], graceGroup = [], directionEnds = [];
    const current = source.previousElementSibling;
    const incomingLines = writtenDownbeat && openAtBarline(direct(current, 'direction')
      .filter(el => Number(childText(el, 'staff')) === notes[0].staff)
      .flatMap(el => [...el.querySelectorAll('pedal, wedge, bracket')]));
    const incomingSlurs = writtenDownbeat ? openAtBarline(direct(current, 'note')
      .filter(el => childText(el, 'voice') === voice)
      .flatMap(el => [...el.querySelectorAll('slur')])) : null;
    let previous = null, duration = 0;
    for (const value of notes) {
      const original = sourceNotes.get(value.noteId);
      check(original, 'missing preview source identity');
      if (writtenDownbeat && !value.chord) {
        const {starts, ends} = writtenCueDirections(original, incomingLines);
        measure.append(...starts);
        directionEnds.push(...ends);
      }
      const note = original.cloneNode(true);
      trimSpans(note);
      // Filtering a tied chord head may leave a newly attacked member as the new head.
      if (value.chord && (!previous || previous.grace !== value.grace)) direct(note, 'chord').forEach(node => node.remove());
      if (!value.grace) {
        direct(note, 'beam').forEach(node => node.remove()); // One downbeat chord cannot retain a beam into omitted later notes.
        if (!direct(note, 'chord').length) duration += ticks(value.duration, entry.contextAtStart.divisions);
      } else {
        if (direct(note, 'chord').length) direct(note, 'beam').forEach(node => node.remove());
        graceGroup.push(note);
      }
      measure.append(note); emitted.push(note); previous = value;
    }
    measure.append(...directionEnds);
    validateGraceBeams(graceGroup.filter(node => !direct(node, 'chord').length));
    closePreviewSpans(emitted, incomingSlurs, clipSlursToCard);
    check(duration > 0 && duration <= extent, 'preview voice extent');
    if (duration < extent) {
      const forward = append(measure, 'forward', null);
      append(forward, 'duration', extent - duration);
      append(forward, 'voice', voice);
      append(forward, 'staff', notes.find(note => !note.grace).staff);
    }
  }
  for (const staff of [1, 2].filter(staff => !usedStaves.has(staff))) {
    startLayer();
    const rest = append(measure, 'note', null, { 'print-object': 'no', 'print-spacing': 'yes' });
    append(rest, 'rest', null);
    append(rest, 'duration', extent);
    append(rest, 'voice', `preview-empty-${staff}`);
    append(rest, 'staff', staff);
  }
  for (const line of direct(source, 'barline')) {
    if (line.getAttribute('location') === 'left') measure.prepend(line.cloneNode(true));
  }
  const barline = append(measure, 'barline', null, { location: 'right' });
  append(barline, 'bar-style', 'none');
  const ending = source.querySelector('barline[location="left"] > ending');
  if (ending) append(barline, 'ending', null, {number: ending.getAttribute('number'), type:'discontinue'});
  return measure;
}

// The original Arabesque excerpts shorten phrases onto the cue. A slur
// traversing the entire excerpt without a written endpoint is omitted.
function clipCardSlurs(current, preview) {
  const pitchedHeads = (bar, staff) => bar ? direct(bar, 'note').filter(note =>
    childText(note, 'staff') === staff && direct(note, 'pitch').length && !direct(note, 'chord').length) : [];
  const addEndpoint = (note, number, type) => {
    const marks = direct(note, 'notations')[0] ?? append(note, 'notations', null);
    append(marks, 'slur', null, {number, type});
  };
  for (const staff of ['1', '2']) {
    const notes = pitchedHeads(current, staff);
    const cue = pitchedHeads(preview, staff)[0];
    const open = new Map();
    for (const note of cue ? [...notes, cue] : notes) {
      for (const mark of [...note.querySelectorAll('slur')]) {
        const number = mark.getAttribute('number') ?? '1';
        if (mark.getAttribute('type') === 'start') {
          if (note === cue) mark.remove();
          else open.set(number, mark);
        } else if (!open.delete(number)) {
          if (note === cue && notes.length) addEndpoint(notes[0], number, 'start');
          else mark.remove();
        }
      }
    }
    for (const [number, mark] of open) {
      if (cue) addEndpoint(cue, number, 'stop');
      else mark.remove();
    }
  }
}

function boundaryTies(current, preview) {
  const divisions = current.contextAtStart.divisions;
  const extent = ticks(current.duration, divisions);
  return Object.freeze({
    incomingCurrent: Object.freeze(current.notes.filter(note => note.tieStop && note.onset.numerator === 0).map(note => note.noteId)),
    outgoingCurrent: Object.freeze(current.notes.filter(note => note.tieStart
      && ticks(note.onset, divisions) + ticks(note.duration, divisions) === extent).map(note => note.noteId)),
    outgoingPreview: Object.freeze((preview?.notes ?? []).filter(note => !note.grace && note.tieStart && !note.tieStop
      && note.onset.numerator === 0).map(note => note.noteId)),
  });
}

// The Bach edition encodes one complete voice per hand on consecutive staves.
// Keep its source notes (including rests and chord members) and timed clefs.
function retainStaff(measure, staff) {
  for (const layer of direct(measure, 'backup')) layer.remove();
  for (const event of [...direct(measure, 'note'), ...direct(measure, 'forward'), ...direct(measure, 'direction')]) {
    const sourceStaff = direct(event, 'staff')[0];
    if (Number(sourceStaff?.textContent ?? 1) !== staff) event.remove();
    else if (sourceStaff) sourceStaff.textContent = '1';
  }
  for (const attrs of direct(measure, 'attributes')) {
    for (const count of direct(attrs, 'staves')) count.textContent = '1';
    for (const clef of direct(attrs, 'clef')) {
      if (Number(clef.getAttribute('number') ?? 1) === staff) clef.setAttribute('number', '1');
      else clef.remove();
    }
    if (!attrs.children.length) attrs.remove();
  }
}

export function projectMeasureCard(score, measureId, hands = 'together', projectionVersion = 1) {
  check(Number.isInteger(projectionVersion) && Object.hasOwn(projectionRules, projectionVersion), 'unknown projection version');
  check(supportedHands.includes(hands), 'unknown hand choice');
  const { index } = score;
  check(index?.indexVersion === 1 && typeof score.createDocument === 'function', 'validated score required');
  const position = index.measures.findIndex(measure => measure.measureId === measureId);
  check(position >= 0, 'unknown measure occurrence');
  const current = index.measures[position], next = index.measures[position + 1] ?? null;
  check(current.nextMeasureId === (next?.measureId ?? null), 'inconsistent next occurrence');
  const doc = score.createDocument(), parts = direct(doc.documentElement, 'part');
  check(parts.length === 1 && parts[0].getAttribute('id') === index.partId, 'source part mismatch');
  const measures = direct(parts[0], 'measure');
  check(measures.length === index.measures.length
    && measures.every((measure, i) => measure.getAttribute('id') === index.measures[i].measureId), 'source occurrence mismatch');
  const sourceCurrent = measures[position], sourceNext = next && measures[position + 1];
  const rules = projectionRules[projectionVersion];
  const selected = next ? previewSelection(next, rules) : [];
  const preview = next ? previewMeasure(sourceNext, next, selected, rules) : null;
  for (const measure of measures) if (measure !== sourceCurrent) measure.remove();
  completeCurrent(sourceCurrent, current);
  if (rules.clipSlursToCard) clipCardSlurs(sourceCurrent, preview);
  if (preview) parts[0].append(preview);
  const sourceStaff = sourceStaves[hands];
  if (sourceStaff) {
    retainStaff(sourceCurrent, sourceStaff);
    if (preview) retainStaff(preview, sourceStaff);
  }
  const visible = note => !sourceStaff || note.staff === sourceStaff;
  const currentNoteIds = current.notes.filter(visible).map(note => note.noteId);
  const previewNotes = selected.filter(note => note.pitch && visible(note));
  const previewNoteIds = previewNotes.map(note => note.noteId);
  const visibleIds = new Set([...currentNoteIds, ...previewNoteIds]);
  const ties = Object.fromEntries(Object.entries(boundaryTies(current, next))
    .map(([edge, ids]) => [edge, Object.freeze(ids.filter(id => visibleIds.has(id)))]));
  const previewIdsFor = staff => Object.freeze(previewNotes.filter(note => note.staff === staff).map(note => note.noteId));
  const byHand = Object.freeze({ R: previewIdsFor(sourceStaves.right), L: previewIdsFor(sourceStaves.left) });
  return Object.freeze({ document: doc, slug: index.slug, editionId: index.editionId, projectionVersion,
    sourceStaff, currentMeasureId: current.measureId, previewMeasureId: next?.measureId ?? null,
    currentNoteIds: Object.freeze(currentNoteIds), previewNoteIds: Object.freeze(previewNoteIds),
    previewByHand: byHand, boundaryTies: Object.freeze(ties) });
}
