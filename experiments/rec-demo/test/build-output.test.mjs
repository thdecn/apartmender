import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listFiles } from '../tools/release-output.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const published = path.resolve(root, '../../docs');
const site = path.join(root, '.build/site');
const digest = data => createHash('sha256').update(data).digest('hex');
async function snapshot(directory) {
  return new Map(await Promise.all((await listFiles(directory)).map(async file =>
    [path.relative(directory, file), digest(await readFile(file))])));
}
function build() {
  const result = spawnSync(process.execPath, ['tools/build.mjs'], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('on-demand builds produce a standalone site, preserve published bytes and remove stale site files', async () => {
  const before = await snapshot(published);
  const first = build();
  assert.equal(first.site, site);
  const release = JSON.parse(await readFile(path.join(site, 'rec-demo/release.json')));
  const manifest = JSON.parse(await readFile(path.join(site, 'rec-demo', release.manifest)));
  assert.equal(release.buildId, first.buildId);
  for (const asset of manifest.assets) {
    const bytes = await readFile(path.resolve(site, 'rec-demo', release.basePath, asset.path));
    assert.equal(bytes.length, asset.bytes, asset.path);
    assert.equal(digest(bytes), asset.sha256, asset.path);
  }
  for (const [file, hash] of before) {
    if (['rec-demo/index.html', 'rec-demo/release.json'].includes(file)) continue;
    assert.equal(digest(await readFile(path.join(site, file))), hash, file);
  }
  // A stale ordinary page must disappear, while the immutable release remains.
  await mkdir(site, { recursive: true });
  await writeFile(path.join(site, 'removed-page.html'), 'obsolete');
  const second = build();
  assert.equal(second.buildId, first.buildId);
  assert.equal((await snapshot(site)).has('removed-page.html'), false);
  assert.deepEqual(await snapshot(published), before);
});
