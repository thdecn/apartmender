// Bounded deterministic C-major audio fixtures, not the production generator.
export function example(seed = 0, kind = 'transcription') {
  if (!['transcription', 'correction'].includes(kind)) throw Error('Unknown exercise');
  const patterns = [[60, 64, 67, 66, 67, 64, 62, 60], [60, 62, 64, 66, 67, 69, 67, 60]];
  const canonical = Object.freeze([...patterns[Math.abs(seed) % patterns.length]]);
  const answer = kind === 'transcription' ? Array(8).fill(canonical[0]) : canonical.map(n => n === 66 ? 65 : n);
  return { kind, canonical, answer };
}
export function events(pitches) {
  if (pitches.length !== 8 || pitches.some(n => !Number.isInteger(n) || n < 24 || n > 108)) throw Error('Expected eight C1–C8 MIDI pitches');
  return Object.freeze(pitches.map((midi, i) => Object.freeze({ midi, beat: i / 2, beats: .5 })));
}
export function plan(pitches, bpm, cadence, cadenceTonic = 48, cadenceMode = 'major') {
  if (!Number.isFinite(bpm) || bpm < 60 || bpm > 160) throw Error('Tempo must be 60–160');
  if (!Number.isInteger(cadenceTonic) || cadenceTonic < 36 || cadenceTonic > 72) throw Error('Invalid cadence tonic');
  if (!['major', 'minor'].includes(cadenceMode)) throw Error('Invalid cadence mode');
  const melody = events(pitches).map(n => ({ ...n, beat: n.beat + (cadence ? 3 : 0) }));
  const third = cadenceMode === 'minor' ? 51 : 52;
  const chords = cadence ? [[48, third, 55], [43, 47, 50], [48, third, 55]].flatMap((chord, i) =>
    chord.map(midi => ({ midi: midi + cadenceTonic - 48, beat: i, beats: .8 }))) : [];
  return Object.freeze([...chords, ...melody].map(n => Object.freeze({ note: n.midi, offset: n.beat * 60 / bpm, duration: n.beats * 60 / bpm, velocity: 80 })));
}
export function musicXML(pitches) {
  events(pitches);
  const names = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'];
  const sharp = [1, 3, 6, 8, 10];
  return `<?xml version="1.0"?><score-partwise version="4.0"><work><work-title>Generated audio spike</work-title></work><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${pitches.map((midi, i) => `<note id="n${i}"><pitch><step>${names[midi % 12]}</step>${sharp.includes(midi % 12) ? '<alter>1</alter>' : ''}<octave>${Math.floor(midi / 12) - 1}</octave></pitch><duration>1</duration><type>eighth</type>${sharp.includes(midi % 12) ? '<accidental>sharp</accidental>' : ''}</note>`).join('')}</measure></part></score-partwise>`;
}
