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

async function readCoordination() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try { return validateCoordination(await readCatalog(coordinationFile, controller.signal)); }
  catch { return null; }
  finally { clearTimeout(timeout); }
}

// Older clients treat every entry in pieces.json as ordinary practice.
// Only clients with the dedicated sheet may resolve this extra assignment.
export async function loadAssignedCatalog() {
  const [base, extra] = await Promise.all([
    readCatalog('pieces.json').catch(() => null),
    readCoordination(),
  ]);
  if (!Array.isArray(base)) return null;
  const pieces = base.filter(piece => piece?.id && piece.id !== coordinationDeck.slug);
  if (extra) pieces.push(extra);
  return pieces;
}
