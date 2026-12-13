import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { musicalStructure } from './musical-structure.mjs';
import { moduleURL } from './release.mjs';

const root = new URL('../fixtures/notation-lab/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));
for (const fixture of manifest.fixtures) {
  test(`MIDI reconstruction ${fixture.id} matches independent reference structure and renders without inference`, async ({ page }, testInfo) => {
    const requests = [];
    page.on('request', request => requests.push(request.url()));
    await page.goto('/apartmender/rec-demo/');
    const result = await page.evaluate(async ({ midi, xml, importURL, scoreURL }) => {
      let workers = 0;
      window.Worker = class { constructor() { workers++; throw new Error('Reconstruction must not start an acoustic worker.'); } };
      const { importMidiPair } = await import(importURL);
      const { buildStraightScore } = await import(scoreURL);
      const [{ default: createModule }, { VerovioToolkit }] = await Promise.all([
        import('../vendor/verovio/verovio-module.mjs'), import('../vendor/verovio/verovio.mjs'),
      ]);
      async function imported(reference) {
        return importMidiPair({ midiFile: new File([new Uint8Array(midi)], 'fixture.mid'),
          musicXMLFile: new File([reference], 'fixture.musicxml') });
      }
      const pair = await imported(xml), before = JSON.stringify(pair.handoff);
      const score = buildStraightScore(pair.handoff, { durationPolicy: 'infer-short-release' });
      // A timing-preserving but deliberately false reference must not affect reconstruction.
      const poisoned = xml.replaceAll('<step>C</step>', '<step>F</step>')
        .replaceAll('<voice>1</voice>', '<voice>2</voice>')
        .replace(/<duration>\d+<\/duration>/g, '<duration>7</duration>')
        .replace(/<type>[^<]+<\/type>/g, '<type>half</type><staff>2</staff>');
      const alteredPair = await imported(poisoned);
      const reference = new DOMParser().parseFromString(xml, 'application/xml');
      let divisions, cursor = 0;
      const expected = [];
      // The independent corpus references use one staff/voice. Read their
      // written notes directly, rather than borrowing generated quantization.
      for (const measure of reference.querySelectorAll('part > measure')) {
        if (measure.querySelector('divisions')) divisions = Number(measure.querySelector('divisions').textContent);
        for (const note of measure.querySelectorAll(':scope > note')) {
          const duration = Number(note.querySelector('duration').textContent) / divisions;
          const pitch = note.querySelector('pitch');
          if (pitch) expected.push({ pitchMidi: (Number(pitch.querySelector('octave').textContent) + 1) * 12
            + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[pitch.querySelector('step').textContent]
            + Number(pitch.querySelector('alter')?.textContent ?? 0), onset: cursor, duration,
            type: note.querySelector(':scope > type')?.textContent ?? null, dots: note.querySelectorAll(':scope > dot').length });
          cursor += duration;
        }
      }
      const scoreFromAlteredReference = buildStraightScore(alteredPair.handoff, { durationPolicy: 'infer-short-release' });
      const module = await createModule(), toolkit = new VerovioToolkit(module);
      const rendered = [];
      try {
        toolkit.setOptions({ pageWidth: 2100, pageHeight: 2970, scale: 40 });
        for (const input of [xml, score.musicXML]) {
          if (!toolkit.loadData(input)) throw new Error('Verovio rejected fixture score.');
          const pages = Array.from({ length: toolkit.getPageCount() }, (_,i) => toolkit.renderToSVG(i + 1));
          if (!pages.length || pages.some(svg => !svg.includes('<svg'))) throw new Error('Missing engraving.');
          rendered.push(pages);
        }
      } finally { toolkit.destroy(); }
      return { expected, totalReferenceQuarters: cursor, meterBeats: pair.handoff.meter.beats,
        unchanged: before === JSON.stringify(pair.handoff), noReferenceHints: before === JSON.stringify(alteredPair.handoff),
        generatedFromAlteredReferenceXML: scoreFromAlteredReference.musicXML,
        sourceXML: await pair.sources.musicXML.text(), workers, generatedXML: score.musicXML, rendered, quantization: score.quantization };
    }, { midi: [...readFileSync(new URL(`${fixture.id}.mid`, root))], xml: readFileSync(new URL(`${fixture.id}.musicxml`, root), 'utf8'),
      importURL: moduleURL('midi-import.mjs'), scoreURL: moduleURL('score.mjs') });
    const { generatedXML, generatedFromAlteredReferenceXML, sourceXML, rendered, ...evidence } = result;
    const generated = await musicalStructure(page, generatedXML);
    expect(await musicalStructure(page, generatedFromAlteredReferenceXML)).toEqual(generated);
    const number = rational => rational.numerator / rational.denominator;
    const actual = generated.measures.flatMap((measure, i) => measure.notes.map(note => ({
      pitchMidi: (note.pitch.octave + 1) * 12 + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[note.pitch.step] + note.pitch.alter,
      onset: i * result.meterBeats + number(note.onset), duration: number(note.duration), type: note.type, dots: note.dots,
    })));
    const silenceFalsePositives = fixture.id === 'silence' ? actual.length : null;
    if (fixture.id === 'silence') expect(silenceFalsePositives).toBe(0);
    expect(actual).toEqual(result.expected);
    const measureDurations = generated.measures.map(m => number(m.duration));
    const voiceDurations = generated.measures.map(m => {
      const totals = new Map();
      for (const event of [...m.notes, ...m.rests]) {
        if (!event.chord) totals.set(event.voice, (totals.get(event.voice) ?? 0) + number(event.duration));
      }
      return [...totals.values()];
    });
    const staves = [...new Set(generated.measures.flatMap(m => [...m.notes, ...m.rests].map(n => n.staff)))];
    expect(measureDurations).toEqual(Array(fixture.reference.measureCount).fill(4));
    expect(voiceDurations.flat().every(duration => duration === 4)).toBe(true);
    expect(staves.sort()).toEqual([1, 2]);
    expect(result.unchanged).toBe(true);expect(result.noReferenceHints).toBe(true);expect(result.workers).toBe(0);
    expect(sourceXML).toBe(readFileSync(new URL(`${fixture.id}.musicxml`, root), 'utf8'));
    expect(requests.some(url => /inference-worker|magenta-worker|model\.json|weights\.bin|supabase/i.test(url))).toBe(false);
    await testInfo.attach('generated.musicxml', { body: generatedXML, contentType: 'application/xml' });
    await testInfo.attach('generated.svg', { body: rendered[1][0], contentType: 'image/svg+xml' });
    await testInfo.attach('structure.json', { body: JSON.stringify({ ...evidence, actual, silenceFalsePositives, measureDurations, voiceDurations, staves }, null, 2), contentType: 'application/json' });
  });
}
