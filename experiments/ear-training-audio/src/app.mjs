import { SplendidGrandPiano, SampleLoader } from 'smplr';
import { example, musicXML } from './model.mjs';
import { createTransport } from './transport.mjs';
const $ = id => document.getElementById(id);
const samples = 'https://raw.githubusercontent.com/smpldsnds/sfzinstruments-splendid-grand-piano/009793ebf849aee57f9a213aeaf8f2d1e2178f4f/samples';
let seed = 0, exercise = example(), submitted = null, renderer = null, rendering = 0;
const observations = [];
const transport = createTransport({
  createContext: () => new AudioContext(),
  createPiano: context => {
    const source = SampleLoader(context);
    const loader = { async load(preset, options) {
      const expected = new Set(preset.groups.flatMap(group => group.regions.map(region => region.sample)));
      const buffers = await source.load(preset, options);
      // smplr.ready/progress include failed attempts; require actual buffers.
      if (!expected.size || buffers.size !== expected.size) throw Error('Piano samples unavailable; restore network and tap again');
      return buffers;
    } };
    return SplendidGrandPiano(context, { loader, baseUrl: samples, formats: ['m4a', 'ogg'], volume: 75, decayTime: .03,
    notesToLoad: { notes: [43, 47, 48, 50, 52, 55, ...Array.from({ length: 13 }, (_, i) => 60 + i)], velocityRange: [80, 80], fallback: 'none' },
    onLoadProgress: state => { $('loading').textContent = `Samples checked ${state.loaded}/${state.total}`; } });
  },
  onState: state => { observations.push(state); $('status').textContent = state.phase === 'error' ? state.message : state.phase; },
});
async function render() {
  const request = ++rendering;
  try {
    renderer ??= Promise.all([import('/vendor/verovio/verovio-module.mjs'), import('/vendor/verovio/verovio.mjs')])
      .then(async ([{ default: createModule }, { VerovioToolkit }]) => ({ module: await createModule(), VerovioToolkit }));
    const xml = musicXML(exercise.answer);
    const { module, VerovioToolkit } = await renderer;
    if (request !== rendering) return;
    const toolkit = new VerovioToolkit(module);
    try {
      if (toolkit.getVersion() !== '6.3.0-425dd7b') throw Error('Unexpected renderer version');
      toolkit.setOptions({ pageWidth: 1500, pageHeight: 450, scale: 45, breaks: 'none', adjustPageHeight: true, header: 'none', footer: 'none', svgViewBox: true });
      if (!toolkit.loadData(xml)) throw Error('MusicXML import failed');
      $('score').innerHTML = toolkit.renderToSVG(1);
    } finally { toolkit.destroy(); }
  } catch (error) { if (request === rendering) { renderer = null; $('score').textContent = `Score unavailable: ${error.message}`; } }
}
function showAnswer() {
  $('pitch').value = exercise.answer[Number($('slot').value)];
  $('grade').textContent = ''; void render();
}
function fresh() {
  transport.stop(); exercise = example(seed++, $('kind').value); submitted = null;
  $('slot').replaceChildren(...exercise.answer.map((_, i) => {
    const option = new Option(`Note ${i + 1}`, String(i)); option.disabled = exercise.kind === 'transcription' && i === 0; return option;
  }));
  $('slot').value = exercise.kind === 'transcription' ? '1' : '0'; showAnswer();
}
$('original').onclick = () => { void transport.play(exercise.canonical, Number($('tempo').value), true); };
$('check').onclick = () => {
  submitted = Object.freeze([...exercise.answer]);
  $('grade').textContent = submitted.map((n, i) => n === exercise.canonical[i] ? `Note ${i + 1}: correct` : `Note ${i + 1}: wrong`).join('; ');
  void transport.play(submitted, Number($('tempo').value), false);
};
$('stop').onclick = transport.stop;
$('new').onclick = fresh; $('kind').onchange = fresh;
$('slot').onchange = () => { $('pitch').value = exercise.answer[Number($('slot').value)]; };
$('pitch').onchange = () => {
  const pitch = Number($('pitch').value), slot = Number($('slot').value);
  if (!Number.isInteger(pitch) || pitch < 60 || pitch > 72 || (exercise.kind === 'transcription' && slot === 0)) { showAnswer(); return; }
  exercise.answer[slot] = pitch; showAnswer(); // deliberately silent, including after Check
};
$('tempo').oninput = () => { transport.stop(); $('bpm').textContent = $('tempo').value; };
window.addEventListener('pagehide', transport.stop);
document.addEventListener('visibilitychange', () => { if (document.hidden) transport.stop(); });
window.addEventListener('beforeunload', () => transport.dispose());
// Sanitized manual evidence; no persistence, actor identifiers or attempt export.
$('report').onclick = () => { $('report-output').textContent = JSON.stringify({ versions: { smplr: '1.3.0', verovio: '6.3.0-425dd7b' }, observations, physicalPhoneResult: 'NOT PROVIDED: operator must report device and audible observations separately' }, null, 2); };
fresh();
