import { sha256Hex } from './sha256.mjs';
import { prepareMusicXMLForLocalParsing } from './local-score-xml.mjs';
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

// Compare the single generated piano part. Layout outside the part, generated
// identifiers, serialization whitespace and the choice of divisions are incidental.
function normalizedPianoPart(xml) {
  if (typeof xml !== 'string') return null;
  const doc = new DOMParser().parseFromString(prepareMusicXMLForLocalParsing(xml), 'application/xml');
  const parts = doc.documentElement.querySelectorAll(':scope > part');
  const lists = doc.documentElement.querySelectorAll(':scope > part-list');
  const declarations = doc.documentElement.querySelectorAll(':scope > part-list > score-part');
  if (doc.documentElement.localName !== 'score-partwise' || parts.length !== 1 ||
      lists.length !== 1 || declarations.length !== 1) return null;
  const part = parts[0];
  const id = declarations[0].getAttribute('id');
  if (!id || part.getAttribute('id') !== id) return null;
  for (const print of part.querySelectorAll(':scope > measure > print')) print.remove();
  let divisions = 1;
  for (const element of [part, ...part.querySelectorAll('*')]) {
    element.removeAttribute('id');
    for (const child of [...element.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) child.data = child.data.trim();
      if (child.nodeType === Node.COMMENT_NODE || (child.nodeType === Node.TEXT_NODE && !child.data)) child.remove();
    }
    // MusicXML defines a missing pitch alteration as zero. Canonicalize
    // explicit natural pitches to the same representation.
    if (element.localName === 'alter' && element.parentElement?.localName === 'pitch' &&
        !element.childElementCount && /^[+-]?(?:0+(?:\.0*)?|\.0+)$/.test(element.textContent)) {
      element.remove();
      continue;
    }
    if (element.localName !== 'divisions' && element.localName !== 'duration') continue;
    if (element.childElementCount || !/^\d+$/.test(element.textContent)) return null;
    const value = Number(element.textContent);
    if (!Number.isSafeInteger(value) || value < 1) return null;
    if (element.localName === 'divisions') {
      divisions = value;
      element.textContent = '1';
    } else {
      element.textContent = String(value / divisions);
    }
  }
  return part;
}

function sameGeneratedScore(generated, saved) {
  if (generated === saved) return true;
  const savedPart = normalizedPianoPart(saved);
  return savedPart !== null && savedPart.isEqualNode(normalizedPianoPart(generated));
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
  const { musicXML: savedXML, ...savedEvidence } = bundle.result ?? {};
  const { musicXML: generatedXML, ...rebuiltEvidence } = evidence(experiment);
  if (!sameJSON(rebuiltEvidence, savedEvidence) || !sameGeneratedScore(generatedXML, savedXML)) {
    throw new Error('The reconstructed result differs from the saved bundle.');
  }
  return experiment;
}
