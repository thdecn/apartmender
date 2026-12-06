import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { generate, reviewCases, KEYS } from '../melody/generate.mjs';
import { resolve, snapshot, musicXML, edit } from '../editor/model.mjs';
import { plan } from '../src/model.mjs';

const mod = n => ((n % 12) + 12) % 12;
function constraints(x) {
  const key = KEYS.find(k => k.id === x.keyId), pitches = x.canonical;
  assert.equal(pitches.length, 8); assert.ok(Object.isFrozen(pitches));
  assert.equal(x.canonicalNotes.length, 8); assert.ok(x.canonicalNotes.every(Object.isFrozen));
  assert.ok(Math.max(...pitches) - Math.min(...pitches) <= 12);
  assert.ok([0, key.mode === 'minor' ? 3 : 4, 7].includes(mod(pitches[0] - key.pc)));
  assert.equal(mod(pitches.at(-1)), key.pc);
  assert.equal(resolve(x.answer, key.fifths)[0].midi, pitches[0]);
  assert.ok(x.canonicalNotes.every(n => n.octave >= x.octaveBounds[0] && n.octave <= x.octaveBounds[1]));
  assert.ok(new Set(pitches).size >= 3);
  const intervals = pitches.slice(1).map((n, i) => n - pitches[i]);
  assert.ok(intervals.every(n => Math.abs(n) <= 7));
  for (let i = 0; i < intervals.length - 1; i++) if (Math.abs(intervals[i]) >= 5) {
    assert.equal(Math.sign(intervals[i + 1]), -Math.sign(intervals[i])); assert.ok(Math.abs(intervals[i + 1]) <= 4);
  }
  const xml = musicXML(x);
  assert.equal((xml.match(/<note /g) || []).length, 8);
  assert.equal((xml.match(/<duration>1<\/duration>/g) || []).length, 8);
  assert.match(xml, new RegExp(`<fifths>${key.fifths}</fifths>`));
  assert.match(xml, new RegExp(`<sign>${x.clef === 'bass' ? 'F' : 'G'}</sign>`));
  assert.deepEqual(resolve(x.canonicalNotes, key.fifths).map(n => n.midi), pitches);
  if (x.kind === 'transcription') assert.deepEqual(snapshot(x), Array(8).fill(pitches[0]));
  else {
    assert.doesNotMatch(xml, /<accidental>/);
    const initial = snapshot(x), wrong = initial.flatMap((n, i) => n === pitches[i] ? [] : [i]);
    assert.ok([1, 2].includes(wrong.length)); assert.deepEqual(wrong, x.mismatches);
    for (const i of wrong) assert.equal(Math.abs(initial[i] - pitches[i]), 1);
    const working = { ...x, answer: x.answer.map(n => ({ ...n })) };
    for (const c of x.changes) {
      assert.equal(edit(working, c.index, 'accidental', c.alter), true);
      const collateral = snapshot(working).flatMap((n, i) => n !== initial[i] && !wrong.includes(i) ? [i] : []);
      assert.deepEqual(collateral, []);
    }
    assert.deepEqual(snapshot(working), pitches);
  }
}
test('seeded examples satisfy musical/notation/repair constraints across 3000 independent contexts', () => {
  const contexts = new Set(), openers = new Set(), fifths = new Set(), forms = new Set();
  let belowTonic = false, aboveUpperTonic = false, chromatic = 0;
  for (let i = 0; i < 3000; i++) {
    const x = generate(Math.imul(i + 1, 0x9e3779b1) >>> 0); constraints(x);
    contexts.add(`${x.keyId}/${x.clef}/${x.kind}`); fifths.add(x.fifths); forms.add(x.minorForm);
    openers.add(x.degrees[0]);
    belowTonic ||= Math.min(...x.canonical) < x.cadenceTonic;
    aboveUpperTonic ||= Math.max(...x.canonical) > x.cadenceTonic + 12;
    chromatic += x.changes.length;
  }
  assert.equal(contexts.size, 40); assert.deepEqual([...fifths].sort((a,b)=>a-b), [-2, -1, 0, 1, 2]);
  assert.deepEqual([...openers].sort((a,b)=>a-b), [0,2,4,7]);
  assert.ok(forms.has('natural') && forms.has('raised')); assert.ok(belowTonic && aboveUpperTonic && chromatic > 0);
});
test('the 60-case retained corpus exactly reproduces every key/clef/type/minor-form combination', async () => {
  const pack = JSON.parse(await readFile(new URL('../melody/review-pack.json', import.meta.url)));
  assert.equal(pack.examples.length, 60); assert.equal(reviewCases().length, 60);
  const openers = new Set();
  for (const c of pack.examples) {
    const x = generate(c.seed, c); constraints(x); openers.add(x.degrees[0]);
    assert.deepEqual(x.canonical, c.canonical); assert.deepEqual(x.answer, c.initialNotes);
    assert.deepEqual(x.canonicalNotes, c.canonicalNotes); assert.deepEqual(x.changes, c.changes);
    assert.deepEqual(x, generate(c.seed, c));
  }
  assert.equal(openers.size, 4); assert.equal(pack.ownerMusicalQuality, 'PENDING');
});
test('minor natural and raised leading tones resolve differently, with i–V–i cadence and stable melody pitches', () => {
  for (const key of KEYS.filter(k => k.mode === 'minor')) for (const clef of ['treble', 'bass']) {
    for (const form of ['natural', 'raised']) {
      const x = generate(123456, { keyId:key.id, clef, kind:'transcription', minorForm:form });
      assert.equal(x.canonical[7] - x.canonical[6], form === 'raised' ? 1 : 2);
      const notes = plan(x.canonical, 96, true, x.cadenceTonic, x.mode);
      assert.deepEqual(notes.slice(0,3).map(n=>n.note-x.cadenceTonic), [0,3,7]);
      assert.deepEqual(notes.slice(3,6).map(n=>n.note-x.cadenceTonic), [-5,-1,2]);
      assert.deepEqual(notes.slice(9).map(n=>n.note), x.canonical);
    }
  }
});
test('flats, sharps, natural cancellation and octave-specific carry remain separate from canonical/submission', () => {
  const x = generate(42, {keyId:'bb-major',clef:'bass',kind:'transcription'});
  const canonical = [...x.canonical], checked = snapshot(x);
  const notes=[{step:'B',octave:3,accidental:0},{step:'B',octave:4,accidental:null},{step:'B',octave:3,accidental:null},{step:'B',octave:3,accidental:'key'}];
  assert.deepEqual(resolve(notes,-2).map(n=>n.midi),[59,70,59,58]);
  edit(x, 1, 'letter', 'B'); edit(x, 1, 'accidental', 0);
  assert.deepEqual(x.canonical, canonical); assert.ok(Object.isFrozen(checked));
  assert.notDeepEqual(snapshot(x), checked); assert.deepEqual(checked, Array(8).fill(canonical[0]));
  assert.throws(()=>generate(-1)); assert.throws(()=>generate(1,{keyId:'unknown'}));
});
