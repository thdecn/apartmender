import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const corpus = new URL('../fixtures/notation-lab/', import.meta.url);
const fixturePath = name => fileURLToPath(new URL(name, corpus));
const { fixtures } = JSON.parse(readFileSync(fixturePath('manifest.json'), 'utf8'));

async function openLab(page) {
  await page.goto('/apartmender/rec-demo/');
  await page.getByRole('link', { name: 'Open MIDI laboratory' }).click();
}

async function selectPair(page, id) {
  await page.getByLabel('MIDI performance').setInputFiles(fixturePath(id + '.mid'));
  await page.getByLabel('Reference MusicXML').setInputFiles(fixturePath(id + '.musicxml'));
}

test('compare every starter pair from the demo without preparing recording engines', async ({ page }) => {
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
      await region.getByLabel('Score zoom').selectOption('150');
    }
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
