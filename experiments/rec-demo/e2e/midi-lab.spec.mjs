import { musicalStructure } from './musical-structure.mjs';
import { test, expect } from '@playwright/test';
import { midiBytes, noteOn, noteOff, end, referenceXML } from '../fixtures/midi-import-samples.mjs';
import { buildStraightScore } from '../src/score.mjs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const corpus = new URL('../fixtures/notation-lab/', import.meta.url);
const fixturePath = (name, directory = corpus) => fileURLToPath(new URL(name, directory));
const { fixtures } = JSON.parse(readFileSync(fixturePath('manifest.json'), 'utf8'));

async function openLab(page) {
  await page.goto('/apartmender/rec-demo/');
  await page.getByRole('link', { name: 'Open MIDI laboratory' }).click();
}

async function selectPair(page, id, directory = corpus) {
  await page.getByLabel('MIDI performance').setInputFiles(fixturePath(id + '.mid', directory));
  await page.getByLabel('Reference MusicXML').setInputFiles(fixturePath(id + '.musicxml', directory));
}

test('compare every starter pair from the demo without preparing recording engines', async ({ page }, testInfo) => {
  const requests = [], workers = [];
  page.on('request', request => requests.push(request.url()));
  page.on('worker', worker => workers.push(worker.url()));
  await openLab(page);
  for (const fixture of fixtures) {
    await selectPair(page, fixture.id);
    await expect(page.getByRole('heading', { name: 'Generated score' })).toBeHidden();
    await page.getByRole('button', { name: 'Compare scores' }).click();
    await expect(page.locator('#lab-status')).toHaveText('Loaded the first page of each score.');
    await expect(page.locator('#timing')).toContainText('60 quarter-note BPM · 4/4 meter · Score starts at MIDI tick 0');
    await expect(page.locator('#timing')).toContainText(fixture.midi.notes.length + ' note events');
    const rows = page.locator('#events tr');
    await expect(rows).toHaveCount(fixture.midi.notes.length);
    for (const [index, note] of fixture.midi.notes.entries()) {
      const cells = await rows.nth(index).locator('td').allTextContents();
      expect(cells[0]).toBe(String(note.pitchMidi));
      expect(Number(cells[1])).toBeCloseTo(note.onsetTick / fixture.midi.ticksPerQuarter);
      expect(Number(cells[2])).toBeCloseTo(note.offsetTick / fixture.midi.ticksPerQuarter);
      expect(cells.slice(3)).toEqual([`${note.velocity} (midi)`, '—']);
    }
    for (const name of ['Generated score', 'Reference score']) {
      const region = page.getByRole('region', { name, exact: true });
      await expect(region.getByRole('img')).toBeVisible();
      await region.getByLabel('Score zoom').selectOption('200');
    }
    // Keep the mobile interaction checks above; capture a zoomed desktop pair for the owner.
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 1440, height: 510 });
    const capture = testInfo.outputPath(fixture.id + '.png');
    await page.locator('.score-comparison').screenshot({ path: capture });
    await testInfo.attach(fixture.id, { path: capture, contentType: 'image/png' });
    await page.setViewportSize(viewport);
    expect(await page.locator('#reference-xml').textContent()).toBe(readFileSync(fixturePath(fixture.id + '.musicxml'), 'utf8'));
    expect(await page.locator('#generated-xml').textContent()).toContain('<staves>2</staves>');
  }
  expect(workers).toEqual([]);
  expect(requests.filter(url => /inference-worker|magenta-worker|model\.json|weights\.bin|supabase|musicxml\.org/i.test(url))).toEqual([]);
  await page.getByRole('link', { name: 'Back to recording demo' }).click();
  const engines = page.getByLabel('Transcription engine');
  for (const mode of ['magenta', 'both', 'basic-pitch']) {
    await engines.selectOption(mode);
    await expect(engines).toHaveValue(mode);
  }
  await expect(page.getByRole('button', { name: 'Prepare local engines' })).toBeEnabled();
  await page.getByRole('button', { name: 'Tap tempo' }).click();
  await expect(page.locator('#tempo')).toContainText('Tap again');
});

