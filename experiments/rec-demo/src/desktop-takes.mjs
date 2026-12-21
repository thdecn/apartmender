import { engineNames } from './runtime.mjs';
import { comparisonFormat, savedReportTakes, transcribeWav } from './saved-takes.mjs';
import { performanceMidi, ticksPerBeat } from './performance-midi.mjs';
import { downloadFile } from './download-file.mjs';
import { sha256Hex } from './sha256.mjs';

const $ = id => document.getElementById(id);
const source = $('source'), timing = $('timing'), outputs = $('outputs');
function isWav(file) { return /\.wav$/i.test(file?.name); }

source.addEventListener('change', () => {
  outputs.replaceChildren();
  $('status').textContent = '';
  timing.hidden = timing.disabled = !isWav(source.files[0]);
  $('run').disabled = !source.files.length;
});

function downloadButton(parent, label, name, data, mime) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.onclick = () => downloadFile(name, data, mime);
  parent.append(button);
}

function showTake(take, sourceFile) {
  const section = document.createElement('section'), heading = document.createElement('h2');
  heading.textContent = take.takeId;
  section.append(heading);
  const stem = String(take.takeId).replace(/[^a-zA-Z0-9._-]/g, '_');
  for (const [engine, label] of Object.entries(engineNames)) {
    const row = document.createElement('p'), entry = take.engineResults[engine];
    section.append(row);
    if (entry.status !== 'complete') {
      row.textContent = `${label}: ${entry.reason}`;
      continue;
    }
    try {
      const t = entry.transcription;
      const midi = performanceMidi(t, engine);
      row.textContent = `${label}: ${t.notes.length} notes · ${t.tempoBPM} BPM · ${t.meter.beats}/4 `;
      downloadButton(row, `Download ${label} MIDI`, `${stem}-${engine}.mid`, midi, 'audio/midi');
    } catch (error) {
      entry.exportError = error.message;
      row.textContent = `${label}: ${error.message}`;
    }
  }
  const details = { format: comparisonFormat, ...take, originalFile: take.originalFile ?? sourceFile, sourceFile, ticksPerBeat };
  downloadButton(section, 'Download comparison details', `${stem}-comparison.json`, JSON.stringify(details, null, 2), 'application/json');
  outputs.append(section);
}

$('compare').addEventListener('submit', async event => {
  event.preventDefault();
  const file = source.files[0];
  if (!file || source.disabled) return;
  source.disabled = $('run').disabled = timing.disabled = true;
  outputs.replaceChildren();
  const progress = message => { $('status').textContent = message; };
  progress('Reading saved take…');
  try {
    const bytes = await file.arrayBuffer();
    const sourceFile = { name: file.name, sha256: await sha256Hex(bytes) };
    const stem = file.name.replace(/\.[^.]+$/, '');
    const takes = isWav(file)
      ? [await transcribeWav(bytes, stem, $('tempo').valueAsNumber, parseInt($('beats').value, 10), progress)]
      : savedReportTakes(JSON.parse(new TextDecoder().decode(bytes)), stem);
    for (const take of takes) showTake(take, sourceFile);
    progress('Finished. Engine results are listed below.');
  } catch (error) { progress(error.message); }
  finally {
    source.disabled = $('run').disabled = false;
    timing.disabled = !isWav(file);
  }
});
