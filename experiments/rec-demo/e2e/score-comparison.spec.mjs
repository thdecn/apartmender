import { test, expect } from '@playwright/test';
import { end, midiBytes, noteOff, noteOn, referenceXML } from '../fixtures/midi-import-samples.mjs';
import { moduleURL } from './release.mjs';

const note = (step, duration, marks = '') =>
  `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${duration}</duration>${marks}</note>`;
const fullBar = '<forward><duration>16</duration></forward><backup><duration>16</duration></backup>';
const bar = (music, n) => `<measure number="${n}"><attributes><divisions>4</divisions></attributes>${fullBar}${music}</measure>`;
const score = (...bars) => `<score-partwise><part id="P1">${bars.map((b, i) => bar(b, i + 1)).join('')}</part></score-partwise>`;
const tie = type => `<tie type="${type}"/>`;
const rest = d => `<note><rest/><duration>${d}</duration></note>`;

async function report(page, generated, reference, attacks = []) {
  return page.evaluate(async ({ url, generated, reference, attacks }) => {
    const { compareNotation } = await import(url);
    const quarters = value => ({ numerator: value * 4, denominator: 4 });
    const notes = attacks.map(({ midi, onset, duration }, i) => ({
      id: i + 1, pitchMidi: midi, onsetQuarters: quarters(onset), durationQuarters: quarters(duration),
    }));
    const score = { musicXML: generated, notes, quantization: { gridQuarterNotes: quarters(0.25) } };
    const performed = attacks.map(({ midi, onset, duration }) => ({
      pitchMidi: midi, onsetSeconds: onset, offsetSeconds: onset + duration,
    }));
    return compareNotation(score, reference, { meter: { beats: 4 }, tempoBPM: 60, notes: performed });
  }, { url: moduleURL('score-comparison.mjs'), generated, reference, attacks });
}

test.beforeEach(async ({ page }) => { await page.goto('/apartmender/rec-demo/'); });

test('uninterrupted ties pass, staff observations stay informational, and a reattack fails rhythm', async ({ page }) => {
  const continuous = score(note('C', 8, '<staff>2</staff>'));
  const tied = score(note('C', 4, tie('start')) + note('C', 4, tie('stop')));
  const { rows } = await report(page, continuous, tied);
  expect(rows.rhythm).toEqual([]);
  expect(rows.pitch).toEqual([]);
  expect(rows.decisions).toEqual([]);
  expect(rows.spelling).toHaveLength(1);
  expect(rows.staff).toHaveLength(1);
  const twoAttacks = score(note('C', 4) + note('C', 4));
  const split = await report(page, twoAttacks, tied);
  expect(split.rows.rhythm.join(' ')).toContain('Extra reattack');
  expect(split.rows.pitch).toEqual([]);
  expect((await report(page, tied, twoAttacks)).rows.rhythm.join(' ')).toContain('Missing reattack');
});

test('a unique tie may continue in another voice', async ({ page }) => {
  const tied = score(note('C', 4, '<voice>1</voice>' + tie('start')) + note('C', 4, '<voice>2</voice>' + tie('stop')));
  const { rows } = await report(page, score(note('C', 8)), tied);
  expect(rows.rhythm).toEqual([]);
  expect(rows.pitch).toEqual([]);
  expect(rows.spelling).toHaveLength(1);
});

test('one marked roll can explain the staggered attack of another chord member', async ({ page }) => {
  const ref = score(note('C', 4, '<notations><arpeggiate/></notations>') + note('E', 4).replace('<note>', '<note><chord/>'));
  const gen = score(note('C', 4) + '<backup><duration>3</duration></backup>' + note('E', 4));
  const { rows } = await report(page, gen, ref, [{ midi: 60, onset: 0, duration: 1 }, { midi: 64, onset: 0.25, duration: 1 }]);
  expect(rows.rhythm).toHaveLength(1);
  expect(rows.decisions).toHaveLength(1);
  expect(rows.decisions[0]).toContain('keeping the reference chord');
});

