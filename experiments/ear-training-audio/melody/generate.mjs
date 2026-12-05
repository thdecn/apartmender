import { resolve, signature, edit, snapshot } from '../editor/model.mjs';
// Proposed seeded heuristics for owner review, not approved musical quality.
export const KEYS = Object.freeze([
  ['bb-major', 'B-flat major', 'B', 10, -2, 'major'], ['f-major', 'F major', 'F', 5, -1, 'major'],
  ['c-major', 'C major', 'C', 0, 0, 'major'], ['g-major', 'G major', 'G', 7, 1, 'major'], ['d-major', 'D major', 'D', 2, 2, 'major'],
  ['g-minor', 'G minor', 'G', 7, -2, 'minor'], ['d-minor', 'D minor', 'D', 2, -1, 'minor'],
  ['a-minor', 'A minor', 'A', 9, 0, 'minor'], ['e-minor', 'E minor', 'E', 4, 1, 'minor'], ['b-minor', 'B minor', 'B', 11, 2, 'minor'],
].map(([id, label, step, pc, fifths, mode]) => Object.freeze({ id, label, step, pc, fifths, mode })));
const mod = (n, d) => ((n % d) + d) % d;
function random(seed) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}
function spelled(degree, tonic, key, index) {
  const position = Math.floor(tonic / 12 - 1) * 7 + 'CDEFGAB'.indexOf(key.step) + degree;
  return { noteId: `e${index}`, step: 'CDEFGAB'[mod(position, 7)], octave: Math.floor(position / 7), accidental: null };
}
function acceptable(pitches) {
  if (Math.max(...pitches) - Math.min(...pitches) > 12 || new Set(pitches).size < 3) return false;
  const intervals = pitches.slice(1).map((n, i) => n - pitches[i]);
  if (intervals.some(n => Math.abs(n) > 7)) return false;
  return intervals.slice(0, -1).every((n, i) => Math.abs(n) < 5
    || (Math.sign(intervals[i + 1]) === -Math.sign(n) && Math.abs(intervals[i + 1]) <= 4));
}
function chromaticChoices(notes, pitches, degrees, key, form) {
  const candidates = [];
  for (let i = 1; i < 6; i++) {
    if (notes.slice(i + 1).some(n => n.step === notes[i].step && n.octave === notes[i].octave)) continue;
    for (const delta of [-1, 1]) {
      const alter = signature(notes[i].step, key.fifths) + delta, degree = mod(degrees[i], 7);
      if (Math.abs(alter) > 1 || (key.mode === 'minor' && degree === 6 && form === 'natural')) continue;
      const approach = Math.abs(pitches[i + 1] - pitches[i]) === 2 && Math.abs(pitches[i + 1] - pitches[i] - delta) === 1;
      const modal = key.mode === 'major' ? [2, 5, 6].includes(degree) && delta === -1 : degree === 5 && delta === 1;
      if (approach || modal) candidates.push({ index: i, alter, reason: approach ? 'semitone approach' : 'modal inflection' });
    }
  }
  return candidates;
}
export function generate(seed, options = {}) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw Error('Expected unsigned32 seed');
  const rng = random(seed), pick = values => values[Math.floor(rng() * values.length)];
  const key = options.keyId ? KEYS.find(k => k.id === options.keyId) : pick(KEYS);
  const clef = options.clef ?? pick(['treble', 'bass']), kind = options.kind ?? pick(['transcription', 'correction']);
  if (!key || !['treble', 'bass'].includes(clef) || !['transcription', 'correction'].includes(kind)) throw Error('Invalid generation context');
  const form = key.mode === 'minor' ? options.minorForm ?? pick(['natural', 'raised']) : null;
  if (key.mode === 'minor' && !['natural', 'raised'].includes(form)) throw Error('Invalid minor form');
  let tonic = (clef === 'bass' ? 48 : 60) + key.pc;
  if (tonic > (clef === 'bass' ? 52 : 67)) tonic -= 12;
  const octaveBounds = clef === 'bass' ? [2, 4] : [3, 5];
  for (let attempt = 0; attempt < 256; attempt++) {
    const degrees = [pick([0, 2, 4, 7])];
    for (let i = 1; i < 6; i++) {
      const previous = i > 1 ? degrees[i - 1] - degrees[i - 2] : 0;
      const step = Math.abs(previous) >= 3 ? -Math.sign(previous) * pick([1, 2]) : pick([-1, 1, -1, 1, -2, 2, -3, 3]);
      degrees.push(degrees.at(-1) + step);
    }
    const ending = Math.abs(degrees.at(-1)) < Math.abs(degrees.at(-1) - 7) ? 0 : 7;
    degrees.push(ending - 1, ending);
    const notes = degrees.map((d, i) => spelled(d, tonic, key, i));
    if (notes.some(n => n.octave < octaveBounds[0] || n.octave > octaveBounds[1])) continue;
    let initial;
    try { initial = resolve(notes, key.fifths).map(n => n.midi); } catch { continue; }
    const changes = form === 'raised' ? [{ index: 6, alter: signature(notes[6].step, key.fifths) + 1, reason: 'leading tone resolves to tonic' }] : [];
    const target = kind === 'correction' ? pick([1, 2]) : changes.length + (rng() < .25 ? 1 : 0);
    const candidates = chromaticChoices(notes, initial, degrees, key, form);
    while (changes.length < target && candidates.length) {
      const chosen = candidates.splice(Math.floor(rng() * candidates.length), 1)[0];
      if (!changes.some(c => c.index === chosen.index)) changes.push(chosen);
    }
    if (changes.length !== target || changes.some(c => Math.abs(c.alter) > 1)) continue;
    const canonicalNotes = notes.map((n, i) => ({ ...n, accidental: changes.find(c => c.index === i)?.alter ?? null }));
    const canonical = resolve(canonicalNotes, key.fifths).map(n => n.midi);
    if (!acceptable(canonical)) continue;
    const mismatches = initial.flatMap((n, i) => n === canonical[i] ? [] : [i]);
    if (kind === 'correction' && (mismatches.length !== target || mismatches.some(i => Math.abs(initial[i] - canonical[i]) !== 1))) continue;
    const answer = kind === 'correction' ? notes.map(n => ({ ...n })) : notes.map(n => ({ ...n, step: notes[0].step, octave: notes[0].octave }));
    const exercise = { seed, kind, keyId: key.id, keyLabel: key.label, fifths: key.fifths, mode: key.mode, minorForm: form, clef,
      octaveBounds, cadenceTonic: tonic, canonical: Object.freeze(canonical),
      canonicalNotes: Object.freeze(canonicalNotes.map(Object.freeze)), answer, degrees, changes, mismatches, attempts: attempt + 1 };
    const repair = { ...exercise, answer: answer.map(n => ({ ...n })) };
    if (kind === 'correction') {
      for (const c of changes) edit(repair, c.index, 'accidental', c.alter);
      if (snapshot(repair).some((n, i) => n !== canonical[i])) continue;
    }
    if (resolve(exercise.answer, key.fifths)[0].midi !== canonical[0]) continue;
    return exercise;
  }
  throw Error(`No valid phrase found for seed${seed}`);
}
export function reviewCases() {
  const cases = [];
  for (const key of KEYS) for (const clef of ['treble', 'bass']) for (const kind of ['transcription', 'correction'])
    for (const minorForm of key.mode === 'minor' ? ['natural', 'raised'] : [null])
      cases.push({ id: `sample-${String(cases.length + 1).padStart(2, '0')}`, seed: Math.imul(cases.length + 1, 0x9e3779b1) >>> 0, keyId: key.id, clef, kind, minorForm });
  return cases;
}
