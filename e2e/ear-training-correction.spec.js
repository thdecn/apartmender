import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { serveSite } from './site.js';

test('all retained corrections engrave without hints and repair to canonical pitches', async ({ page }) => {
  const site = await serveSite(), errors = [], privateCalls = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (/supabase|\/auth\/|\/rest\/v1/.test(r.url()) || r.method() !== 'GET') privateCalls.push(r.url()); });
  try {
    await page.route(`${site.origin}/generator-test`, route => route.fulfill({ contentType: 'text/html',
      body: '<!doctype html><link rel="stylesheet" href="/notation/score-renderer.css"><div id="score"></div>' }));
    await page.goto(`${site.origin}/generator-test`);
    const pack = JSON.parse(await readFile('experiments/ear-training-audio/melody/review-pack.json'));
    const result = await page.evaluate(async specimens => {
      const { generateCorrection } = await import('/ear-training/correction-generator.js');
      const { displayMusicXML, resolveNotes, originalEvents, editAnswer, submitAnswer } = await import('/ear-training/exercise-model.js');
      const { createGeneratedMeasureRenderer } = await import('/notation/score-renderer.js');
      const host = document.querySelector('#score'), renderer = createGeneratedMeasureRenderer(host);
      let rendered = 0;
      try {
        for (const specimen of specimens) {
          const exercise = generateCorrection(specimen.seed, specimen);
          const original = originalEvents(exercise), before = submitAnswer(exercise);
          const author = { ...exercise, answer: exercise.canonical.map(n => ({ ...n, accidental: n.alter })) };
          for (const [phase, value] of [['initial', exercise], ['canonical', author]]) {
            const notes = resolveNotes(value.answer, value.key), xml = displayMusicXML(value);
            const parsed = new DOMParser().parseFromString(xml, 'application/xml');
            if (parsed.querySelector('parsererror')) throw Error('Malformed generated XML');
            const pitches = [...parsed.querySelectorAll('note')].map(n => [n.querySelector('step').textContent,
              Number(n.querySelector('alter').textContent), Number(n.querySelector('octave').textContent)]);
            if (JSON.stringify(pitches) !== JSON.stringify(notes.map(n => [n.step, n.alter, n.octave]))) throw Error('Pitch/display drift');
            if (phase === 'canonical' && JSON.stringify(notes.map(n => n.midi)) !== JSON.stringify(specimen.canonical)) throw Error('Corpus drift');
            const outcome = await renderer.render({ xml, context: `${specimen.id}/${phase}`,
              notes: notes.map(n => ({ noteId: n.noteId, pitch: { step: n.step, alter: n.alter, octave: n.octave } })), selectedNoteId: 'e2' });
            if (outcome.outcome !== 'rendered') throw outcome.error ?? Error(outcome.outcome);
            if (host.querySelectorAll('[data-note-id]').length !== 8) throw Error('Missing generated note targets');
            if (host.querySelector('[data-note-id="e2"]').getAttribute('aria-pressed') !== 'true') throw Error('Selection lost');
            if (phase === 'initial' && host.querySelector('g.note g.accid use')) throw Error('Redundant initial inline accidental');
            rendered++;
          }
          let repaired = exercise;
          for (const note of exercise.canonical.filter(n => before.wrongNoteIds.includes(n.noteId))) repaired = editAnswer(repaired, note.noteId, 'accidental', note.alter);
          if (!submitAnswer(repaired).correct) throw Error('Cannot repair generated correction');
          const changed = editAnswer(exercise, 'e2', 'accidental', 0);
          if (JSON.stringify(originalEvents(changed)) !== JSON.stringify(original)
            || JSON.stringify(submitAnswer(exercise)) !== JSON.stringify(before)) throw Error('Canonical or snapshot mutated');
        }
      } finally { renderer.destroy(); }
      return rendered;
    }, pack.examples.filter(x => x.kind === 'correction'));
    expect(result).toBe(60);
    expect(errors).toEqual([]); expect(privateCalls).toEqual([]);
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  } finally { await page.close(); await site.close(); }
});