test('compare written beats across bars, voices and chords with separate missing and extra pitches', async ({ page }) => {
  const reference = score(rest(12) + note('C', 4, tie('start')), note('C', 4, tie('stop')) +
    note('E', 4) + note('G', 4).replace('<note>', '<note><chord/>'));
  const generated = score(rest(12) + note('C', 4, tie('start')), note('C', 4, tie('stop')) +
    '<backup><duration>4</duration></backup>' + note('D', 4) + rest(1) + note('G', 2));
  const { rows, generatedXML, referenceXML: markedReference } = await report(page, generated, reference);
  expect(rows.pitch.join(' ')).toContain('Bar 2, beat 2 · E4 · Missing pitch');
  expect(rows.pitch.join(' ')).toContain('Bar 2, beat 1 · D4 · Extra pitch');
  expect(rows.rhythm.join(' ')).toContain('Bar 2, beat 2 · G4 · Onset moved by 0.25');
  expect(rows.rhythm.join(' ')).toContain('Duration is 0.5');
  expect(rows.decisions).toEqual([]);
  for (const xml of [generatedXML, markedReference]) {
    expect(xml).toContain('Compare bar 2');
    expect(xml).not.toContain('Compare bar 1');
  }
  expect((await report(page, reference, reference)).rows.rhythm).toEqual([]);
});

test('a pickup boundary is a rhythm finding even with identical attacks and score length', async ({ page }) => {
  const opening = note('C', 4), downbeat = note('D', 4);
  const reference = score(opening, downbeat + rest(8)).replaceAll(fullBar, '');
  const generated = score(opening + downbeat + rest(8));
  const result = await report(page, generated, reference);
  expect(result.rows.pitch).toEqual([]);
  expect(result.rows.rhythm).toEqual(['Missing barline at quarter beat 1 from score zero (start of reference bar 2).']);
  expect(result.generatedXML).toContain('Compare bar 1');
  expect(result.referenceXML).toContain('Compare bar 2');
  const paddedPickup = score(opening + rest(12), downbeat + rest(8));
  const delayedDownbeat = await report(page, paddedPickup, reference);
  expect(delayedDownbeat.rows.rhythm.some(row => row.includes('Onset moved by 3'))).toBe(true);
  expect(delayedDownbeat.rows.rhythm.some(row => row.includes('Missing barline at quarter beat 1'))).toBe(true);
});

test('a late attack is a rhythm difference, including shifts greater than a beat', async ({ page }) => {
  const ref = score(note('C', 4));
  const result = await report(page, score(rest(8) + note('C', 4)), ref);
  expect(result.rows.pitch).toEqual([]);
  expect(result.rows.rhythm).toHaveLength(1);
  expect(result.rows.rhythm[0]).toContain('Onset moved by 2');
  const twice = note('C', 1) + rest(3) + note('C', 1);
  const shifted = await report(page, score(rest(3) + twice), score(twice));
  expect(shifted.rows.pitch).toEqual([]);
  expect(shifted.rows.rhythm).toHaveLength(2);
  expect(shifted.rows.rhythm.every(row => row.includes('Onset moved by 0.75'))).toBe(true);
  const phrase = note('C', 1) + rest(3) + note('C', 2);
  const delayed = await report(page, score(rest(4) + phrase), score(phrase));
  expect(delayed.rows.pitch).toEqual([]);
  expect(delayed.rows.rhythm).toHaveLength(2);
  expect(delayed.rows.rhythm.every(row => row.includes('Onset moved by 1'))).toBe(true);
});

