import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const root = new URL('./', import.meta.url), output = new URL('.build/site/ear-training/', root);
await rm(new URL('.build/', root), { recursive: true, force: true });
// A complete reviewable site; deployment remains an owner-controlled action.
await cp(new URL('../../docs/', root), new URL('.build/site/', root), { recursive: true });
await mkdir(new URL('notices/', output), { recursive: true });
for (const [entry, name] of [['player-entry.js', 'player.js'], ['flow-entry.js', 'flow.js']]) {
  await build({ absWorkingDir: root.pathname, entryPoints: [entry],
    nodePaths: [new URL('node_modules/', root).pathname], outfile: new URL(name, output).pathname,
    external: ['../notation/score-renderer.js'],
    bundle: true, format: 'esm', platform: 'browser', target: ['safari16', 'chrome110'], legalComments: 'inline' });
}
for (const name of ['README.md', 'package.json']) {
  await cp(new URL(`node_modules/smplr/${name}`, root), new URL(`notices/smplr-${name}`, output));
}
await cp(new URL('../../docs/ear-training/playback.md', root), new URL('notices/playback.md', output));
await cp(new URL('../../docs/ear-training/exercise-flow.md', root), new URL('notices/exercise-flow.md', output));
for (const name of ['notation-editor.css', 'exercise-flow.css']) {
  await cp(new URL('../../docs/ear-training/' + name, root), new URL(name, output));
}
const bytes = await readFile(new URL('player.js', output));
const flow = await readFile(new URL('flow.js', output));
await writeFile(new URL('build.json', output), JSON.stringify({ smplr: '1.3.0',
  sampleCommit: '009793ebf849aee57f9a213aeaf8f2d1e2178f4f', bytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  flow: { bytes: flow.length, sha256: createHash('sha256').update(flow).digest('hex') } }, null, 2));
console.log('Built complete ignored tools/ear-training/.build/site with shared Ear Training runtime and notices');
