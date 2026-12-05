// Read-only public sample downloads + native desktop decode. Not phone evidence.
import { pianoToPreset } from 'smplr';
import { chromium, webkit } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const base = 'https://raw.githubusercontent.com/smpldsnds/sfzinstruments-splendid-grand-piano/009793ebf849aee57f9a213aeaf8f2d1e2178f4f/samples/';
const reviewing = process.argv[2] === '--review-melodies';
if (process.argv.length > 3 || (process.argv.length === 3 && !reviewing)) throw Error('Expected optional --review-melodies');
const wanted = reviewing ? Array.from({ length: 50 }, (_, i) => 35 + i) : [43, 47, 48, 50, 52, 55, ...Array.from({ length: 13 }, (_, i) => 60 + i)];
const preset = pianoToPreset({ baseUrl: base, formats: ['m4a'], detune: 0, decayTime: .03 });
const names = [...new Set(preset.groups.filter(g => g.velRange[0] <= 80 && g.velRange[1] >= 80)
  .flatMap(g => g.regions.filter(r => wanted.some(n => n >= r.keyRange[0] && n <= r.keyRange[1])).map(r => r.sample)))];
const cache = new URL(`../.build/sample-probe${reviewing ? '-melodies' : ''}/`, import.meta.url); await mkdir(cache, { recursive: true });
const files = [], buffers = new Map();
for (const name of names) {
  const url = new URL(encodeURIComponent(name) + '.m4a', base).href;
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw Error(`Sample HTTP ${response.status}: ${url}`);
  const data = Buffer.from(await response.arrayBuffer()); buffers.set(url, data);
  const file = encodeURIComponent(name) + '.m4a'; await writeFile(new URL(file, cache), data);
  files.push({ url, file, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') });
}
const port = process.env.EAR_SAMPLE_PROBE_PORT || '8793';
const server = spawn(process.execPath, ['tools/serve.mjs'], { env: { ...process.env, EAR_SPIKE_PORT: port }, stdio: ['ignore', 'pipe', 'pipe'] });
const results = [];
try {
  await new Promise((resolve, reject) => { server.stdout.once('data', resolve); server.once('error', reject); server.once('exit', code => reject(Error(`Server exited ${code}`))); });
  for (const [engine, type] of [['chromium', chromium], ['webkit', webkit]]) {
    const browser = await type.launch();
    try {
      const page = await browser.newPage();
      await page.addInitScript(() => {
        window.decodedSamples = [];
        const decode = AudioContext.prototype.decodeAudioData;
        AudioContext.prototype.decodeAudioData = async function (bytes) {
          const buffer = await decode.call(this, bytes), data = buffer.getChannelData(0);
          let squares = 0; for (const value of data) squares += value * value;
          decodedSamples.push({ frames: buffer.length, sampleRate: buffer.sampleRate, rms: Math.sqrt(squares / data.length) }); return buffer;
        };
      });
      await page.route('https://raw.githubusercontent.com/smpldsnds/**', route => {
        const data = buffers.get(route.request().url());
        return route.fulfill({ status: data ? 200 : 404, contentType: 'audio/mp4', body: data || '', headers: { 'Access-Control-Allow-Origin': '*' } });
      });
      await page.goto(`http://127.0.0.1:${port}/ear-training-spike/${reviewing ? 'editor/?review=melodies' : ''}`);
      await page.getByRole('button', { name: 'Replay original + I–V–I' }).click();
      await page.waitForFunction(() => document.getElementById('status').textContent === 'scheduled');
      const decoded = await page.evaluate(() => decodedSamples);
      if (decoded.length !== files.length || decoded.some(d => d.rms <= .00001)) throw Error('Expected complete non-silent native AAC decode');
      await page.getByRole('button', { name: 'Stop', exact: true }).click();
      results.push({ engine, decoded });
    } finally { await browser.close(); }
  }
  const report = { date: new Date().toISOString(), files, results, physicalPhoneAudio: 'NOT RUN; desktop native decode is not heard phone output' };
  await writeFile(new URL('report.json', cache), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ samples: files.length, encodedBytes: files.reduce((n, f) => n + f.bytes, 0), engines: results.map(r => r.engine), result: 'passed', physicalPhoneAudio: 'NOT RUN' }));
} finally { server.kill('SIGTERM'); }