test('a late detached attack can also need a duration decision and retains each score’s pitch spelling', async ({ page }) => {
  const ref = score(note('E', 16, '<notations><articulations><staccato/></articulations></notations>')
    .replace('</step>', '</step><alter>-1</alter>'));
  const gen = score(rest(1) + note('D', 7).replace('</step>', '</step><alter>1</alter>'));
  const { rows } = await report(page, gen, ref, [{ midi: 63, onset: 0.25, duration: 1.75 }]);
  expect(rows.rhythm).toHaveLength(2);
  expect(rows.pitch).toEqual([]);
  expect(rows.decisions).toHaveLength(1);
  expect(rows.decisions[0]).toContain('E♭4 (reference), D♯4 (generated)');
});

test('owner recommendations identify repeated notes within the same bar', async ({ page }) => {
  const marked = note('C', 4, '<notations><articulations><staccato/></articulations></notations>');
  const ref = score(marked + marked);
  const gen = score(note('C', 2) + rest(2) + note('C', 2));
  const { rows: { decisions } } = await report(page, gen, ref, [0, 1].map(onset => ({ midi: 60, onset, duration: 0.5 })));
  expect(decisions).toHaveLength(2);
  expect(decisions[0]).toContain('Bar 1, beat 1 · C4');
  expect(decisions[1]).toContain('Bar 1, beat 2 · C4');
});

async function reconstructReport(page, xml, bytes) {
  return page.evaluate(async ({ bundleURL, comparisonURL, bytes, xml }) => {
    const { reconstructExperiment } = await import(bundleURL);
    const { compareNotation } = await import(comparisonURL);
    const { score, pair } = await reconstructExperiment(new File([Uint8Array.from(bytes)], 'test.mid'),
      new File([xml], 'test.musicxml'));
    return compareNotation(score, pair.referenceMusicXML, pair.handoff).rows;
  }, { bundleURL: moduleURL('midi-bundle.mjs'), comparisonURL: moduleURL('score-comparison.mjs'), bytes: [...bytes], xml });
}

test('repeat signs and numbered endings compare once in written order', async ({ page }) => {
  const section = referenceXML.replace('<note>', '<barline location="left"><repeat direction="forward"/></barline><note>');
  const xml = section.replace('</part>', [
    '<measure number="2"><barline location="left"><ending number="1" type="start"/></barline>',
    note('D', 16), '<barline location="right"><ending number="1" type="stop"/><repeat direction="backward" times="3"/></barline></measure>',
    '<measure number="3"><barline location="left"><ending number="2,3" type="start"/></barline>',
    note('E', 16), '<barline location="right"><ending number="2,3" type="stop"/></barline></measure></part>',
  ].join(''));
  const performance = pitches => midiBytes([...pitches.flatMap(pitch => [noteOn(0, pitch), noteOff(1920, pitch)]), end(0)]);
  const once = await reconstructReport(page, xml, performance([60, 62, 64]));
  expect(Object.values(once).flat()).toEqual([]);
  const unfolded = await reconstructReport(page, xml, performance([60, 62, 60, 64, 60, 64]));
  expect(unfolded.pitch.filter(row => row.includes('Extra pitch'))).toHaveLength(3);
  expect(unfolded.rhythm.some(row => row.includes('Score ends'))).toBe(true);
});

test('a tie into two endings follows only the written predecessor', async ({ page }) => {
  const ref = score(note('C', 16, tie('start')),
    '<barline location="left"><ending number="1" type="start"/></barline>' + note('C', 4, tie('stop')) + note('D', 12) +
    '<barline location="right"><ending number="1" type="stop"/><repeat direction="backward"/></barline>',
    '<barline location="left"><ending number="2" type="start"/></barline>' + note('C', 16, tie('stop')));
  const gen = score(note('C', 16, tie('start')), note('C', 4, tie('stop')) + note('D', 12), note('C', 16));
  expect(Object.values((await report(page, gen, ref)).rows).flat()).toEqual([]);
  const broken = ref.replaceAll('<ending number="2" type="start"/>', '');
  await expect(report(page, gen, broken)).rejects.toThrow('Unmatched or ambiguous tied continuation');
});

