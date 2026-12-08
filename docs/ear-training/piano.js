import { SplendidGrandPiano, SampleLoader } from 'smplr';

export const SAMPLE_URL = 'https://raw.githubusercontent.com/smpldsnds/sfzinstruments-splendid-grand-piano/009793ebf849aee57f9a213aeaf8f2d1e2178f4f/samples';

export function createPiano(context) {
  const source = SampleLoader(context);
  const loader = { async load(preset, options) {
    const expected = new Set(preset.groups.flatMap(group => group.regions.map(region => region.sample)));
    const buffers = await source.load(preset, options);
    // smplr.ready/progress count failed attempts too: require every actual buffer.
    if (!expected.size || buffers.size !== expected.size) throw Error('Piano samples unavailable; restore network and tap again');
    return buffers;
  } };
  return SplendidGrandPiano(context, { loader, baseUrl: SAMPLE_URL, formats: ['m4a', 'ogg'], volume: 75, decayTime: .03,
    notesToLoad: { notes: Array.from({ length: 85 }, (_, i) => i + 24), velocityRange: [80, 80], fallback: 'none' } });
}