test('invalid input and a failed engraving can be corrected or retried', async ({ page }) => {
  await openLab(page);
  await selectPair(page, 'silence');
  const compare = page.getByRole('button', { name: 'Compare scores' });
  await page.getByLabel('MIDI performance').setInputFiles({ name: 'invalid.mid', mimeType: 'audio/midi', buffer: Buffer.from('invalid') });
  await compare.click();
  await expect(page.locator('#lab-error')).toContainText('Unable to compare scores');
  await expect(page.locator('#lab-result')).toBeHidden();
  await selectPair(page, 'c-major-eighths');
  await page.evaluate(() => {
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = async function () {
      HTMLImageElement.prototype.decode = decode;
      throw new Error('Image decode interrupted');
    };
  });
  await compare.click();
  await expect(page.locator('#lab-error')).toContainText('Image decode interrupted');
  await expect(page.locator('#lab-status')).toBeEmpty();
  await expect(page.locator('#events tr')).toHaveCount(8);
  expect(await page.locator('#generated-xml').textContent()).toContain('<staves>2</staves>');
  expect(await page.locator('#reference-xml').textContent()).toBe(readFileSync(fixturePath('c-major-eighths.musicxml'), 'utf8'));
  await expect(page.locator('#lab-result img')).toHaveCount(1);
  await compare.click();
  await expect(page.locator('#lab-status')).toHaveText('Loaded the first page of each score.');
  await expect(page.locator('#events tr')).toHaveCount(8);
});

async function saveBundle(page) {
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save experiment bundle' }).click();
  return JSON.parse(readFileSync(await (await downloaded).path(), 'utf8'));
}

async function openBundleFile(page, data) {
  await page.getByLabel('Or reopen an experiment bundle').setInputFiles({
    name: 'experiment.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  });
  await page.getByRole('button', { name: 'Open bundle' }).click();
}

test('portable bundles reproduce the starter corpus in a fresh browser context', async ({ page, browser }) => {
  await openLab(page);
  for (const fixture of fixtures) {
    await selectPair(page, fixture.id);
    await page.getByRole('button', { name: 'Compare scores' }).click();
    await expect(page.locator('#lab-status')).toContainText('Loaded the first page');
    const original = await saveBundle(page);
    for (const [source, extension] of [['midi', 'mid'], ['musicXML', 'musicxml']]) {
      const file = original.sources[source];
      expect(file.name).toBe(fixture.id + '.' + extension);
      const bytes = readFileSync(fixturePath(file.name));
      expect(Buffer.from(file.base64, 'base64').equals(bytes)).toBe(true);
      expect(file.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    }
    const reopened = await browser.newPage();
    try {
      await reopened.goto(page.url());
      // Engraving needs the pinned static viewer and its local page images.
      const unexpectedRequests = [];
      const origin = new URL(page.url()).origin;
      await reopened.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.protocol === 'blob:') return route.continue();
        if (url.origin === origin && url.pathname.includes('/vendor/verovio/') && route.request().method() === 'GET') return route.continue();
        unexpectedRequests.push(url.href);
        return route.abort();
      });
      await openBundleFile(reopened, original);
      await expect(reopened.locator('#lab-status')).toContainText('Loaded the first page');
      await expect(reopened.locator('#events tr')).toHaveCount(fixture.midi.notes.length);
      const { musicXML: originalXML, ...originalDiagnostics } = original.result;
      const expected = await musicalStructure(page, originalXML);
      expect(await musicalStructure(page, await reopened.locator('#generated-xml').textContent())).toEqual(expected);
      const exported = await saveBundle(reopened);
      const { musicXML, ...diagnostics } = exported.result;
      expect(await musicalStructure(page, musicXML)).toEqual(expected);
      expect(diagnostics).toEqual(originalDiagnostics);
      for (const key of ['format', 'version', 'configuration', 'sources']) expect(exported[key]).toEqual(original[key]);
      expect(unexpectedRequests).toEqual([]);
    } finally { await reopened.close(); }
  }
});

