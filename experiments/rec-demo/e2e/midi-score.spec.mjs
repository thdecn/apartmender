import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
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
      const { indexScore, scoreEditionId } = await import('../notation/score-index.js');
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
      const other = await imported(poisoned);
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
            + Number(pitch.querySelector('alter')?.textContent ?? 0), onset: cursor, duration });
          cursor += duration;
        }
      }
      async function measuresOf(musicXML) {
        const doc = new DOMParser().parseFromString(musicXML, 'application/xml');
        doc.querySelectorAll('direction').forEach(direction => direction.remove());
        const bytes = new TextEncoder().encode(new XMLSerializer().serializeToString(doc));
        const { index } = await indexScore(bytes, { slug: 'midi-lab', editionId: await scoreEditionId(bytes) });
        return index.measures;
      }
      const measures = await measuresOf(score.musicXML);
      const otherScore = buildStraightScore(other.handoff, { durationPolicy: 'infer-short-release' });
      const sameMeasures = JSON.stringify(measures) === JSON.stringify(await measuresOf(otherScore.musicXML));
      const number = rational => rational.numerator / rational.denominator;
      const actual = measures.flatMap((measure, i) => measure.notes.map(note => ({
        pitchMidi: (note.pitch.octave + 1) * 12 + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[note.pitch.step] + note.pitch.alter,
        onset: i * pair.handoff.meter.beats + number(note.onset), duration: number(note.duration),
      })));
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
      return { expected, actual, totalReferenceQuarters: cursor, measureDurations: measures.map(m => number(m.duration)),
        voiceDurations: measures.map(m => [...new Set([...m.notes, ...m.rests].map(n => n.voice))].map(voice =>
          [...m.notes, ...m.rests].filter(n => n.voice === voice && !n.chord).reduce((sum,n) => sum + number(n.duration), 0))),
        staves: [...new Set(measures.flatMap(m => [...m.notes, ...m.rests].map(n => n.staff)))],
        unchanged: before === JSON.stringify(pair.handoff), noReferenceHints: before === JSON.stringify(other.handoff) && sameMeasures,
        sourceXML: await pair.sources.musicXML.text(), workers, xml: score.musicXML, rendered, quantization: score.quantization };
    }, { midi: [...readFileSync(new URL(`${fixture.id}.mid`, root))], xml: readFileSync(new URL(`${fixture.id}.musicxml`, root), 'utf8'),
      importURL: moduleURL('midi-import.mjs'), scoreURL: moduleURL('score.mjs') });
    const silenceFalsePositives = fixture.id === 'silence' ? result.actual.length : null;
    if (fixture.id === 'silence') expect(silenceFalsePositives).toBe(0);
    expect(result.actual).toEqual(result.expected);
    expect(result.measureDurations).toEqual(Array(fixture.reference.measureCount).fill(4));
    expect(result.voiceDurations.flat().every(duration => duration === 4)).toBe(true);
    expect(result.staves.sort()).toEqual([1, 2]);
    expect(result.unchanged).toBe(true);expect(result.noReferenceHints).toBe(true);expect(result.workers).toBe(0);
    expect(result.sourceXML).toBe(readFileSync(new URL(`${fixture.id}.musicxml`, root), 'utf8'));
    expect(requests.some(url => /inference-worker|magenta-worker|model\.json|weights\.bin|supabase/i.test(url))).toBe(false);
    await testInfo.attach('generated.musicxml', { body: result.xml, contentType: 'application/xml' });
    await testInfo.attach('generated.svg', { body: result.rendered[1][0], contentType: 'image/svg+xml' });
    await testInfo.attach('structure.json', { body: JSON.stringify({ ...result, silenceFalsePositives, xml: undefined, rendered: undefined, sourceXML: undefined }, null, 2), contentType: 'application/json' });
  });
}
