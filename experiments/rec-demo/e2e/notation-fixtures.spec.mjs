import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { moduleURL } from './release.mjs';

const root = new URL('../fixtures/notation-lab/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));
const exportsRoot = process.env.NOTATION_FIXTURE_EXPORT_DIR
  ? pathToFileURL(path.resolve(process.env.NOTATION_FIXTURE_EXPORT_DIR) + path.sep) : root;
for (const fixture of manifest.fixtures) {
  test(`MuseScore pair ${fixture.id} reopens as original files with aligned reference/event evidence`, async ({ page }) => {
    await page.goto('/apartmender/rec-demo/');
    const result = await page.evaluate(async ({ url, id, midi, xml }) => {
      const { importMidiPair } = await import(url);
      const midiFile = new File([new Uint8Array(midi)], `${id}.mid`);
      const xmlFile = new File([xml], `${id}.musicxml`);
      const imported = await importMidiPair({ midiFile, musicXMLFile: xmlFile, scoreOriginTick: 0 });
      const doc = new DOMParser().parseFromString(imported.referenceMusicXML, 'application/xml');
      const measures = [...doc.querySelectorAll('part > measure')];
      let quarter = 0, divisions;
      const notes = [], rests = [];
      for (const measure of measures) {
        if (measure.querySelector('attributes > divisions')) divisions = Number(measure.querySelector('attributes > divisions').textContent);
        for (const note of measure.querySelectorAll(':scope > note')) {
          const duration = Number(note.querySelector('duration').textContent) / divisions;
          if (note.querySelector('rest')) rests.push({ onsetQuarters: quarter, durationQuarters: duration });
          else {
            const pitch = note.querySelector('pitch');
            const pitchMidi = (Number(pitch.querySelector('octave').textContent) + 1) * 12
              + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[pitch.querySelector('step').textContent]
              + Number(pitch.querySelector('alter')?.textContent ?? 0);
            notes.push({ pitchMidi, onsetQuarters: quarter, durationQuarters: duration, type: note.querySelector('type').textContent });
          }
          quarter += duration;
        }
      }
      return { handoff: imported.handoff, originalMidi: [...new Uint8Array(await imported.sources.midi.arrayBuffer())],
        originalXML: await imported.sources.musicXML.text(), referenceXML: imported.referenceMusicXML,
        reference: { measureCount: measures.length, durationQuarters: quarter, notes, rests,
          clef: { sign: doc.querySelector('attributes > clef > sign').textContent,
            line: Number(doc.querySelector('attributes > clef > line').textContent) } },
        composer: doc.querySelector('creator[type="composer"]')?.textContent };
    }, { url: moduleURL('midi-import.mjs'), id: fixture.id,
      midi: [...readFileSync(new URL(`${fixture.id}.mid`, exportsRoot))], xml: readFileSync(new URL(`${fixture.id}.musicxml`, exportsRoot), 'utf8') });
    expect(result.originalMidi).toEqual([...readFileSync(new URL(`${fixture.id}.mid`, exportsRoot))]);
    expect(result.originalXML).toBe(readFileSync(new URL(`${fixture.id}.musicxml`, exportsRoot), 'utf8'));
    expect(result.referenceXML).toBe(result.originalXML);
    expect(result.composer).toBe('Synthetic fixture');
    expect(result.reference).toEqual(fixture.reference);
    expect(result.handoff.tempoBPM).toBe(60);
    expect(result.handoff.meter).toEqual({ beats: 4, beatType: 4 });
    expect(result.handoff.alignment.scoreOriginTick).toBe(0);
    expect(result.handoff.durationSeconds).toBeCloseTo(fixture.midi.durationTicks / 480, 10);
    expect(result.handoff.notes).toHaveLength(fixture.midi.notes.length);
    result.handoff.notes.forEach((note, index) => {
      const expected = fixture.midi.notes[index];
      expect(note.pitchMidi).toBe(expected.pitchMidi);
      expect(note.onsetSeconds).toBeCloseTo(expected.onsetTick / 480, 10);
      expect(note.offsetSeconds).toBeCloseTo(expected.offsetTick / 480, 10);
      expect(note.estimatedVelocity).toBe(expected.velocity);
      expect(note.velocitySource).toBe('midi');
    });
    expect(Object.keys(result.handoff).sort()).toEqual(['alignment', 'durationSeconds', 'meter', 'notes', 'schemaVersion', 'tempoBPM', 'timeOrigin', 'timeUnit']);
  });
}
