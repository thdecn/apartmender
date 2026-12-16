// Passage metadata for one complete edition of a Piece, in written bar order.
function writtenBar(label, cardId) {
  const number = Number(label);
  if (typeof label !== 'string' || !/^\d+$/.test(label) || !Number.isSafeInteger(number)) {
    throw Error(`Invalid written bar for card ${cardId}`);
  }
  return { number, cardId };
}

function passageEdition(version, bars, supportedHands = ['together']) {
  bars.sort((a, b) => a.number - b.number);
  if (!bars.length || bars.some((bar, i) => bar.number === bars[i - 1]?.number)) {
    throw Error('Expected a nonempty set of unique written bars');
  }
  return {
    version,
    bars,
    wholePiece: { firstBar: bars[0].number, lastBar: bars.at(-1).number },
    supportedHands,
  };
}

export function imagePassageEdition(piece) {
  const bars = piece.cards.map(cardId => {
    const focus = /^\d+-m(\d+)(?:-plus-m\d+-onsets)?\.png$/.exec(cardId);
    return writtenBar(focus?.[1], cardId);
  });
  return passageEdition(piece.version, bars);
}

// The descriptor and index come from the verified notation edition.
export function scorePassageEdition(piece, descriptor, index) {
  if (!piece.notation || descriptor.slug !== piece.id || index.slug !== piece.id
      || descriptor.editionId !== piece.notation.editionId || index.editionId !== descriptor.editionId) {
    throw Error('Passage metadata belongs to a different score edition');
  }
  const labels = new Map(index.measures.map(measure => [measure.measureId, measure.sourceLabel]));
  const bars = descriptor.cards.map(({ cardId, measureId }) => {
    const bar = writtenBar(labels.get(measureId), cardId);
    labels.delete(measureId);
    return bar;
  });
  if (labels.size) throw Error('Missing practice card for a written bar');
  return passageEdition(piece.notation.version, bars, descriptor.supportedHands?.slice());
}

export function cardsForPassage(edition, { firstBar, lastBar } = edition.wholePiece) {
  if (firstBar === null && lastBar === null) return edition.bars.map(bar => bar.cardId);
  const start = edition.bars.findIndex(bar => bar.number === firstBar);
  const end = edition.bars.findIndex(bar => bar.number === lastBar);
  if (start < 0 || end < start) throw Error('Expected an inclusive range of written bars within the edition');
  return edition.bars.slice(start, end + 1).map(bar => bar.cardId);
}
