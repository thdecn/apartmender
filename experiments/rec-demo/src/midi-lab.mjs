import { importMidiPair } from './midi-import.mjs';
import { buildStraightScore } from './score.mjs';
import { createScoreViewer } from './score-viewer.mjs';

const element = id => document.getElementById(id);
const midi = element('midi-file');
const reference = element('reference-file');
const compare = element('compare');
const result = element('lab-result');
const status = element('lab-status');
const error = element('lab-error');
const generatedView = createScoreViewer(element('generated-view'));
const referenceView = createScoreViewer(element('reference-view'));
let generation = 0;

function reset() {
  generation++;
  generatedView.clear();
  referenceView.clear();
  result.hidden = true;
  element('events').replaceChildren();
  element('generated-xml').textContent = element('reference-xml').textContent = '';
  status.textContent = error.textContent = '';
  compare.disabled = !midi.files.length || !reference.files.length;
}

function showEvents({ tempoBPM, meter, alignment, durationSeconds, notes }) {
  element('timing').textContent = [
    `${tempoBPM} quarter-note BPM`, `${meter.beats}/${meter.beatType} meter`,
    `Score starts at MIDI tick ${alignment.scoreOriginTick}`, `${alignment.ticksPerQuarter} ticks per quarter`,
    `${durationSeconds} s`, `${notes.length} note events`,
  ].join(' · ');
  const rows = document.createDocumentFragment();
  for (const note of notes) {
    const row = document.createElement('tr');
    const values = [note.pitchMidi, note.onsetSeconds, note.offsetSeconds,
      note.estimatedVelocity === undefined ? '—' : `${note.estimatedVelocity} (${note.velocitySource})`,
      note.estimatedStrength === undefined ? '—' : `${note.estimatedStrength} (${note.strengthSource})`];
    for (const value of values) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    rows.append(row);
  }
  element('events').replaceChildren(rows);
}

midi.addEventListener('change', reset);
reference.addEventListener('change', reset);
compare.addEventListener('click', async () => {
  reset();
  const request = generation;
  compare.disabled = true;
  status.textContent = 'Reading files and engraving scores…';
  try {
    const pair = await importMidiPair({ midiFile: midi.files[0], musicXMLFile: reference.files[0] });
    if (request !== generation) return;
    const score = buildStraightScore(pair.handoff, { durationPolicy: 'infer-short-release' });
    showEvents(pair.handoff);
    element('generated-xml').textContent = score.musicXML;
    element('reference-xml').textContent = pair.referenceMusicXML;
    result.hidden = false;
    // The source timeline gives silence a real score containing measure rests.
    const drawings = await Promise.all([
      generatedView.render({ musicXML: score.musicXML }),
      referenceView.render({ musicXML: pair.referenceMusicXML }),
    ]);
    if (request !== generation) return;
    for (const drawing of drawings) {
      if (drawing.outcome !== 'rendered') throw new Error(drawing.error || 'Score rendering did not finish.');
    }
    status.textContent = 'Loaded the first page of each score.';
  } catch (cause) {
    if (request !== generation) return;
    status.textContent = '';
    error.textContent = `Unable to compare scores. ${cause.message || cause} Check the files and try again.`;
  } finally {
    if (request === generation) compare.disabled = false;
  }
});