test('bad bundle version, damaged source and changed evidence fail visibly, then a valid bundle reopens', async ({ page }) => {
  await openLab(page);
  await selectPair(page, 'c-major-eighths');
  await page.getByRole('button', { name: 'Compare scores' }).click();
  const original = await saveBundle(page);
  const xml = original.result.musicXML;
  const inconsistentScores = [
    'different',
    xml.replace(/<part-list>.*?<\/part-list>/s, ''),
    xml.replace('<part id="P1">', '<part id="unknown">'),
    xml.replace('<step>C</step>', '<step>G</step>'),
    xml.replace('<alter>0</alter>', '<alter>1</alter>'),
    xml.replace('<duration>2</duration>', '<duration>4</duration>'),
    xml.replace('</note>', '<notations><articulations><staccato/></articulations></notations></note>'),
    xml.replace('<direction-type>', '<direction-type><pedal type="start"/></direction-type><direction-type>'),
    xml.replace('<sound tempo=', '<sound damper-pedal="yes" tempo='),
    xml.replace('<beat-unit>quarter</beat-unit>', '<beat-unit>half</beat-unit>'),
    xml.replace(/<direction-type>.*?<\/direction-type>/s, ''),
  ];
  const changedSource = structuredClone(original);
  changedSource.sources.midi.sha256 = '0'.repeat(64);
  for (const [file, message] of [
    [{ ...original, version: 2 }, 'Unsupported MIDI laboratory bundle version'],
    [changedSource, 'MIDI checksum mismatch'],
    ...inconsistentScores.map(musicXML => [
      { ...original, result: { ...original.result, musicXML } }, 'differs from the saved bundle',
    ]),
    [{ ...original, configuration: {} }, 'Unsupported bundle configuration'],
  ]) {
    await openBundleFile(page, file);
    await expect(page.locator('#lab-error')).toContainText(message);
    await expect(page.locator('#lab-result')).toBeHidden();
  }
  const equivalentXML = original.result.musicXML.replace('<measure number="1">', '<measure number="1"><print new-system="yes"/>')
    .replaceAll('<note id=', '<note default-x="20" relative-y="2" id=')
    .replaceAll('<alter>0</alter>', '').replaceAll('id="P1"', 'id="Piano"').replaceAll('><', '>\n  <')
    .replace('<divisions>4</divisions>', '<divisions>8</divisions>')
    .replace(/<duration>(\d+)<\/duration>/g, (_, ticks) => `<duration>${Number(ticks) * 2}</duration>`);
  await openBundleFile(page, { ...original, result: { ...original.result, musicXML: equivalentXML } });
  await expect(page.locator('#lab-status')).toContainText('Loaded the first page');
});

test('silent bundle accepts independent staff voices serialized in reverse order', async ({ page }) => {
  await openLab(page);
  await selectPair(page, 'silence');
  await page.getByRole('button', { name: 'Compare scores' }).click();
  const saved = await saveBundle(page);
  const swapped = saved.result.musicXML.replace(/(<note>.*?<\/note>)(<backup>.*?<\/backup>)(<note>.*?<\/note>)/s, '$3$2$1');
  expect(swapped).not.toBe(saved.result.musicXML);
  await openBundleFile(page, { ...saved, result: { ...saved.result, musicXML: swapped } });
  await expect(page.locator('#lab-status')).toContainText('Loaded the first page');
  await expect(page.locator('#events tr')).toHaveCount(0);
});

test('bundle verifies playback and written ties independently across a barline', async ({ page }) => {
  await openLab(page);
  await page.getByLabel('MIDI performance').setInputFiles({
    name: 'cross-bar.mid', mimeType: 'audio/midi', buffer: Buffer.from(midiBytes([noteOn(1440), noteOff(960), end(1440)])),
  });
  await page.getByLabel('Reference MusicXML').setInputFiles({
    name: 'reference.musicxml', mimeType: 'application/xml', buffer: Buffer.from(referenceXML),
  });
  await page.getByRole('button', { name: 'Compare scores' }).click();
  const saved = await saveBundle(page);
  for (const tag of ['tie', 'tied']) {
    const xml = saved.result.musicXML;
    expect(xml).toContain(`<${tag} type="start"/>`);
    expect(xml).toContain(`<${tag} type="stop"/>`);
    const musicXML = xml.replaceAll(`<${tag} type="start"/>`, '').replaceAll(`<${tag} type="stop"/>`, '');
    await openBundleFile(page, { ...saved, result: { ...saved.result, musicXML } });
    await expect(page.locator('#lab-error')).toContainText('differs from the saved bundle');
    await expect(page.locator('#lab-result')).toBeHidden();
  }
  await openBundleFile(page, saved);
  await expect(page.locator('#lab-status')).toContainText('Loaded the first page');
});

