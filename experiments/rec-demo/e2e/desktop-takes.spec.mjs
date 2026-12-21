import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { parseMidi } from 'midi-file';
import { captureWav } from '../src/capture-wav.mjs';

async function openPicker(page) {
  await page.goto('/apartmender/rec-demo/');
  await page.getByRole('link', { name: 'Compare saved takes' }).click();
}

test('saved comparison JSON exports available unquantized results without model requests', async ({ page }) => {
  const workers = [], weights = [];
  page.on('worker', worker => workers.push(worker.url()));
  page.on('request', request => { if (/model\.json|weights_manifest|shard1of/.test(request.url())) weights.push(request.url()); });
  await openPicker(page);
  const transcription = { timeOrigin: 'count-in-end', timeUnit: 'seconds', tempoBPM: 90.5,
    meter: { beats: 4, beatType: 4 }, durationSeconds: 2, notes: [] };
  const results = { 'basic-pitch': { status: 'error', error: 'Score rendering failed', transcription }, magenta: { status: 'complete',
    transcription: { ...transcription, notes: [{ pitchMidi: 60, onsetSeconds: 0.35, offsetSeconds: 1.26, estimatedVelocity: 90 }] } } };
  const takes = [{ takeId: 'original-1', engineResults: results }, { takeId: 'original-2',
    engineResults: { ...results, magenta: { status: 'error', error: 'Model unavailable' } } }];
  await page.getByLabel('Saved WAV or diagnostic JSON').setInputFiles({ name: 'recordings.json',
    mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ takes })) });
  await page.getByRole('button', { name: 'Compare take' }).click();
  await expect(page.getByText('Magenta Onsets and Frames: Model unavailable')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download Spotify Basic Pitch MIDI' })).toHaveCount(2);
  const capture = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download comparison details' }).first().click();
  const details = await capture;
  await page.getByLabel('Saved WAV or diagnostic JSON').setInputFiles({ name: details.suggestedFilename(),
    mimeType: 'application/json', buffer: await readFile(await details.path()) });
  await page.getByRole('button', { name: 'Compare take' }).click();
  await expect(page.getByRole('button', { name: 'Download Spotify Basic Pitch MIDI' })).toHaveCount(1);
  const ready = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Magenta Onsets and Frames MIDI' }).click();
  const file = await ready;
  expect(file.suggestedFilename()).toBe('original-1-magenta.mid');
  const midi = parseMidi(await readFile(await file.path()));
  expect(midi.tracks[0].find(event => event.type === 'noteOn')).toMatchObject({ noteNumber: 60, velocity: 90 });
  expect(workers).toEqual([]); expect(weights).toEqual([]);
});

test('a saved WAV produces two independent downloadable silent MIDIs with the pinned engines', async ({ page }) => {
  await openPicker(page);
  const wav = captureWav(new Float32Array(48000), 48000);
  await page.getByLabel('Saved WAV or diagnostic JSON').setInputFiles({ name: 'silent.wav',
    mimeType: 'audio/wav', buffer: Buffer.from(await wav.arrayBuffer()) });
  await page.getByLabel('Quarter-note BPM').fill('90.5');
  await page.getByRole('button', { name: 'Compare take' }).click();
  await expect(page.getByText(/Basic Pitch: 0 notes/)).toBeVisible();
  await expect(page.getByText(/Magenta Onsets and Frames: 0 notes/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download Magenta Onsets and Frames MIDI' })).toBeVisible();
});
