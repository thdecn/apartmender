import { test, expect } from '@playwright/test';
import { moduleURL } from './release.mjs';
import { syntheticMicrophone } from './synthetic-microphone.mjs';
import { downloadTake } from './take-downloads.mjs';

test('microphone results engrave triplets and short releases from unchanged detector events', async ({ page }, testInfo) => {
  // At 120 BPM the bass release is just short of a whole note. The upper voice
  // has one complete triplet, then an incomplete pair, then two short repeats.
  const notes = [
    [48, 0, 1.91], [72, 0, 1 / 6], [74, 1 / 6, 1 / 3], [76, 1 / 3, 0.5],
    [77, 0.5, 2 / 3], [79, 2 / 3, 5 / 6], [81, 1, 1.125], [81, 1.25, 1.375],
  ].map(([pitchMidi, onsetSeconds, offsetSeconds]) => ({ pitchMidi, onsetSeconds, offsetSeconds }));
  await syntheticMicrophone(page);
  await page.goto('/apartmender/rec-demo/');
  await page.evaluate(async ({ url, notes }) => {
    const { InferenceWorker } = await import(url);
    InferenceWorker.prototype.initialize = async () => ({});
    InferenceWorker.prototype.infer = async () => ({ notes });
  }, { url: moduleURL('runtime.mjs'), notes });
  await page.getByLabel('Transcription engine').selectOption('both');
  await page.getByRole('button', { name: 'Prepare local engines' }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'recording');
  await page.waitForTimeout(2100); // Keep the entire deterministic performance inside the captured WAV.
  await page.getByRole('button', { name: 'Stop and transcribe' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-state', 'complete');
  const take = await downloadTake(page, testInfo, 0);
  for (const id of ['basic-pitch', 'magenta']) {
    await page.getByLabel('View result').selectOption(id);
    await expect(page.locator('#score-summary')).toContainText('Includes eighth-note triplets');
    await expect(page.locator('#score-viewer img')).toBeVisible();
    const { score, transcription } = take.engineResults[id];
    expect(transcription.notes).toEqual(notes);
    expect(score.quantization.timeOrigin).toBe('count-in-end');
    expect(score.quantization.inferredReleaseNoteIds).toEqual([1]);
    expect(score.notes[0].durationQuarters).toEqual({ numerator: 4, denominator: 1 });
    const upperVoice = await page.evaluate(xml => {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      return [...doc.querySelectorAll('measure[number="1"] > note')]
        .filter(note => note.querySelector('voice').textContent === '1')
        .map(note => ({
          pitch: note.querySelector('step')?.textContent ?? 'rest',
          ticks: Number(note.querySelector('duration').textContent),
          ratio: [...note.querySelectorAll('actual-notes, normal-notes')].map(count => count.textContent).join(':'),
          bracket: note.querySelector('tuplet')?.getAttribute('type'),
        }));
    }, score.musicXML);
    expect(upperVoice.filter(note => note.ratio)).toEqual([
      { pitch: 'C', ticks: 4, ratio: '3:2', bracket: 'start' },
      { pitch: 'D', ticks: 4, ratio: '3:2', bracket: undefined },
      { pitch: 'E', ticks: 4, ratio: '3:2', bracket: 'stop' },
    ]);
    // F and G fall back to the straight grid. G spans two tied sixteenths.
    // The following repeated A attacks each retain their own intervening rest.
    expect(upperVoice.slice(3, 10).map(note => [note.pitch, note.ticks])).toEqual([
      ['F', 3], ['G', 3], ['G', 3], ['rest', 3], ['A', 3], ['rest', 3], ['A', 3],
    ]);
    expect(score.notes.slice(4).map(n => [n.pitchMidi, n.start, n.end])).toEqual([
      [77, 12, 15], [79, 15, 21], [81, 24, 27], [81, 30, 33],
    ]);
  }
});
