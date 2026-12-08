import { test, expect } from '@playwright/test';
import { serveSite } from './site.js';

test('model XML engraves all allowed key/mode/clef/type contexts, preserving edited identity and resolved spelling', async ({ page }) => {
  const site = await serveSite();
  try {
    await page.route(`${site.origin}/model-test`, route => route.fulfill({ contentType: 'text/html',
      body: '<!doctype html><link rel="stylesheet" href="/notation/score-renderer.css"><div id="score"></div>' }));
    await page.goto(`${site.origin}/model-test`);
    const result = await page.evaluate(async () => {
      const { createExercise, editAnswer, resolveNotes, displayMusicXML, submitAnswer, originalEvents } = await import('/ear-training/exercise-model.js');
      const { createGeneratedMeasureRenderer } = await import('/notation/score-renderer.js');
      const host = document.querySelector('#score'), renderer = createGeneratedMeasureRenderer(host);
      let rendered = 0;
      try {
        for (const fifths of [-2, -1, 0, 1, 2]) for (const mode of ['major', 'minor']) {
          for (const clef of ['treble', 'bass']) for (const kind of ['transcription', 'correction']) {
            const octave = clef === 'bass' ? 3 : 4;
            const notes = ['G', 'A', 'F', 'F', 'G', 'A', 'B', 'G'].map((step, i) => ({ noteId: `n${i}`, step, octave, alter: 0 }));
            const exercise = createExercise({ kind, key: { fifths, mode }, clef, notes });
            if (displayMusicXML(exercise).includes('<accidental>')) throw Error('Redundant initial reference accidental');
            const context = `${fifths}-${mode}-${clef}-${kind}`;
            const render = async value => {
              const sounding = resolveNotes(value.answer, value.key), xml = displayMusicXML(value);
              const parsed = new DOMParser().parseFromString(xml, 'application/xml');
              if (parsed.querySelector('parsererror')) throw Error('Malformed XML');
              const pitches = [...parsed.querySelectorAll('note')].map(n => [n.id,
                n.querySelector('step').textContent, Number(n.querySelector('alter').textContent), Number(n.querySelector('octave').textContent)]);
              if (JSON.stringify(pitches) !== JSON.stringify(sounding.map(n => [n.noteId, n.step, n.alter, n.octave]))) throw Error('Display/model pitch drift');
              const outcome = await renderer.render({ xml, context, notes: sounding.map(n => ({ noteId: n.noteId,
                pitch: { step: n.step, alter: n.alter, octave: n.octave } })), selectedNoteId: 'n2' });
              if (outcome.outcome !== 'rendered') throw outcome.error ?? Error(outcome.outcome);
              const ids = [...host.querySelectorAll('[data-note-id]')].map(n => n.dataset.noteId);
              if (JSON.stringify(ids) !== JSON.stringify(notes.map(n => n.noteId))) throw Error('Engraved identity drift');
              if (host.querySelector('[data-note-id="n2"]').getAttribute('aria-pressed') !== 'true') throw Error('Selection lost');
              rendered++;
            };
            await render(exercise);
            if (host.querySelector('g.note g.accid use')) throw Error('Redundant initial engraved accidental');
            const before = submitAnswer(exercise), original = originalEvents(exercise);
            const changed = editAnswer(exercise, 'n2', 'accidental', 0);
            await render(changed);
            if (JSON.stringify(submitAnswer(exercise)) !== JSON.stringify(before)
              || JSON.stringify(originalEvents(changed)) !== JSON.stringify(original)) throw Error('Snapshot/original mutated');
          }
        }
      } finally { renderer.destroy(); }
      return rendered;
    });
    expect(result).toBe(80);
  } finally { await page.close(); await site.close(); }
});
