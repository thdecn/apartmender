import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixtures = path.join(root, 'fixtures/notation-lab');
const manifest = JSON.parse(await readFile(path.join(fixtures, 'manifest.json')));
const output = path.resolve(process.argv[2] ?? path.join(root, '.build/notation-lab'));
await mkdir(output, { recursive: true });
if (await realpath(output) === await realpath(fixtures) || (await readdir(output)).length) {
  throw new Error('Choose an empty export directory; original fixture files are never overwritten.');
}
const binary = process.env.MUSESCORE_BIN ?? (process.platform === 'darwin'
  ? '/Applications/MuseScore 4.app/Contents/MacOS/mscore' : 'mscore');
const profile = await mkdtemp(path.join(tmpdir(), 'notation-fixtures-profile-'));
const env = { ...process.env, CFFIXED_USER_HOME: profile,
  XDG_CONFIG_HOME: path.join(profile, 'config'), XDG_DATA_HOME: path.join(profile, 'data'),
  XDG_CACHE_HOME: path.join(profile, 'cache'), QT_LOGGING_RULES: 'qt.qml.typeregistration=false' };
try {
  const version = execFileSync(binary, ['--long-version'], { env, encoding: 'utf8' }).trim();
  if (!version.includes(`Version ${manifest.exporter.version}; Build ${manifest.exporter.build}`)) {
    throw new Error(`Use the recorded MuseScore version/build; received ${version}`);
  }
  const jobs = manifest.fixtures.map(({ id }) => ({ in: path.join(fixtures, `${id}.mscx`),
    out: [path.join(output, `${id}.mid`), path.join(output, `${id}.musicxml`)] }));
  const job = path.join(profile, 'exports.json');
  await writeFile(job, JSON.stringify(jobs));
  execFileSync(binary, [...manifest.exporter.flags, '--sound-profile', manifest.exporter.soundProfile, '-j', job],
    { env, cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  for (const { id } of manifest.fixtures) {
    for (const extension of ['mid', 'musicxml']) await readFile(path.join(output, `${id}.${extension}`));
  }
  console.log(JSON.stringify({ exporter: version, pairs: jobs.length, output }, null, 2));
} finally {
  await rm(profile, { recursive: true, force: true });
}
