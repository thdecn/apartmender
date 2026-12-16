import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { imagePassageEdition, scorePassageEdition, cardsForPassage } from '../docs/passage-catalog.js';

const readPublic = async path => JSON.parse(await readFile(new URL('../docs/' + path, import.meta.url), 'utf8'));
const catalog = await readPublic('pieces.json');

test('Chopin uses written bar 0 and inclusive endpoints regardless of card storage order', () => {
  const piece = catalog.find(piece => piece.id === 'chopin-op28-no4-prelude');
  const edition = imagePassageEdition(piece);
  assert.deepEqual(edition.wholePiece, { firstBar: 0, lastBar: 25 });
  assert.equal(edition.version, piece.version);
  assert.deepEqual(edition.supportedHands, ['together']);
  assert.deepEqual(imagePassageEdition({ ...piece, cards: [...piece.cards].reverse() }), edition);
  const opening = [
    '26-m0-plus-m1-onsets.png', '25-m1-plus-m2-onsets.png', '24-m2-plus-m3-onsets.png',
    '23-m3-plus-m4-onsets.png', '22-m4-plus-m5-onsets.png',
  ];
  assert.deepEqual(cardsForPassage(edition, { firstBar: 0, lastBar: 4 }), opening);
  assert.deepEqual(cardsForPassage(edition, { firstBar: 1, lastBar: 4 }), opening.slice(1));
  assert.deepEqual(cardsForPassage(edition, { firstBar: 4, lastBar: 4 }), opening.slice(-1));
  assert.deepEqual(cardsForPassage(edition), [...piece.cards].reverse());
  assert.deepEqual(cardsForPassage(edition, { firstBar: null, lastBar: null }), cardsForPassage(edition));
  for (const [firstBar, lastBar] of [[4, 0], [-1, 4], [4, 26], [null, 4], [0, null], [1.5, 4], ['0', 4]]) {
    assert.throws(() => cardsForPassage(edition, { firstBar, lastBar }), /inclusive range/);
  }
});

test('rejects ambiguous or missing written labels on available PNG cards', () => {
  for (const cards of [['01-m1.png', '02-m1-plus-m2-onsets.png'], ['01-m1a.png'], []]) {
    assert.throws(() => imagePassageEdition({ cards }), /written bar/);
  }
});

test('Bach has separate image and notation cards for the same written bars', async () => {
  const piece = catalog.find(piece => piece.id === 'bach-bwv-779-invention-no-8');
  const descriptor = await readPublic(piece.notation.descriptor.url);
  const index = await readPublic(descriptor.manifest.url);
  const score = scorePassageEdition(piece, descriptor, index);
  const image = imagePassageEdition(piece);
  assert.deepEqual(score.wholePiece, { firstBar: 1, lastBar: 34 });
  assert.deepEqual(score.bars.map(bar => bar.number), image.bars.map(bar => bar.number));
  assert.equal(score.version, piece.notation.version);
  assert.deepEqual(score.supportedHands, ['together', 'left', 'right']);
  assert.deepEqual(cardsForPassage(score, { firstBar: 4, lastBar: 6 }), ['m000004', 'm000005', 'm000006']);
});

test('score cards join to written labels by focus measure, independent of order, ordinal and preview', () => {
  const piece = { id: 'example', notation: { editionId: 'example-score', version: 'example-version' } };
  const identity = { slug: piece.id, editionId: piece.notation.editionId };
  const index = { ...identity, measures: [
    { measureId: 'second', sourceLabel: '1' }, { measureId: 'pickup', sourceLabel: '0' },
  ] };
  const descriptor = { ...identity, cards: [
    { cardId: 'opening', measureId: 'pickup', previewMeasureId: 'second' },
    { cardId: 'following', measureId: 'second', previewMeasureId: null },
  ] };
  const edition = scorePassageEdition(piece, descriptor, index);
  assert.deepEqual(edition.bars, [{ number: 0, cardId: 'opening' }, { number: 1, cardId: 'following' }]);
  assert.throws(() => scorePassageEdition(piece, descriptor, { ...index, editionId: 'other' }), /different score/);
  assert.throws(() => scorePassageEdition(piece, { ...descriptor, cards: descriptor.cards.slice(1) }, index), /Missing practice card/);
});
