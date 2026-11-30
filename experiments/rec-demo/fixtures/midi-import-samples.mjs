import { writeMidi } from 'midi-file';

// Small parser test inputs, not the later MuseScore regression corpus.
export const timing = { tempoBPM: 60, meter: { beats: 4, beatType: 4 } };
export const referenceXML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>4</divisions><key><fifths>3</fifths></key>
<time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>60</per-minute></metronome></direction-type><sound tempo="60"/></direction>
<note><pitch><step>C</step><octave>4</octave></pitch><duration>16</duration><voice>7</voice><type>whole</type><staff>1</staff></note>
</measure></part></score-partwise>`;

export const noteOn = (deltaTime, noteNumber = 60, velocity = 80, channel = 0) =>
  ({ deltaTime, type: 'noteOn', channel, noteNumber, velocity });
export const noteOff = (deltaTime, noteNumber = 60, channel = 0) =>
  ({ deltaTime, type: 'noteOff', channel, noteNumber, velocity: 0 });
export const end = deltaTime => ({ deltaTime, meta: true, type: 'endOfTrack' });
export function midiBytes(events = [end(1920)], header = {}, additionalTracks = []) {
  return new Uint8Array(writeMidi({ header: { format: additionalTracks.length ? 1 : 0,
    ticksPerBeat: 480, ...header }, tracks: [events, ...additionalTracks] }));
}
