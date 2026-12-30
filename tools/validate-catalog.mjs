import { coordinationFile, validateCoordination, materialFile, materialDeck, validateMaterial } from '../docs/login/assigned-catalog.js';
import { coordinationDeck } from '../docs/login/practice/coordination/progress.js';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { validateCatalog, generalPracticePieces } from '../docs/piece-catalog.js';
import { imagePassageEdition, scorePassageEdition } from '../docs/passage-catalog.js';
import { validateNotationFiles } from './notation-edition.mjs';

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const pieceVersion = piece => `sha256:${sha256(JSON.stringify({ id: piece.id, label: piece.label,
  cards: piece.cards.map((name, index) => [name, piece.cardAssets[index].sha256]) }))}`;
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export async function validateCatalogFiles(root = resolve(projectRoot, 'docs'), { previousCatalog = [] } = {}) {
  const json = async name => JSON.parse(await readFile(resolve(root, name), 'utf8'));
  const [base, collection, ledger] = await Promise.all([
    json('pieces.json'), json('general-practice-collection.json'), json('piece-slugs.json'),
  ]);
  if (ledger.ledgerVersion !== 1) throw Error('Unsupported permanent-slug ledger');
  validateCatalog(base);
  if (base.some(piece => piece.id === coordinationDeck.slug))
    throw Error('Legacy clients must not receive Coordination in pieces.json');
  if (base.some(piece => piece.id === materialDeck.slug)) throw Error('Keep New Material out of pieces.json');
  const catalog = [...base];
  if (ledger.slugs.includes(materialDeck.slug)) catalog.push(validateMaterial(await json(materialFile)));
  if (ledger.slugs.includes(coordinationDeck.slug)) {
    catalog.push(validateCoordination(await json(coordinationFile)));
  }
  validateCatalog(catalog, { knownSlugs: ledger.slugs });
  const general = generalPracticePieces(base, collection);
  const ids = new Set(catalog.map(piece => piece.id));
  if (!Array.isArray(previousCatalog) || previousCatalog.some(piece => !ids.has(piece.id)))
    throw Error('Do not delete a permanent Piece slug; retain retired metadata');
  for (const old of previousCatalog.filter(p => p.notation)) {
    const current = catalog.find(p => p.id === old.id)?.notation;
    if (!current || current.editionId !== old.notation.editionId || current.manifestSha256 !== old.notation.manifestSha256)
      throw Error('Replacement notation edition requires a new permanent Piece identity');
  }
  let assets = 0, metadataOnly = 0;
  for (const piece of catalog) {
    if (piece.version !== pieceVersion(piece)) throw Error(`Inconsistent complete version: ${piece.id}`);
    if (piece.notation) {
      const { descriptor, index } = await validateNotationFiles(piece, { root });
      scorePassageEdition(piece, descriptor, index);
    }
    if (!piece.assetsAvailable) { metadataOnly++; continue; }
    imagePassageEdition(piece);
    for (const asset of piece.cardAssets) {
      let bytes;
      try { bytes = await readFile(resolve(root, asset.path)); }
      catch (cause) { throw Error(`Missing declared card: ${asset.path}`, { cause }); }
      if (sha256(bytes) !== asset.sha256) throw Error(`Changed declared card: ${asset.path}`);
      assets++;
    }
  }
  return { pieces: catalog.length, general: general.length, assets, metadataOnly };
}

function baselineCatalog(ref) {
  const git = (...args) => execFileSync('git', args, {cwd:projectRoot, encoding:'utf8'});
  const read = file => JSON.parse(git('show', ref + ':docs/' + file));
  const previous = read('pieces.json');
  if (git('ls-tree', '--name-only', ref, '--', 'docs/' + coordinationFile).trim()) {
    previous.push(...read(coordinationFile));
  }
  if (git('ls-tree', '--name-only', ref, '--', 'docs/' + materialFile).trim()) previous.push(...read(materialFile));
  return previous;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 0 && (args.length !== 2 || args[0] !== '--baseline')) throw Error('Usage: validate-catalog.mjs [--baseline <git-ref>]');
    const previousCatalog = args.length ? baselineCatalog(args[1]) : [];
    console.log(JSON.stringify(await validateCatalogFiles(undefined, { previousCatalog })));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
