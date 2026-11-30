import { test, expect } from '@playwright/test';
import { midiBytes, noteOn, noteOff, end, referenceXML } from '../fixtures/midi-import-samples.mjs';
import { moduleURL } from './release.mjs';

test('reference timing must be known at score zero rather than inferred from later declarations', async ({ page }) => {
  await page.goto('/apartmender/rec-demo/');
  const results = await page.evaluate(async ({ url, xml }) => {
    const { readReferenceTiming } = await import(url);
    const direction = xml.match(/<direction>[\s\S]*?<\/direction>/)[0];
    const meter = '<time><beats>4</beats><beat-type>4</beat-type></time>';
    const invalid = [
      xml.replace('</direction-type>', '</direction-type><offset sound="yes">4</offset>'),
      xml.replace('</direction-type>', '</direction-type><offset sound="yes">-4</offset>'),
      xml.replace('<sound tempo="60"/>', '<sound tempo="60"><offset>4</offset></sound>'),
      xml.replace(direction, '').replace('</measure>', `</measure><measure number="2">${direction}</measure>`),
      xml.replace(direction, '').replace('</note>', `</note>${direction}`),
      xml.replace(meter, '').replace('</note>', `</note><attributes>${meter}</attributes>`),
    ];
    const repeated = xml.replace('</measure>', `</measure><measure number="2"><attributes>${meter}</attributes>${direction}</measure>`);
    const zeroOffset = xml.replace('</direction-type>', '</direction-type><offset sound="yes">0</offset>');
    return { valid: readReferenceTiming(xml), repeated: readReferenceTiming(repeated),
      zeroOffset: readReferenceTiming(zeroOffset), errors: invalid.map(input => {
      try { readReferenceTiming(input); return null; } catch (error) { return error.message; }
    }) };
  }, { url: moduleURL('midi-import.mjs'), xml: referenceXML });
  expect(results.valid).toEqual({ tempoBPM: 60, meter: { beats: 4, beatType: 4 } });
  expect(results.repeated).toEqual(results.valid);
  expect(results.zeroOffset).toEqual(results.valid);
  expect(results.errors.every(message => message?.startsWith('MIDI laboratory:'))).toBe(true);
});

test('browser paired import preserves original files and exposes only event/timing reconstruction inputs', async ({ page }) => {
  const requests = [];
  page.on('request', request => requests.push(request.url()));
  await page.goto('/apartmender/rec-demo/');
  const result = await page.evaluate(async ({ url, bytes, xml }) => {
    const { importMidiPair } = await import(url);
    const midiFile = new File([new Uint8Array(bytes)], 'example.mid', { type: 'audio/midi' });
    const musicXMLFile = new File([xml], 'reference.musicxml', { type: 'application/xml' });
    const result = await importMidiPair({ midiFile, musicXMLFile });
    return { handoff: result.handoff, xml: result.referenceMusicXML,
      midi: [...new Uint8Array(await result.sources.midi.arrayBuffer())],
      originalXML: await result.sources.musicXML.text(), names: [result.sources.midi.name, result.sources.musicXML.name] };
  }, { url: moduleURL('midi-import.mjs'), bytes: [...midiBytes([noteOn(480, 60, 92), noteOff(240), end(1200)])], xml: referenceXML });
  expect(result.handoff.notes).toEqual([{ pitchMidi: 60, onsetSeconds: 1, offsetSeconds: 1.5,
    estimatedVelocity: 92, velocitySource: 'midi' }]);
  expect(result.handoff.tempoBPM).toBe(60);
  expect(result.handoff.meter).toEqual({ beats: 4, beatType: 4 });
  expect(result.handoff.durationSeconds).toBe(4);
  expect(Object.keys(result.handoff).sort()).toEqual(['alignment', 'durationSeconds', 'meter', 'notes', 'schemaVersion', 'tempoBPM', 'timeOrigin', 'timeUnit']);
  expect(result.xml).toBe(referenceXML);
  expect(result.originalXML).toBe(referenceXML);
  expect(result.names).toEqual(['example.mid', 'reference.musicxml']);
  expect(result.midi).toEqual([...midiBytes([noteOn(480, 60, 92), noteOff(240), end(1200)])]);
  expect(requests.some(url => /inference-worker|magenta-worker|model\.json|weights\.bin/.test(url))).toBe(false);
});

test('reference timing rejects malformed, changing or contradictory context without leaking notation', async ({ page }) => {
  await page.goto('/apartmender/rec-demo/');
  const results = await page.evaluate(async ({ url, xml }) => {
    const { readReferenceTiming } = await import(url);
    const valid = readReferenceTiming(xml);
    const changedNotation = readReferenceTiming(xml.replace('<fifths>3</fifths>', '<fifths>-5</fifths>')
      .replace('<voice>7</voice>', '<voice>99</voice>').replace('<step>C</step>', '<step>F</step>'));
    const invalid = ['<broken>', xml.replace('score-partwise', 'score-timewise'),
      xml.replace('<time><beats>4</beats><beat-type>4</beat-type></time>', ''),
      xml.replace('<sound tempo="60"/>', '<sound tempo="120"/>'),
      xml.replace('</measure>', '</measure><measure number="2"><attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes></measure>'),
      xml.replace('<beat-type>4</beat-type>', '<beat-type>8</beat-type>'),
      xml.replace('<sound tempo="60"/>', '').replace('<per-minute>60</per-minute>', '<per-minute>fast</per-minute>')];
    return { valid, changedNotation, errors: invalid.map(input => {
      try { readReferenceTiming(input); return null; } catch (error) { return error.message; }
    }) };
  }, { url: moduleURL('midi-import.mjs'), xml: referenceXML });
  expect(results.valid).toEqual({ tempoBPM: 60, meter: { beats: 4, beatType: 4 } });
  expect(results.changedNotation).toEqual(results.valid);
  expect(results.errors.every(message => message?.startsWith('MIDI laboratory:'))).toBe(true);
});
