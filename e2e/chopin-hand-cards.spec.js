import {test, expect} from '@playwright/test';
import {serveSite} from './site.js';

test('both Chopin hands engrave all 26 written bars with the same note IDs as their fingering targets', async ({page}) => {
  const site = await serveSite();
  try {
    await page.goto(site.origin);
    const counts = await page.evaluate(async () => {
      const slug = 'chopin-op28-no4-prelude';
      const piece = (await (await fetch('/pieces.json')).json()).find(p => p.id === slug);
      const {loadNotationEdition} = await import('/notation/load-edition.js');
      const edition = await loadNotationEdition(piece);
      const container = document.body.appendChild(document.createElement('div'));
      const renderer = edition.createScoreRenderer(container);
      const counts = [];
      try {
        for (const [position,measure] of edition.score.index.measures.entries()) {
          if (measure.sourceLabel !== String(position)) throw Error('Wrong written bar ' + position);
          for (const [hand,staff] of [['left',2],['right',1]]) {
            const card = edition.projectMeasureCard(edition.score,measure.measureId,hand);
            const result = await renderer.render({score:edition.score,card});
            if (result.outcome !== 'rendered') throw Error(hand+' bar '+position+': '+result.error);
            const next = edition.score.index.measures[position+1];
            const expected = [...measure.notes.filter(n=>n.staff===staff),
              ...(next?.notes ?? []).filter(n=>n.staff===staff && n.onset.numerator===0)];
            const ids = [...container.querySelectorAll('[data-note-id]')].map(n=>n.dataset.noteId);
            if (JSON.stringify(ids) !== JSON.stringify(expected.map(n=>n.noteId))) throw Error('Wrong note targets at '+position);
            if (container.querySelectorAll('.score-viewport g.staff').length !== (next ? 2 : 1)) throw Error('Wrong staff count at '+position);
            if (position === 21 && hand === 'right' && !container.querySelector('g.hairpin polyline')) throw Error('Missing diminuendo into bar 22');
            if (position === 24 && !container.querySelector('g.slur path')) throw Error('Missing slur into the ending for ' + hand);
            if (position === 12) {
              const cue = card.document.querySelector('part > measure:last-child');
              const mark = hand === 'right' ? 'direction dynamics p' : 'direction pedal[type="start"]';
              if (!cue.querySelector(mark)) throw Error('Missing bar 13 preview direction for ' + hand);
            }
            if (position === 16 && hand === 'right') {
              const glyphs = container.querySelectorAll('g.measure g.accid use');
              if (glyphs.length < 2) throw Error('Missing sharp or double-sharp in bar 16');
            }
            if (position === 8 && hand === 'right') {
              const cue = card.document.querySelector('part > measure:last-child note > pitch')?.parentNode;
              if (card.previewNoteIds.length !== 1 || cue?.querySelector('tied')?.getAttribute('type') !== 'stop'
                || cue.querySelector('step')?.textContent !== 'G' || cue.querySelector('alter')?.textContent !== '1'
                || cue.querySelector('fingering')?.textContent !== 'R1') throw Error('Missing bar 9 tied G-sharp cue');
            }
            counts.push(card.currentNoteIds.length);
          }
        }
      } finally { renderer.destroy(); edition.release(); }
      return counts;
    });
    expect(counts).toHaveLength(52);
    expect(counts.slice(0,2)).toEqual([0,2]);
    expect(counts.slice(-2)).toEqual([2,4]);
    expect(counts.reduce((sum,n)=>sum+n,0)).toBe(602);
  } finally { await site.close(); }
});