const gradedPieces = [
  { title: 'Grade 1 Reinagle Minuet in C', folder: 'grade-1-reinagle', id: 'reinagle-minuet-in-c',
    attacks: 100, tempo: 120, seconds: 24 },
  { title: 'Grade 2 Petzold Minuet in G minor', folder: 'grade-2-petzold', id: 'petzold-minuet-in-g-minor',
    attacks: 199, tempo: 140, seconds: 41.142816 },
  { title: 'Grade 3 Minuet in G', folder: 'grade-3-minuet', id: 'minuet-in-g-bwv-anh-116',
    attacks: 310, tempo: 125, seconds: 57.6 },
];

for (const piece of gradedPieces) {
  test(piece.title + ' preserves pitch and rhythm across the written score', async ({ page }) => {
    const directory = new URL('../fixtures/abrsm/' + piece.folder + '/', import.meta.url);
    await openLab(page);
    await selectPair(page, piece.id, directory);
    await page.getByRole('button', { name: 'Compare scores' }).click();
    await expect(page.locator('#lab-status')).toContainText('Loaded the first page');
    await expect(page.locator('#events tr')).toHaveCount(piece.attacks);
    const timing = page.locator('#timing');
    await expect(timing).toContainText(piece.tempo + ' quarter-note BPM · 3/4 meter');
    const findings = page.locator('#notation-findings');
    await expect(timing).toContainText(piece.seconds + ' s · ' + piece.attacks + ' note events');
    await expect(findings).toContainText('Missing and extra pitches (0)');
    await expect(findings).toContainText('Rhythm differences (0)');
    await expect(findings).toContainText('Musical decisions for owner review (0)');
  });
}

test('a saved triplet score reopens with its original rhythm policy and bracket marks', async ({ page }) => {
  await openLab(page);
  await selectPair(page, 'minuet-in-g-bwv-anh-116', new URL('../fixtures/abrsm/grade-3-minuet/', import.meta.url));
  await page.getByRole('button', { name: 'Compare scores' }).click();
  const saved = await saveBundle(page);
  expect(saved.configuration.rhythmPolicy).toBe('complete-eighth-triplets');
  expect(saved.result.musicXML.match(/<time-modification>/g)).toHaveLength(6);
  const reopenXML = musicXML => openBundleFile(page, { ...saved, result: { ...saved.result, musicXML } });
  const repositioned = saved.result.musicXML.replace('<tuplet type="start"/>', '<tuplet type="start" default-x="5" relative-y="2"/>');
  expect(repositioned).not.toBe(saved.result.musicXML);
  await reopenXML(repositioned.replace('</time-modification>', '<normal-type>eighth</normal-type></time-modification>'));
  await expect(page.locator('#lab-status')).toContainText('Loaded the first page');
  for (const changed of [
    saved.result.musicXML.replace('<tuplet type="stop"/>', ''),
    saved.result.musicXML.replace('</time-modification>', '<normal-type>quarter</normal-type></time-modification>'),
    saved.result.musicXML.replace('</time-modification>', '<normal-type>eighth</normal-type><normal-dot/></time-modification>'),
  ]) {
    await reopenXML(changed);
    await expect(page.locator('#lab-error')).toContainText('differs from the saved bundle');
  }

  const configuration = { durationPolicy: 'infer-short-release', scoreOriginTick: 0 };
  const { musicXML, quantization } = buildStraightScore(saved.result.handoff, configuration);
  await openBundleFile(page, { ...saved, configuration, result: { ...saved.result, musicXML, quantization } });
  await expect(page.locator('#lab-status')).toContainText('Loaded the first page');
  await expect(page.locator('#generated-xml')).toHaveText(musicXML);
});
