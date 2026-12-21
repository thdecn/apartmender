import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { listFiles, retainRelease } from './release-output.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const publishedSite = path.resolve(root, '../../docs');
const siteRoot = path.join(root, '.build/site');
const publicRoot = path.join(siteRoot, 'rec-demo');
const releaseStore = path.join(root, '.build/releases');
const magentaVendor = path.resolve(root, '../../docs/vendor/magenta-onsets-frames-uni-q2');
const vendor = path.resolve(root, '../../docs/vendor/verovio');
const digest = data => createHash('sha256').update(data).digest('hex');
const readJSON = async file => JSON.parse(await readFile(file, 'utf8'));
// Check the reused Apartmender asset package before distributing any files.
const verovio = await readJSON(path.join(vendor, 'manifest.json'));
for (const file of verovio.files) {
  const bytes = await readFile(path.join(vendor, file.path));
  if (bytes.byteLength !== file.bytes || digest(bytes) !== file.sha256) {
    throw new Error(`Pinned Verovio asset drift: ${file.path}`);
  }
}
const magenta = await readJSON(path.join(magentaVendor, 'manifest.json'));
for (const file of magenta.files) {
  const bytes = await readFile(path.join(magentaVendor, file.path));
  if (bytes.length !== file.bytes || digest(bytes) !== file.sha256) throw new Error(`Pinned Magenta asset drift: ${file.path}`);
}
// Preserve the last published unversioned graph for cached pre-release HTML.
const legacyRoot = path.join(publishedSite, 'rec-demo');
const legacy = await readJSON(path.join(legacyRoot, 'asset-manifest.json'));
for (const asset of legacy.assets) {
  const data = await readFile(path.join(legacyRoot, asset.path));
  if (data.length !== asset.bytes || digest(data) !== asset.sha256) throw new Error(`Legacy asset drift: ${asset.path}`);
}
const scoreIndex = path.join(publishedSite, 'notation/score-index.js');
const buildHash = createHash('sha256');
for (const file of [...await listFiles(path.join(root, 'src')), path.join(root, 'package-lock.json'), path.join(root, 'tools/build.mjs'),
  path.join(root, 'tools/release-output.mjs'), scoreIndex, path.join(vendor, 'manifest.json'), path.join(magentaVendor, 'manifest.json')]) {
  buildHash.update(path.relative(root, file)).update(await readFile(file));
}
const buildId = buildHash.digest('hex').slice(0, 16);
const basePath = `releases/${buildId}/`;
const out = await mkdtemp(path.join(tmpdir(), 'piano-release-'));
try {
  for (const file of await readdir(path.join(root, 'src'))) {
    if (['inference-worker.mjs', 'magenta-worker.mjs', 'magenta-compat.mjs'].includes(file)) continue;
    if (file === 'runtime.mjs') {
      // Only the shared pinned vendor lives outside the immutable release graph.
      const source = await readFile(path.join(root, 'src', file), 'utf8');
      await writeFile(path.join(out, file), source.replaceAll("'../vendor/", "'../../../vendor/"));
    } else await cp(path.join(root, 'src', file), path.join(out, file));
  }
  await cp(path.join(root, 'node_modules/@spotify/basic-pitch/model'), path.join(out, 'model'), { recursive: true });
  const result = await build({ absWorkingDir: root, entryPoints: ['src/inference-worker.mjs'],
    outfile: path.join(out, 'inference-worker.js'), bundle: true, format: 'esm', platform: 'browser',
    target: ['safari16', 'chrome110'], minify: true, metafile: true, legalComments: 'external' });

  const magentaResult = await build({ absWorkingDir: root, entryPoints: ['src/magenta-worker.mjs'],
    outfile: path.join(out, 'magenta-worker.js'), bundle: true, format: 'esm', platform: 'browser',
    target: ['safari16', 'chrome110'], minify: true, metafile: true, legalComments: 'external',
    plugins: [{ name: 'magenta-worker-compat', setup(builder) {
      builder.onResolve({ filter: /\/compat\/global$/ }, () => ({ path: path.join(root, 'src/magenta-compat.mjs') }));
      builder.onLoad({ filter: /@magenta\/music\/esm\/core\/audio_utils\.js$/ }, async ({ path: file }) => ({
        // fft.js is CommonJS; preserve its constructor under native ESM bundling.
        contents: (await readFile(file, 'utf8')).replace("import * as FFT from 'fft.js';", "import FFT from 'fft.js';")
          // Only the host resamples. Exclude Magenta's unused AudioBuffer/Node
          // resampler dependency (which requires dynamic code generation).
          .replace("import * as ndarray from 'ndarray';", `import { unsupportedAudioBuffer as ndarray } from ${JSON.stringify(path.join(root, 'src/magenta-compat.mjs'))};`)
          .replace("import * as resample from 'ndarray-resample';", `import { unsupportedAudioBuffer as resample } from ${JSON.stringify(path.join(root, 'src/magenta-compat.mjs'))};`), loader: 'js',
      }));
    } }] });
  Object.assign(result.metafile.inputs, magentaResult.metafile.inputs);
  const midiResult = await build({ absWorkingDir: root, entryPoints: ['src/midi-import.mjs', 'src/generated-measures.mjs', 'src/performance-midi.mjs'],
    outdir: out, outExtension: { '.js': '.mjs' }, bundle: true, format: 'esm', platform: 'browser',
    target: ['safari16', 'chrome110'], metafile: true, legalComments: 'external' });
  Object.assign(result.metafile.inputs, midiResult.metafile.inputs);

  // Retain license files for every actual bundled package, including transitives.
  const packages = new Map();
  for (const input of Object.keys(result.metafile.inputs)) {
    if (!input.includes('node_modules/')) continue;
    let directory = path.dirname(path.resolve(root, input));
    while (directory.startsWith(path.join(root, 'node_modules'))) {
      try {
        const pkg = await readJSON(path.join(directory, 'package.json'));
        if (pkg.name) { packages.set(`${pkg.name}@${pkg.version}`, { directory, pkg }); break; }
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      directory = path.dirname(directory);
    }
  }
  const notices = [];
  for (const [, { directory, pkg }] of [...packages].sort()) {
    const name = pkg.name, folder = `${name.replaceAll('/', '__')}@${pkg.version}`;
    await mkdir(path.join(out, 'notices', folder), { recursive: true });
    const licenseFiles = (await readdir(directory)).filter(file => /^(license|notice|copying)(\.|$)/i.test(file));
    for (const file of licenseFiles) await cp(path.join(directory, file), path.join(out, 'notices', folder, file));
    if (!licenseFiles.length && name === 'fft.js') {
      await cp(path.join(directory, 'README.md'), path.join(out, 'notices', folder, 'README.md'));
      licenseFiles.push('README.md');
    }
    if (!licenseFiles.length && name === '@magenta/music') {
      await cp(path.join(magentaVendor, 'LICENSE'), path.join(out, 'notices', folder, 'LICENSE'));
      licenseFiles.push('LICENSE');
    }
    if (!licenseFiles.length) {
      // Several upstream npm packages put their notices in source headers rather
      // than separate LICENSE files. Retain those headers, including MIT notices.
      const inputs = Object.keys(result.metafile.inputs).filter(input =>
        path.resolve(root, input).startsWith(directory + path.sep));
      const headers = new Set();
      for (const input of inputs) {
        const text = await readFile(path.resolve(root, input), 'utf8');
        for (const comment of text.match(/\/\*[\s\S]*?\*\//g) || []) {
          if (/copyright|permission is hereby|licensed under|redistribution and use|@license/i.test(comment)) headers.add(comment);
        }
      }
      if (!headers.size) throw new Error(`No retained license notice for ${name}.`);
      await writeFile(path.join(out, 'notices', folder, 'SOURCE-NOTICES.txt'), [...headers].join('\n\n') + '\n');
      licenseFiles.push('SOURCE-NOTICES.txt');
    }
    notices.push({ name, version: pkg.version, license: pkg.license, files: licenseFiles.map(file => `${folder}/${file}`) });
  }
  await writeFile(path.join(out, 'notices/licenses.json'), JSON.stringify(notices, null, 2) + '\n');
  const escapeHTML = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
  await writeFile(path.join(out, 'notices/index.html'), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Piano demo runtime notices</title><h1>Runtime licenses and source</h1><p><a href="../">Back to recording check</a></p><p>Verovio assets use Apartmender's existing pinned shared asset package. Modules remain replaceable.</p><ul><li><a href="../../vendor/verovio/NOTICES.md">Verovio and font notices</a></li><li><a href="../../vendor/verovio/COPYING.LESSER">Verovio LGPL</a></li><li><a href="../../vendor/verovio/COPYING">GPL</a></li><li><a href="../../vendor/verovio/verovio-6.3.0-source.tar.gz">Exact Verovio corresponding source and build instructions</a></li><li><a href="../../vendor/verovio/Liberation-LICENSE.txt">Liberation font license</a></li><li><a href="../../vendor/verovio/LiberationSerif-1.04.ttf">Editable Liberation font</a></li></ul><h2>Bundled JavaScript and Basic Pitch model</h2><p>Basic Pitch 1.0.1 model and weights are from its Apache-2.0 npm distribution. Exact file digests are in the asset manifest. No model modifications. Magenta Onsets and Frames uses the official onsets_frames_uni_q2 checkpoint with unmodified weights; <a href="../../../../vendor/magenta-onsets-frames-uni-q2/PROVENANCE.md">checkpoint provenance and license</a>.</p><ul>${notices.map(notice => `<li>${escapeHTML(notice.name)} ${escapeHTML(notice.version)} (${escapeHTML(notice.license)}) ${notice.files.map(file => `<a href="${escapeHTML(file)}">${escapeHTML(path.basename(file))}</a>`).join(' · ')}</li>`).join('')}</ul>`);

  const lock = await readJSON(path.join(root, 'package-lock.json'));
  const noticePath = path.join(out, 'notices/index.html');
  await writeFile(noticePath, (await readFile(noticePath, 'utf8'))
    .replaceAll('href="../"', 'href="../../../"').replaceAll('../../vendor/verovio/', '../../../../vendor/verovio/'));
  const assets = [];
  for (const file of await listFiles(out)) {
    const bytes = await readFile(file);
    const relative = path.relative(out, file).split(path.sep).join('/');
    const runtime = !relative.startsWith('notices/') && !relative.endsWith('.LEGAL.txt');
    assets.push({ path: relative, bytes: bytes.length, gzipBytes: gzipSync(bytes).length,
      sha256: digest(bytes), runtime });
  }
  for (const file of verovio.files) {
    // The public frontend already distributes these files. Reference the exact
    // shared assets rather than duplicating the engine/source for the demo.
    assets.push({ ...file, path: `../../../vendor/verovio/${file.path}` });
  }
  for (const file of magenta.files) assets.push({ ...file, path: `../../../vendor/magenta-onsets-frames-uni-q2/${file.path}` });
  const manifest = { buildId,
    versions: { basicPitch: lock.packages['node_modules/@spotify/basic-pitch'].version,
      tensorflow: lock.packages['node_modules/@tensorflow/tfjs'].version, magenta: lock.packages['node_modules/@magenta/music'].version,
      magentaTensorflow: lock.packages['node_modules/@magenta/music/node_modules/@tensorflow/tfjs'].version, magentaCheckpoint: magenta.checkpoint, verovio: verovio.toolkitVersion },
    verovioProvenance: 'thdecn/apartmender shared docs/vendor/verovio, verified against its pinned manifest',
    backend: 'TensorFlow.js CPU in a disposable local module worker',
    notes: 'Gzip values are build estimates, not measured transfers. No peak device-memory measurement.', assets };
  await writeFile(path.join(out, 'asset-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  // Keep immutable local releases outside the disposable site tree. Each build
  // stages current public files afresh, so removed pages cannot linger in output.
  await retainRelease(out, path.join(releaseStore, buildId));
  await rm(siteRoot, { recursive: true, force: true });
  await cp(publishedSite, siteRoot, { recursive: true });
  await cp(releaseStore, path.join(publicRoot, 'releases'), { recursive: true });
  const release = path.join(publicRoot, basePath);
  const html = await readFile(path.join(out, 'index.html'), 'utf8');
  await writeFile(path.join(publicRoot, 'index.html'), html.replaceAll('./app.mjs', `./${basePath}app.mjs`)
    .replaceAll('./desktop-takes.html', `./${basePath}desktop-takes.html`)
    .replaceAll('./midi-lab.html', `./${basePath}midi-lab.html`)
    .replaceAll('./style.css', `./${basePath}style.css`).replaceAll('./notices/', `./${basePath}notices/`)
    .replaceAll('./asset-manifest.json', `./${basePath}asset-manifest.json`));
  await writeFile(path.join(publicRoot, 'release.json'), JSON.stringify({ buildId, basePath, manifest: `${basePath}asset-manifest.json` }, null, 2) + '\n');
  const runtimeAssets = assets.filter(asset => asset.runtime);
  console.log(JSON.stringify({ buildId: manifest.buildId, site: siteRoot, output: release, versions: manifest.versions,
    runtimeBytes: runtimeAssets.reduce((sum, asset) => sum + asset.bytes, 0),
    runtimeGzipEstimateBytes: runtimeAssets.reduce((sum, asset) => sum + asset.gzipBytes, 0),
    modelFiles: assets.filter(asset => asset.path.startsWith('model/')) }, null, 2));
} finally { await rm(out, { recursive: true, force: true }); }
