import {test, expect} from '@playwright/test';
import {serveSite} from './site.js';

test('Arabesque engraves 33 written bars in either hand with the original first sounding cue', async ({page}) => {
  const site = await serveSite();
  try {
    await page.goto(site.origin);
    const targets = await page.evaluate(async () => {
      const slug = 'burgmuller-op-100-no-2-arabesque';
      const piece = (await (await fetch('/pieces.json')).json()).find(p => p.id === slug);
      const {loadNotationEdition} = await import('/notation/load-edition.js');
      const {imagePassageEdition, scorePassageEdition, cardsForPassage} = await import('/passage-catalog.js');
      const edition = await loadNotationEdition(piece);
      const container = document.body.appendChild(document.createElement('div'));
      const renderer = edition.createScoreRenderer(container);
      const bars = edition.score.index.measures;
      const image = imagePassageEdition(piece), editable = scorePassageEdition(piece, edition.descriptor, edition.score.index);
      const ids = new Set();
      try {
        for (const [i, bar] of bars.entries()) {
          const number = i + 1;
          const range = {firstBar:number, lastBar:number};
          if (bar.sourceLabel !== String(number) || cardsForPassage(editable, range)[0] !== bar.measureId
            || !cardsForPassage(image, range)[0].includes('-m'+number+(number===33?'.':'-'))) throw Error('Wrong bar '+number);
          for (const [hand, staff] of [['right',1],['left',2]]) {
            const card = edition.projectMeasureCard(edition.score, bar.measureId, hand);
            const rendered = await renderer.render({score:edition.score,card});
            if (rendered.outcome !== 'rendered') throw Error('Bar '+number+' '+hand+': '+rendered.error);
            for (const id of card.currentNoteIds) ids.add(id);
            const next = bars[i+1]?.notes.filter(n => n.staff === staff) ?? [];
            const cue = next.filter(n => n.onset.numerator === next[0].onset.numerator && n.onset.denominator === next[0].onset.denominator);
            const expected = [...bar.notes.filter(n => n.staff === staff), ...cue].map(n=>n.noteId);
            const visible = [...container.querySelectorAll('[data-note-id]')].map(n=>n.dataset.noteId);
            if (JSON.stringify(visible) !== JSON.stringify(expected)) throw Error('Wrong projected notes at '+number);
            if (staff === 1 && [1,6,23].includes(number) && !card.document.querySelector('measure:last-child note > rest')) throw Error('Missing leading cue rest');
            if (staff === 1 && [9,26].includes(number) && !container.querySelector('g.slur path')) throw Error('Missing slur into ending');
            if ([10,27].includes(number) && container.querySelectorAll('g.ending').length < 2) throw Error('Missing first or second ending');
            if (staff === 2 && number === 17 && card.document.querySelector('clef > sign').textContent !== 'G') throw Error('Wrong left-hand clef');
          }
        }
        return ids.size;
      } finally { renderer.destroy(); edition.release(); }
    });
    expect(targets).toBe(285);
  } finally { await site.close(); }
});
