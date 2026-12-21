import { InferenceWorker } from './runtime.mjs';
import { engineInput, MODEL_SAMPLE_RATE, resamplePerformance } from './transcription.mjs';
import { normalizeNoteEvents } from './events.mjs';
import { sha256Hex } from './sha256.mjs';
import { midiTempo } from './performance-midi.mjs';
import { readCaptureWav } from './capture-wav.mjs';

export const engineNames = { 'basic-pitch': 'Basic Pitch', magenta: 'Magenta Onsets and Frames' };

export function savedReportTakes(report, filename) {
  if (!Array.isArray(report?.takes) || !report.takes.length) throw new Error('Choose a recording-demo diagnostic JSON with at least one take.');
  return report.takes.map((take, index) => {
    const takeId = take.takeId || `${filename}-take-${take.number ?? index + 1}`;
    const engineResults = {};
    for (const engine of Object.keys(engineNames)) {
      const entry = take.engineResults?.[engine];
      // Pre-comparison demo reports carried Basic Pitch directly on the take.
      const source = entry ?? (!take.engineResults && engine === 'basic-pitch' ? take : undefined);
      if (!source || source.status !== 'complete') {
        engineResults[engine] = { status: 'unavailable', reason: source?.error || source?.status || 'No saved result' };
        continue;
      }
      const transcription = source.transcription;
      if (transcription?.timeOrigin !== 'count-in-end' || transcription.timeUnit !== 'seconds' || !Array.isArray(transcription.notes)) {
        engineResults[engine] = { status: 'unavailable', reason: 'Missing timed performance events' };
        continue;
      }
      engineResults[engine] = { status: 'complete', transcription, thresholds: source.result?.thresholds, modelInput: source.modelInput };
    }
    return { takeId, buildId: report.build?.buildId, versions: report.build?.versions, input: take.input, engineResults };
  });
}

export async function transcribeWav(bytes, takeId, tempoBPM, beats, progress) {
  midiTempo(tempoBPM);
  const { samples, sampleRate } = readCaptureWav(bytes);
  const durationSeconds = samples.length / sampleRate;
  const canonical = await resamplePerformance(samples, sampleRate);
  const manifestResponse = await fetch(new URL('./asset-manifest.json', import.meta.url));
  if (!manifestResponse.ok) throw new Error('Could not load recording-demo model versions.');
  const { versions, buildId } = await manifestResponse.json();
  const take = { takeId, versions, buildId, input: { sampleRate: MODEL_SAMPLE_RATE, samples: canonical.length,
    sha256: await sha256Hex(canonical), timeOrigin: 'count-in-end' }, engineResults: {} };
  for (const [id, name] of Object.entries(engineNames)) {
    let worker;
    try {
      progress(`Loading ${name}…`);
      worker = new InferenceWorker(id);
      await worker.initialize();
      const { sampleRate: modelRate, pcm } = await engineInput(id, canonical, true);
      const modelInput = { sampleRate: modelRate, samples: pcm.length };
      const result = await worker.infer(pcm, fraction => progress(`${name}: ${Math.round(fraction * 100)}%`));
      take.engineResults[id] = { status: 'complete', thresholds: result.thresholds, modelInput,
        transcription: { timeUnit: 'seconds', timeOrigin: 'count-in-end', durationSeconds, tempoBPM,
          meter: { beats, beatType: 4 }, notes: normalizeNoteEvents(result.notes, durationSeconds) } };
    } catch (error) {
      take.engineResults[id] = { status: 'error', reason: error.message };
    } finally { worker?.destroy(); }
  }
  return take;
}
