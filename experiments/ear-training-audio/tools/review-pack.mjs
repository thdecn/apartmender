import { writeFile, readFile } from 'node:fs/promises';
import { generate, reviewCases } from '../melody/generate.mjs';
const examples = reviewCases().map(c => {
  const x = generate(c.seed, c);
  return { ...c, fifths: x.fifths, mode: x.mode, cadenceTonic: x.cadenceTonic, degrees: x.degrees,
    canonical: x.canonical, canonicalNotes: x.canonicalNotes, initialNotes: x.answer, changes: x.changes,
    mismatches: x.mismatches, attempts: x.attempts };
});
const bytes = '{"packVersion":1,"generator":"sludge-ri6.4-v1","ownerMusicalQuality":"PENDING","examples":[\n'
  + examples.map(x => JSON.stringify(x)).join(',\n') + '\n]}\n';
const path = new URL('../melody/review-pack.json', import.meta.url);
if (process.argv[2] === '--write' && process.argv.length === 3) await writeFile(path, bytes);
else if (process.argv.length !== 2 || await readFile(path, 'utf8') !== bytes) throw Error('Review pack drift; regenerate explicitly with --write');
console.log(`Verified ${examples.length} deterministic examples; see melody/README.md for current owner acceptance policy`);
