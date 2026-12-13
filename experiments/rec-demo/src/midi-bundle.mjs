import { importMidiPair } from './midi-import.mjs';
import { buildStraightScore } from './score.mjs';

const format = 'apartmender-midi-lab';
const version = 1;
const configuration = Object.freeze({ scoreOriginTick: 0, durationPolicy: 'infer-short-release' });

export async function reconstructExperiment(midiFile, musicXMLFile) {
  const pair = await importMidiPair({ midiFile, musicXMLFile, scoreOriginTick: configuration.scoreOriginTick });
  const score = buildStraightScore(pair.handoff, { durationPolicy: configuration.durationPolicy });
  return { pair, score };
}

async function sha256(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function packSource(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return { name: file.name, sha256: await sha256(bytes), base64: btoa(binary) };
}

async function unpackSource(source, label) {
  if (!source || typeof source.name !== 'string' || !source.name ||
      typeof source.base64 !== 'string' || typeof source.sha256 !== 'string') {
    throw new Error(`Incomplete ${label} source in bundle.`);
  }
  const bytes = Uint8Array.from(atob(source.base64), char => char.charCodeAt(0));
  if (await sha256(bytes) !== source.sha256) throw new Error(`${label} checksum mismatch.`);
  return new File([bytes], source.name);
}

function evidence({ pair, score }) {
  return { handoff: pair.handoff, musicXML: score.musicXML, quantization: score.quantization };
}

export async function serializeBundle(experiment) {
  const { sources } = experiment.pair;
  const [midi, musicXML] = await Promise.all([packSource(sources.midi), packSource(sources.musicXML)]);
  return JSON.stringify({ format, version, sources: { midi, musicXML }, configuration, result: evidence(experiment) });
}

// JSON objects are unordered. Compare against freshly derived data, including
// array positions, so reformatting the file cannot change its meaning.
function sameJSON(expected, actual) {
  if (expected === actual) return true;
  if (!expected || !actual || typeof expected !== 'object' || typeof actual !== 'object' ||
      Array.isArray(expected) !== Array.isArray(actual)) return false;
  const keys = Object.keys(expected);
  return keys.length === Object.keys(actual).length &&
    keys.every(key => Object.hasOwn(actual, key) && sameJSON(expected[key], actual[key]));
}

export async function reopenBundle(file) {
  const bundle = JSON.parse(await file.text());
  if (bundle?.format !== format) throw new Error('Select a MIDI laboratory bundle.');
  if (bundle.version !== version) throw new Error('Unsupported MIDI laboratory bundle version.');
  if (!sameJSON(configuration, bundle.configuration)) throw new Error('Unsupported bundle configuration.');
  const [midi, musicXML] = await Promise.all([
    unpackSource(bundle.sources?.midi, 'MIDI'), unpackSource(bundle.sources?.musicXML, 'MusicXML'),
  ]);
  const experiment = await reconstructExperiment(midi, musicXML);
  if (!sameJSON(evidence(experiment), bundle.result)) {
    throw new Error('The reconstructed result differs from the saved bundle.');
  }
  return experiment;
}
