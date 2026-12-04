import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

test('missing browser assets return 404 without crashing subsequent refreshes', { timeout: 10000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'ear-spike-server-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'tools'));
  await mkdir(join(root, '.build/site/ear-training-spike'), { recursive: true });
  await cp(new URL('../tools/serve.mjs', import.meta.url), join(root, 'tools/serve.mjs'));
  await writeFile(join(root, '.build/site/ear-training-spike/index.html'), '<h1>Playback spike</h1>');
  await writeFile(join(root, '.build/site/ear-training-spike/renderer.js'), 'export const rendered = true;');

  const reservation = createServer().listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const child = spawn(process.execPath, [join(root, 'tools/serve.mjs')], {
    env: { ...process.env, EAR_SPIKE_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe']
  });
  let errors = '';
  child.stderr.setEncoding('utf8').on('data', data => { errors += data; });
  const exited = once(child, 'exit');
  const lines = createInterface({ input: child.stdout });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
    lines.close();
    if (errors) t.diagnostic(errors);
  });
  await Promise.race([
    once(lines, 'line'),
    exited.then(([code]) => { throw Error(`Server exited before startup (${code}): ${errors}`); })
  ]);
  const request = async path => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(2000) });
    const body = await response.text();
    return { status: response.status, body, type: response.headers.get('content-type') };
  };
  const page = await request('/ear-training-spike/');
  assert.equal(page.status, 200);
  assert.equal(page.type, 'text/html');
  assert.match(page.body, /Playback spike/);
  const module = await request('/ear-training-spike/renderer.js');
  assert.equal(module.status, 200);
  assert.equal(module.type, 'text/javascript');
  for (const missing of ['/favicon.ico', '/ear-training-spike/missing.mjs', '/ear-training-spike/missing/']) {
    assert.equal((await request(missing)).status, 404);
    assert.deepEqual(await request('/ear-training-spike/'), page);
  }
  assert.equal(child.exitCode, null);
  assert.equal(errors, '');
});
