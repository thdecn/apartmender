import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url), output = new URL('.build/site/', root);
const vendor = new URL('../../../docs/vendor/verovio/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.json', vendor), 'utf8'));
for (const file of manifest.files) {
  const data = await readFile(new URL(file.path, vendor));
  if (data.length !== file.bytes || createHash('sha256').update(data).digest('hex') !== file.sha256) throw Error('Accepted Verovio asset drift');
}
await rm(output, { recursive: true, force: true });
const app = new URL('ear-training-spike/', output);
await mkdir(new URL('notices/', app), { recursive: true });
await cp(vendor, new URL('vendor/verovio/', output), { recursive: true });
for (const name of ['index.html', 'style.css']) await cp(new URL('src/' + name, root), new URL(name, app));
for (const entry of ['src', 'editor']) {
  const destination = entry === 'src' ? app : new URL('editor/', app);
  await mkdir(destination, { recursive: true });
  if (entry === 'editor') for (const name of ['index.html', 'style.css', 'README.md']) await cp(new URL(`editor/${name}`, root), new URL(name, destination));
  await build({ absWorkingDir: new URL('.', root).pathname, entryPoints: [`${entry}/app.mjs`], outfile: new URL('app.mjs', destination).pathname,
    bundle: true, format: 'esm', platform: 'browser', target: ['safari16', 'chrome110'], external: ['/vendor/*', '/notation/*'], legalComments: 'inline' });
}
await mkdir(new URL('notation/', output));
for (const name of ['score-renderer.js', 'score-renderer.css', 'score-preview.js'])
  await cp(new URL(`../../../docs/notation/${name}`, import.meta.url), new URL(`notation/${name}`, output));
await mkdir(new URL('melody/', app));
for (const name of ['README.md', 'review-pack.json', 'generate.mjs']) await cp(new URL(`melody/${name}`, root), new URL(`melody/${name}`, app));
await cp(new URL('editor/model.mjs', root), new URL('editor/model.mjs', app));
await cp(new URL('README.md', root), new URL('notices/README.md', app));
await cp(new URL('node_modules/smplr/README.md', root), new URL('notices/smplr-README.md', app));
await cp(new URL('node_modules/smplr/package.json', root), new URL('notices/smplr-package.json', app));
const bundle = await readFile(new URL('app.mjs', app));
await writeFile(new URL('build.json', app), JSON.stringify({ verovio: manifest.toolkitVersion, smplr: '1.3.0', bundleBytes: bundle.length, sha256: createHash('sha256').update(bundle).digest('hex') }, null, 2));
console.log('Built local-only .build/site/ear-training-spike; no generated assets committed');
