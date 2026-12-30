import { validateCatalog } from '../piece-catalog.js';
import { imagePassageEdition } from '../passage-catalog.js';
import { coordinationDeck, writtenBars } from './practice/coordination/progress.js';

export const coordinationVersion = 'sha256:65e90ba4a6ad777d9848e1175bc8a055f3e3369de71f8f3ffbca71eeb1c14936';
export const coordinationFile = 'coordination-v1.json';

export function validateCoordination(records) {
  const [piece] = validateCatalog(records);
  if (records.length !== 1 || piece.id !== coordinationDeck.slug ||
      piece.assignmentOnly !== true || piece.version !== coordinationVersion) {
    throw Error('Unexpected Coordination edition');
  }
  // Check written bars here so a broken supplement cannot make the
  // Teacher editor reject the rest of the catalog during slot setup.
  const {bars} = imagePassageEdition(piece);
  if (bars.length !== writtenBars.length || bars.some((bar,i) => bar.number !== writtenBars[i])) {
    throw Error('Unexpected Coordination bars');
  }
  return piece;
}

async function readCatalog(file, signal) {
  const response = await fetch(new URL('../' + file, import.meta.url), {signal});
  if (!response.ok) throw Error('Catalog unavailable');
  return response.json();
}

async function supplement(file, validate) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try { return validate(await readCatalog(file, controller.signal)); }
  catch { return null; }
  finally { clearTimeout(timeout); }
}

// Older clients treat every entry in pieces.json as ordinary practice.
// Only clients with the dedicated sheet may resolve this extra assignment.
export async function loadAssignedCatalog({material = false} = {}) {
  const [base, coordination, materialPiece] = await Promise.all([
    readCatalog('pieces.json').catch(() => null),
    supplement(coordinationFile, validateCoordination),
    material && supplement(materialFile, validateMaterial),
  ]);
  if (!Array.isArray(base)) return null;
  const pieces = base.filter(piece => piece?.id && piece.id !== coordinationDeck.slug && piece.id !== materialDeck.slug);
  if (materialPiece) pieces.push(materialPiece);
  if (coordination) pieces.push(coordination);
  return pieces;
}
export const materialFile = 'new-material-v1.json';

export const materialDeck = {
  slug:'mozart-k545-1-new-material', position:3,
  version:'sha256:075d7c1b13c71321412d5a97db266bf46ad77b669cffe8cea715e89c56fec161',
};

export function validateMaterial(records) {
  const [piece] = validateCatalog(records);
  const {bars} = imagePassageEdition(piece);
  if (records.length !== 1 || piece.id !== materialDeck.slug || !piece.assignmentOnly ||
      piece.version !== materialDeck.version || bars.length !== 8 ||
      bars.some((bar,i) => bar.number !== 46 + i)) throw Error('Unexpected New Material edition');
  return piece;
}
