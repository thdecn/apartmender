import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const output = 'tools/ear-training/.build/site';
async function snapshot(directory) {
  const files = [];
  async function visit(root) {
    for (const entry of await readdir(root, { withFileTypes: true })) {
      const file = path.join(root, entry.name);
      if (entry.isDirectory()) await visit(file);
      else files.push([path.relative(directory, file), digest(await readFile(file))]);
    }
  }
  await visit(directory); return files.sort(([a], [b]) => a.localeCompare(b));
}
function build() {
  const result = spawnSync(process.execPath, ['tools/ear-training/build.mjs'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
}
test('complete entry site retains every published byte and discards stale outputs on rebuild', async () => {
  const published = await snapshot('docs'); build();
  for (const [file, hash] of published) assert.equal(digest(await readFile(path.join(output, file))), hash, file);
  const manifest = JSON.parse(await readFile(path.join(output, 'ear-training/build.json')));
  assert.equal(digest(await readFile(path.join(output, 'ear-training/flow.js'))), manifest.flow.sha256);
  assert.equal(digest(await readFile(path.join(output, 'ear-training/player.js'))), manifest.sha256);
  assert.match(await readFile(path.join(output, 'ear-training/flow.js'), 'utf8'), /\.\.\/notation\/score-renderer\.js/);
  await writeFile(path.join(output, 'obsolete-output.txt'), 'stale'); build();
  await assert.rejects(readFile(path.join(output, 'obsolete-output.txt')), { code: 'ENOENT' });
  assert.deepEqual(await snapshot('docs'), published, 'generated build cannot mutate the tracked publication baseline');
});
