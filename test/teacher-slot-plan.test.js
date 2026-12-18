import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { slotCatalogue, editSlot, requestedSlot } from '../docs/login/teacher/slot-plan.js';

test('new catalogue entries, changed ranges and repinned hands wait for registry acceptance', () => {
  const pieces = JSON.parse(readFileSync(new URL('../docs/pieces.json', import.meta.url)));
  const bach = pieces.find(p => p.id === 'bach-bwv-779-invention-no-8');
  const current = slotCatalogue(pieces);
  assert.deepEqual(current.get(bach.id).supportedHands, ['together','left','right']);
  bach.notation.version = 'sha256:' + '0'.repeat(64);
  bach.notation.descriptor.sha256 = '0'.repeat(64);
  const added = structuredClone(pieces[0]);
  added.id = 'new-catalogue-piece';
  added.cardAssets.forEach(asset => { asset.path = asset.path.replace(pieces[0].id, added.id); });
  pieces.push(added);
  const changed = pieces[0];
  const first = changed.cards.findIndex(c => /-m1-/.test(c));
  changed.cards.splice(first,1); changed.cardAssets.splice(first,1);
  const catalogue = slotCatalogue(pieces);
  assert.deepEqual(catalogue.get(bach.id).supportedHands, ['together']);
  assert.equal(catalogue.has(added.id), false);
  assert.equal(catalogue.has(changed.id), false);
  const retained = {slug:changed.id, hands:'together', firstBar:null, lastBar:null,
    assignmentId:'a', instructionId:'i'};
  assert.equal(requestedSlot(editSlot(retained), catalogue), retained);
});
