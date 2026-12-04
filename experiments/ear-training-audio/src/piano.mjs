import { SplendidGrandPiano, SampleLoader } from 'smplr';
const samples = 'https://raw.githubusercontent.com/smpldsnds/sfzinstruments-splendid-grand-piano/009793ebf849aee57f9a213aeaf8f2d1e2178f4f/samples';
export function createPiano(context, { onLoadProgress, notes = [43, 47, 48, 50, 52, 55, ...Array.from({ length: 13 }, (_, i) => 60 + i)] } = {}) {
  const source = SampleLoader(context);
  const loader = { async load(preset, options) {
    const expected = new Set(preset.groups.flatMap(group => group.regions.map(region => region.sample)));
    const buffers = await source.load(preset, options);
    // smplr.ready/progress include failed attempts; require actual buffers.
    if (!expected.size || buffers.size !== expected.size) throw Error('Piano samples unavailable; restore network and tap again');
    return buffers;
  } };
  return SplendidGrandPiano(context, { loader, baseUrl: samples, formats: ['m4a', 'ogg'], volume: 75, decayTime: .03,
    notesToLoad: { notes, velocityRange: [80, 80], fallback: 'none' }, onLoadProgress });
}
