import { reconstructExperiment, reopenBundle, serializeBundle } from './midi-bundle.mjs';
import { compareNotation } from './score-comparison.mjs';
import { downloadFile } from './download-file.mjs';
import { createScoreViewer } from './score-viewer.mjs';

const element = id => document.getElementById(id);
const midi = element('midi-file');
const reference = element('reference-file');
const bundle = element('bundle-file');
const save = element('save-bundle');
const compare = element('compare');
const result = element('lab-result');
const status = element('lab-status');
const error = element('lab-error');
const generatedView = createScoreViewer(element('generated-view'));
const referenceView = createScoreViewer(element('reference-view'));
let generation = 0;
let experiment;

function updateCompare() {
  compare.textContent = bundle.files.length ? 'Open bundle' : 'Compare scores';
  compare.disabled = !bundle.files.length && (!midi.files.length || !reference.files.length);
}

function reset() {
  generation++;
  experiment = undefined;
  save.disabled = true;
  generatedView.clear();
  referenceView.clear();
  result.hidden = true;
  element('events').replaceChildren();
  element('notation-findings').replaceChildren();
  element('generated-xml').textContent = element('reference-xml').textContent = '';
  status.textContent = error.textContent = '';
  updateCompare();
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

function showComparison({ score, pair }) {
  const panel = element('notation-findings');
  panel.replaceChildren();
  let comparison;
  try {
    comparison = compareNotation(score, pair.referenceMusicXML, pair.handoff);
  } catch (cause) {
    // Import and engraving also support scores outside the comparison reader.
    panel.textContent = 'Automated comparison unavailable. ' + cause.message;
    return { generatedXML: score.musicXML, referenceXML: pair.referenceMusicXML };
  }
  for (const [key, title] of [['pitch', 'Missing and extra pitches'], ['rhythm', 'Rhythm differences'],
    ['decisions', 'Musical decisions for owner review'], ['spelling', 'Tie spelling · information'],
    ['staff', 'Staff placement · information']]) {
    const findings = comparison.rows[key];
    const section = document.createElement('details');
    section.open = key === 'decisions' && findings.length > 0;
    const heading = document.createElement('summary');
    heading.textContent = title + ' (' + findings.length + ')';
    section.append(heading);
    if (findings.length) {
      const list = document.createElement('ul');
      for (const finding of findings) {
        const item = document.createElement('li');
        item.textContent = finding;
        list.append(item);
      }
      section.append(list);
    }
    panel.append(section);
  }
  return comparison;
}

for (const input of [midi, reference]) {
  input.addEventListener('change', () => {
    bundle.value = '';
    reset();
  });
}
bundle.addEventListener('change', () => {
  midi.value = reference.value = '';
  reset();
});

compare.addEventListener('click', async () => {
  reset();
  const request = generation;
  compare.disabled = true;
  status.textContent = 'Reading files and engraving scores…';
  try {
    const loaded = bundle.files.length ? await reopenBundle(bundle.files[0])
      : await reconstructExperiment(midi.files[0], reference.files[0]);
    if (request !== generation) return;
    experiment = loaded;
    save.disabled = false;
    const { pair, score } = loaded;
    element('source-names').textContent = [pair.sources.midi.name, pair.sources.musicXML.name].join(' · ');
    showEvents(pair.handoff);
    element('generated-xml').textContent = score.musicXML;
    element('reference-xml').textContent = pair.referenceMusicXML;
    result.hidden = false;
    // The source timeline gives silence a real score containing measure rests.
    const comparison = showComparison(loaded);
    const drawings = await Promise.all([
      generatedView.render({ musicXML: comparison.generatedXML }),
      referenceView.render({ musicXML: comparison.referenceXML }),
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
    if (request === generation) updateCompare();
  }
});

save.addEventListener('click', async () => {
  const selected = experiment;
  if (!selected) return;
  save.disabled = true;
  try {
    const json = await serializeBundle(selected);
    if (experiment === selected) downloadFile('midi-lab.json', json, 'application/json');
  } catch (cause) {
    if (experiment === selected) error.textContent = `Unable to save bundle. ${cause.message || cause}`;
  } finally {
    if (experiment === selected) save.disabled = false;
  }
});
