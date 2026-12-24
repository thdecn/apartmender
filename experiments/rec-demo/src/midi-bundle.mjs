import { sha256Hex } from './sha256.mjs';
import { prepareMusicXMLForLocalParsing } from './local-score-xml.mjs';
import { generatedMeasures } from './generated-measures.mjs';
import { importMidiPair, readReferenceTiming } from './midi-import.mjs';
import { buildMidiLabScore, buildStraightScore } from './score.mjs';

const format = 'apartmender-midi-lab';
const version = 1;
const straightConfiguration = Object.freeze({ scoreOriginTick: 0, durationPolicy: 'infer-short-release' });

const tripletConfiguration = Object.freeze({ ...straightConfiguration, rhythmPolicy: 'complete-eighth-triplets' });

export async function reconstructExperiment(midiFile, musicXMLFile, configuration = tripletConfiguration) {
  const pair = await importMidiPair({ midiFile, musicXMLFile, scoreOriginTick: configuration.scoreOriginTick });
  const score = configuration === straightConfiguration
    ? buildStraightScore(pair.handoff, straightConfiguration) : buildMidiLabScore(pair.handoff);
  return { pair, score };
}

async function packSource(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return { name: file.name, sha256: await sha256Hex(bytes), base64: btoa(binary) };
}

async function unpackSource(source, label) {
  if (!source || typeof source.name !== 'string' || !source.name ||
      typeof source.base64 !== 'string' || typeof source.sha256 !== 'string') {
    throw new Error(`Incomplete ${label} source in bundle.`);
  }
  const bytes = Uint8Array.from(atob(source.base64), char => char.charCodeAt(0));
  if (await sha256Hex(bytes) !== source.sha256) throw new Error(`${label} checksum mismatch.`);
  return new File([bytes], source.name);
}

function evidence({ pair, score }) {
  return { handoff: pair.handoff, musicXML: score.musicXML, quantization: score.quantization };
}

export async function serializeBundle(experiment) {
  const { sources } = experiment.pair;
  const [midi, musicXML] = await Promise.all([packSource(sources.midi), packSource(sources.musicXML)]);
  const configuration = experiment.score.rhythm === 'straight' ? straightConfiguration : tripletConfiguration;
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

async function sameGeneratedScore(generated, saved) {
  if (generated === saved) return true;
  if (typeof saved !== 'string') return false;
  try {
    if (!sameJSON(readReferenceTiming(generated), readReferenceTiming(saved))) return false;
    const parse = xml => new DOMParser().parseFromString(prepareMusicXMLForLocalParsing(xml), 'application/xml');
    const [expected, actual] = await Promise.all([generatedMeasures(parse(generated)), generatedMeasures(parse(saved))]);
    return sameJSON(expected, actual);
  } catch {
    // Invalid notation and unsupported score structures cannot verify a result.
    return false;
  }
}

export async function reopenBundle(file) {
  const bundle = JSON.parse(await file.text());
  if (bundle?.format !== format) throw new Error('Select a MIDI laboratory bundle.');
  if (bundle.version !== version) throw new Error('Unsupported MIDI laboratory bundle version.');
  const configuration = [straightConfiguration, tripletConfiguration].find(policy => sameJSON(policy, bundle.configuration));
  if (!configuration) throw new Error('Unsupported bundle configuration.');
  const [midi, musicXML] = await Promise.all([
    unpackSource(bundle.sources?.midi, 'MIDI'), unpackSource(bundle.sources?.musicXML, 'MusicXML'),
  ]);
  const experiment = await reconstructExperiment(midi, musicXML, configuration);
  const { musicXML: savedXML, ...savedEvidence } = bundle.result ?? {};
  const { musicXML: generatedXML, ...rebuiltEvidence } = evidence(experiment);
  if (!sameJSON(rebuiltEvidence, savedEvidence) || !await sameGeneratedScore(generatedXML, savedXML)) {
    throw new Error('The reconstructed result differs from the saved bundle.');
  }
  return experiment;
}
