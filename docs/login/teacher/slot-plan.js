import { imagePassageEdition, cardsForPassage } from '../../passage-catalog.js';
import { validateCatalog } from '../../piece-catalog.js';
import { publicScorePilot } from '../../notation/public-score-pilot.js';
import { isUuid } from './teacher-practice.js';
import { notationPilot } from '../notation-pilot.js';

const hands = ['together', 'left', 'right'];
const bar = value => Number.isSafeInteger(value) && value >= 0;
const validRange = (first, last) => first === null && last === null || bar(first) && bar(last) && first <= last;

export function decodeSlotPlan(data) {
  if (data?.contractVersion !== 1) return null;
  if (['invalid_slots', 'stale_revision'].includes(data.outcome)) return {outcome:data.outcome};
  if (data.outcome !== 'plan' || typeof data.revision !== 'string' || !data.revision ||
      !Array.isArray(data.slots) || data.slots.length !== 3 || !data.slots.every(slot => slot === null ||
        (slot && isUuid(slot.assignmentId) && isUuid(slot.instructionId) && typeof slot.slug === 'string' &&
        slot.slug.length && hands.includes(slot.hands) && validRange(slot.firstBar, slot.lastBar)))) return null;
  return {outcome:'plan', revision:data.revision, slots:data.slots};
}

// Matches the accepted Sludge practice_piece_capabilities seed. Enable a new
// hand edition here after its Student renderer and operator registration land.
const registeredHandVersions = new Map([[publicScorePilot.slug, publicScorePilot.version]]);

export function slotCatalogue(pieces) {
  return new Map(validateCatalog(pieces).filter(p => p.status === 'supported' && p.assetsAvailable).map(piece => {
    const edition = imagePassageEdition(piece);
    const supportedHands = notationPilot.student && piece.notation && registeredHandVersions.get(piece.id) === piece.notation.version
      ? hands : edition.supportedHands;
    return [piece.id, {...edition, label:piece.label, supportedHands}];
  }));
}

export function editSlot(saved) {
  return {slug:saved?.slug ?? '', hands:saved?.hands ?? 'together',
    firstBar:String(saved?.firstBar ?? ''), lastBar:String(saved?.lastBar ?? ''), saved};
}

export function requestedSlot(draft, catalogue) {
  if (!draft.slug) return null;
  const {slug, hands, firstBar, lastBar, saved} = draft;
  if (saved && saved.slug === slug && saved.hands === hands &&
      String(saved.firstBar ?? '') === firstBar && String(saved.lastBar ?? '') === lastBar) return saved;
  const piece = catalogue.get(slug);
  if (!piece?.supportedHands.includes(hands)) throw Error('Choose a supported piece and hand.');
  if (firstBar === '' && lastBar === '') return {slug, hands, firstBar:null, lastBar:null};
  if (!/^\d+$/.test(firstBar) || !/^\d+$/.test(lastBar)) throw Error('Enter both written bar numbers, or leave both blank for the whole piece.');
  const range = {firstBar:Number(firstBar), lastBar:Number(lastBar)};
  try { cardsForPassage(piece, range); }
  catch { throw Error(`Enter bars ${piece.wholePiece.firstBar}–${piece.wholePiece.lastBar} in score order.`); }
  return {slug, hands, ...range};
}