test('midpoint attacks and durations each retain their own recommendation', async ({ page }) => {
  const quarter = referenceXML.replace('<duration>16</duration>', '<duration>4</duration>').replace('whole', 'quarter')
    .replace('</measure>', rest(12) + '</measure>');
  const midpointAttack = await reconstructReport(page, quarter, midiBytes([noteOn(60), noteOff(480), end(1380)]));
  expect(midpointAttack.decisions).toHaveLength(1);
  expect(midpointAttack.decisions[0]).toContain('recommend retaining the reference onset');
  const midpointRelease = await reconstructReport(page, quarter, midiBytes([noteOn(0), noteOff(540), end(1380)]));
  expect(midpointRelease.decisions).toHaveLength(1);
  expect(midpointRelease.decisions[0]).toContain('recommend retaining the reference duration');
  const shifted = await reconstructReport(page, quarter, midiBytes([noteOn(120), noteOff(480), end(1320)]));
  expect(shifted.rhythm).toHaveLength(1);
  expect(shifted.decisions).toEqual([]);
});

test('integer MIDI tempo rounding keeps a clear grid-duration error out of owner review', async ({ page }) => {
  const xml = referenceXML.replaceAll('60', '110');
  const bytes = midiBytes([{ deltaTime: 0, meta: true, type: 'setTempo', microsecondsPerBeat: 545455 },
    noteOn(0), noteOff(480), end(1440)]);
  const rows = await reconstructReport(page, xml, bytes);
  expect(rows.rhythm).toHaveLength(1);
  expect(rows.rhythm[0]).toContain('Duration is 1 quarter beats');
  expect(rows.decisions).toEqual([]);
});

test('an articulated release produces one owner recommendation in the live comparison and on bundle reopen', async ({ page }) => {
  await page.getByRole('link', { name: 'Open MIDI laboratory' }).click();
  await page.evaluate(() => {
    window.renderedPages = [];
    const createURL = URL.createObjectURL.bind(URL);
    URL.createObjectURL = blob => {
      if (blob.type === 'image/svg+xml') window.renderedPages.push(blob.text());
      return createURL(blob);
    };
  });
  const xml = referenceXML.replace('</note>', '<notations><articulations><staccato/></articulations></notations></note>');
  // A one-tick performed onset rounds back to the written beat.
  const midi = midiBytes([noteOn(1), noteOff(959), end(960)]);
  await page.getByLabel('MIDI performance').setInputFiles({ name: 'detached.mid', mimeType: 'audio/midi', buffer: Buffer.from(midi) });
  await page.getByLabel('Reference MusicXML').setInputFiles({ name: 'detached.musicxml', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await page.getByRole('button', { name: 'Compare scores' }).click();
  const queue = page.locator('#notation-findings details').filter({ hasText: 'Musical decisions for owner review' });
  await expect(page.locator('#lab-status')).toContainText('Loaded the first page');
  await expect(queue.locator('li')).toHaveCount(1);
  await expect(queue).toContainText('Bar 1, beat 1 · C4');
  await expect(queue).toContainText('recommend retaining the reference duration');
  await expect(page.locator('#reference-xml')).toHaveText(xml);
  const labels = await page.evaluate(async () => (await Promise.all(window.renderedPages)).map(svg =>
    new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement.textContent.includes('Compare bar 1')));
  expect(labels).toEqual([true, true]);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save experiment bundle' }).click();
  await page.getByLabel('Or reopen an experiment bundle').setInputFiles(await (await downloaded).path());
  await page.getByRole('button', { name: 'Open bundle' }).click();
  await expect(page.locator('#lab-status')).toContainText('Loaded the first page');
  await expect(queue.locator('li')).toHaveCount(1);
  await expect(queue.locator('li')).toBeVisible();
  await expect(queue.locator('li')).toContainText('Bar 1, beat 1 · C4');
});
