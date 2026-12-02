import { readFile, readdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { WARM_UP_ACTIVITIES } from '../docs/warm-up/library.js';

// Read-only application-byte identity check. Never performs Auth, RPC or deploys.
const args = process.argv.slice(2), options = {};
for (let i = 0; i < args.length; i += 2) {
  if (!['--revision', '--site', '--report', '--date'].includes(args[i]) || !args[i + 1]) {
    throw Error('Usage: node tools/check-warm-up-release.mjs --revision <commit> [--site https://thdecn.github.io/apartmender/] [--report <path>] [--date YYYY-MM-DD]');
  }
  options[args[i].slice(2)] = args[i + 1];
}
if (!options.revision || !/^[a-f0-9]{7,40}$/.test(options.revision)) throw Error('Supply an exact pinned commit');
const revision = execFileSync('git', ['rev-parse', '--verify', `${options.revision}^{commit}`], { encoding: 'utf8' }).trim();
const site = options.site ? new URL(options.site) : null;
if (site && site.href !== 'https://thdecn.github.io/apartmender/') throw Error('Only the public Apartmender Pages origin is supported');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const rootModules = (await readdir('docs/warm-up')).filter(name => name.endsWith('.js')).map(name => `docs/warm-up/${name}`);
const assetRoot = 'docs/warm-up/mozart-k545-1-allegro';
const assets = (await readdir(assetRoot)).filter(name => /\.(png|json)$/.test(name) || name === 'LICENSE-AND-ATTRIBUTION.md').map(name => `${assetRoot}/${name}`);
const paths = [...new Set([
  'docs/index.html', 'docs/app.js', 'docs/styles.css', 'docs/practice-host.js', 'docs/practice-screen.js', 'docs/practice-flow.js',
  'docs/card-swipes.js', 'docs/piece-catalog.js', 'docs/pieces.json', 'docs/general-practice-collection.json',
  'docs/login/practice/index.html', 'docs/login/practice/practice.js', 'docs/login/practice/warm-up-entry.js',
  'docs/login/teacher/teacher-score.js',
  'docs/login/browser-data.js', 'docs/login/warm-up-setting.js', 'docs/login/supabase.js', 'docs/login/config.js',
  ...rootModules, ...assets,
])].sort();
const files = [];
// Bounded batches avoid flooding the public host; only static GETs are issued.
for (let offset = 0; offset < paths.length; offset += 4) {
  const batch = await Promise.all(paths.slice(offset, offset + 4).map(async path => {
    const expected = execFileSync('git', ['show', `${revision}:${path}`], { maxBuffer: 8 * 1024 * 1024 });
    const local = await readFile(path);
    const result = { path, bytes: expected.length, sha256: hash(expected), localMatches: hash(local) === hash(expected) };
    if (site) {
      const url = new URL(path.slice('docs/'.length), site);
      url.searchParams.set('warm_up_release', revision);
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
        result.httpStatus = response.status;
        result.publishedMatches = response.ok && hash(Buffer.from(await response.arrayBuffer())) === result.sha256;
      } catch { result.publishedMatches = false; result.failure = 'Static asset unavailable'; }
    }
    return result;
  }));
  files.push(...batch);
}
const activities = WARM_UP_ACTIVITIES.map(({ id, branch, firstMeasure, lastMeasure, landingMeasure }) =>
  ({ id, branch, firstMeasure, lastMeasure, landingMeasure }));
const passed = activities.length === 9 && files.every(file => file.localMatches && (!site || file.publishedMatches));
const report = {
  schemaVersion: 1, verificationDate: options.date ?? new Date().toISOString().slice(0, 10),
  applicationRevision: revision, site: site?.href ?? null, result: passed ? 'passed' : 'failed',
  scope: 'Selected static application/entry/timer/card bytes only; not Auth, hosted database or physical-device acceptance',
  activities, files,
};
if (options.report) await writeFile(options.report, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ result: report.result, applicationRevision: revision, files: files.length, activities: activities.length,
  localMatches: files.filter(file => file.localMatches).length,
  publishedMatches: site ? files.filter(file => file.publishedMatches).length : null }));
if (!passed) process.exitCode = 1;
