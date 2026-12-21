import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';

export async function downloadTake(page, testInfo, index) {
  const row = page.locator('#captured-takes li').nth(index);
  async function save(label) {
    const pending = page.waitForEvent('download');
    await row.getByRole('button', { name: label }).click();
    const file = await pending;
    const name = file.suggestedFilename();
    await file.saveAs(testInfo.outputPath(name));
    return { name, bytes: await readFile(testInfo.outputPath(name)) };
  }
  const wav = await save('Download WAV');
  const json = await save('Download JSON');
  const report = JSON.parse(json.bytes);
  expect(report.takes).toHaveLength(1);
  const [take] = report.takes;
  expect(wav.name).toBe(take.takeId + '.wav');
  expect(json.name).toBe(take.takeId + '.json');
  expect(report.takeId).toBe(take.takeId);
  const decoded = await page.evaluate(async ({ base64, rate }) => {
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    const signal = await new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes.buffer);
    return { channels: signal.numberOfChannels, frames: signal.length, rate: signal.sampleRate };
  }, { base64: wav.bytes.toString('base64'), rate: take.audio.captureSampleRate });
  expect(decoded).toEqual({ channels: 1, rate: take.audio.captureSampleRate,
    frames: take.audio.timing.stopFrame - take.audio.timing.scoreOriginFrame });
  return take;
}
