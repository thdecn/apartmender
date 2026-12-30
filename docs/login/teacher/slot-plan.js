import { coordinationVersion, materialDeck } from '../assigned-catalog.js?material=1';
import { coordinationDeck } from '../practice/coordination/progress.js';
import { imagePassageEdition, cardsForPassage } from '../../passage-catalog.js';
import { validateCatalog } from '../../piece-catalog.js';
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
const registeredEditions = new Map([
  [materialDeck.slug, {deck:true, firstBar:46, lastBar:53, imageVersion:materialDeck.version}],
  [coordinationDeck.slug, {deck:true, firstBar:4, lastBar:28, imageVersion:coordinationVersion}],
  ['mozart-k545-1-red', {deck:true, firstBar:10, lastBar:15, imageVersion:'sha256:9bc64e974f412f1d36ea676db0cfa362699b5967bbcd99a9a240b10fc58c5c0c'}],
  ['czerny-op-821-no-2', {firstBar:1, lastBar:8, imageVersion:'sha256:9435d1fec47956939db4ce4e7ad2c430936222e70e5a6d6c9dabd5343df55671'}],
  ['burgmuller-op-100-no-2-arabesque', {firstBar:1, lastBar:33, imageVersion:'sha256:51873b37f607793dd2350bc1b656de8b2c10cc4a9cdbdaf36973f3c1ffa9308e', handsVersion:'sha256:f83aedd453ae089eff7e09b769d0460438962409ac3e0f84893dc61130658526'}],
  ['bach-bwv-846-prelude-1', {firstBar:1, lastBar:35, imageVersion:'sha256:80892c4bea7bd257e70235d1acc998ea57492e348c29a1e8948b1ef349060c71'}],
  ['bach-bwv-779-invention-no-8', {firstBar:1, lastBar:34, imageVersion:'sha256:2edfa7cadb60c76444f26fe7907c907cf57740463482b619cfe164cdd86634ad', handsVersion:'sha256:e99540154469663b5d1a42a05a72357511bd70f46f66bf9b6665619dde4c4386'}],
  ['bach-bwv-772-invention-no-1', {firstBar:1, lastBar:22, imageVersion:'sha256:68d6f015ed35a7ba863a24f87d25ada2f1195f5d48c6296c8462d5d4d6a432d9'}],
  ['bach-bwv-784-invention-no-13', {firstBar:1, lastBar:25, imageVersion:'sha256:b702e89886d61e13b5e0e050c8a3db959b56e9ea7d01bc2ebd16a2f82658d451'}],
  ['chopin-op28-no4-prelude', {firstBar:0, lastBar:25, imageVersion:'sha256:480e8cfb0813e187527fe4faa61e0cc3062c5d1427c797fe19e3a18ca0067e4b', handsVersion:'sha256:51423eb0cab6b568ab6dac50e92c68ab023e81bbfbbcbc735f550dadc67aad8c'}],
]);

export function slotCatalogue(pieces) {
  const catalogue = new Map();
  for (const piece of validateCatalog(pieces)) {
    const registered = registeredEditions.get(piece.id);
    if (piece.status !== 'supported' || !piece.assetsAvailable || registered?.imageVersion !== piece.version) continue;
    const edition = imagePassageEdition(piece);
    if (edition.wholePiece.firstBar !== registered.firstBar || edition.wholePiece.lastBar !== registered.lastBar) continue;
    const supportedHands = notationPilot.student && registered.handsVersion && registered.handsVersion === piece.notation?.version
      ? hands : edition.supportedHands;
    catalogue.set(piece.id, {...edition, deck:registered.deck, label:piece.label, supportedHands});
  }
  return catalogue;
}

export function editSlot(saved) {
  return {slug:saved?.slug ?? '', hands:saved?.hands ?? 'together',
    firstBar:String(saved?.firstBar ?? ''), lastBar:String(saved?.lastBar ?? ''), saved};
}

export function allowedInSlot(slug, position) {
  if (slug === materialDeck.slug) return position === materialDeck.position;
  return slug !== coordinationDeck.slug || position === coordinationDeck.position;
}

export function requestedSlot(draft, catalogue, position) {
  if (position && !allowedInSlot(draft.slug, position)) throw Error(draft.slug === materialDeck.slug ? 'This deck belongs in slot three.' : 'This deck belongs in slot two.');
  if (!draft.slug) return null;
  const {slug, hands, firstBar, lastBar, saved} = draft;
  if (saved && saved.slug === slug && saved.hands === hands &&
      String(saved.firstBar ?? '') === firstBar && String(saved.lastBar ?? '') === lastBar) return saved;
  const piece = catalogue.get(slug);
  if (!piece?.supportedHands.includes(hands)) throw Error('Choose a supported piece and hand.');
  if (firstBar === '' && lastBar === '') return {slug, hands, firstBar:null, lastBar:null};
  if (piece.deck) throw Error("Choose the complete practice deck.");
  if (!/^\d+$/.test(firstBar) || !/^\d+$/.test(lastBar)) throw Error('Enter both written bar numbers, or leave both blank for the whole piece.');
  const range = {firstBar:Number(firstBar), lastBar:Number(lastBar)};
  try { cardsForPassage(piece, range); }
  catch { throw Error(`Enter bars ${piece.wholePiece.firstBar}–${piece.wholePiece.lastBar} in score order.`); }
  return {slug, hands, ...range};
}
