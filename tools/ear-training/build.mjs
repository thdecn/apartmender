import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const root = new URL('./', import.meta.url), output = new URL('.build/site/ear-training/', root);
await rm(new URL('.build/', root), { recursive: true, force: true });
await mkdir(new URL('notices/', output), { recursive: true });
await build({ absWorkingDir: root.pathname, entryPoints: ['player-entry.js'],
  nodePaths: [new URL('node_modules/', root).pathname], outfile: new URL('player.js', output).pathname,
  bundle: true, format: 'esm', platform: 'browser', target: ['safari16', 'chrome110'], legalComments: 'inline' });
for (const name of ['README.md', 'package.json']) {
  await cp(new URL(`node_modules/smplr/${name}`, root), new URL(`notices/smplr-${name}`, output));
}
await cp(new URL('../../docs/ear-training/playback.md', root), new URL('notices/playback.md', output));
const bytes = await readFile(new URL('player.js', output));
await writeFile(new URL('build.json', output), JSON.stringify({ smplr: '1.3.0',
  sampleCommit: '009793ebf849aee57f9a213aeaf8f2d1e2178f4f', bytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex') }, null, 2));
console.log('Built ignored tools/ear-training/.build/site/ear-training/player.js with notices');
