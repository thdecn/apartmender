import { engineNames, InferenceWorker } from './runtime.mjs';
import { engineInput, MODEL_SAMPLE_RATE, resamplePerformance } from './transcription.mjs';
import { normalizeNoteEvents } from './events.mjs';
import { sha256Hex } from './sha256.mjs';
import { midiTempo } from './performance-midi.mjs';
import { readCaptureWav } from './capture-wav.mjs';

export const comparisonFormat = 'piano-performance-comparison-v1';

export function savedReportTakes(report, filename) {
  const comparison = report?.format === comparisonFormat;
  const takes = comparison ? [report] : report?.takes;
  if (!Array.isArray(takes) || !takes.length) throw new Error('Choose a recording-demo diagnostic JSON with at least one take.');
  return takes.map((take, index) => {
    const takeId = take.takeId || `${filename}-take-${take.number ?? index + 1}`;
    const engineResults = {};
    for (const engine of Object.keys(engineNames)) {
      const entry = take.engineResults?.[engine];
      // Pre-comparison demo reports carried Basic Pitch directly on the take.
      const source = entry ?? (!take.engineResults && engine === 'basic-pitch' ? take : undefined);
      const transcription = source?.transcription;
      if (transcription?.timeOrigin !== 'count-in-end' || transcription.timeUnit !== 'seconds' || !Array.isArray(transcription.notes)) {
        const reason = source?.reason || source?.error || (source?.status === 'complete' ? 'Missing timed performance events' : source?.status);
        engineResults[engine] = { status: 'unavailable', reason: reason || 'No saved result' };
        continue;
      }
      // Recording can fail downstream during notation or display after the
      // complete performance is already saved. MIDI only needs those events.
      engineResults[engine] = { status: 'complete', transcription,
        thresholds: source.result?.thresholds ?? source.thresholds, modelInput: source.modelInput,
        recordingError: source.error ?? source.recordingError };
    }
    return { takeId, buildId: comparison ? report.buildId : report.build?.buildId,
      versions: comparison ? report.versions : report.build?.versions, originalFile: comparison ? report.originalFile : undefined,
      input: take.input, engineResults };
  });
}

export async function transcribeWav(bytes, takeId, tempoBPM, beats, progress) {
  midiTempo(tempoBPM);
  const { samples, sampleRate } = readCaptureWav(bytes);
  const durationSeconds = samples.length / sampleRate;
  let canonical = await resamplePerformance(samples, sampleRate);
  const manifestResponse = await fetch(new URL('./asset-manifest.json', import.meta.url));
  if (!manifestResponse.ok) throw new Error('Could not load recording-demo model versions.');
  const { versions, buildId } = await manifestResponse.json();
  const take = { takeId, versions, buildId, input: { sampleRate: MODEL_SAMPLE_RATE, samples: canonical.length,
    sha256: await sha256Hex(canonical), timeOrigin: 'count-in-end' }, engineResults: {} };
  const engines = Object.keys(engineNames);
  for (const id of engines) {
    const name = engineNames[id];
    let worker;
    try {
      progress(`Loading ${name}…`);
      worker = new InferenceWorker(id);
      await worker.initialize();
      const finalPass = id === engines.at(-1);
      const { sampleRate: modelRate, pcm } = await engineInput(id, canonical, !finalPass);
      if (finalPass) canonical = null;
      const modelInput = { sampleRate: modelRate, samples: pcm.length };
      const result = await worker.infer(pcm, fraction => progress(id === 'magenta'
        ? 'Magenta is transcribing on this device…' : `${name}: ${Math.round(fraction * 100)}%`));
      take.engineResults[id] = { status: 'complete', thresholds: result.thresholds, modelInput,
        transcription: { timeUnit: 'seconds', timeOrigin: 'count-in-end', durationSeconds, tempoBPM,
          meter: { beats, beatType: 4 }, notes: normalizeNoteEvents(result.notes, durationSeconds) } };
    } catch (error) {
      take.engineResults[id] = { status: 'error', reason: error.message };
    } finally { worker?.destroy(); }
  }
  return take;
}
