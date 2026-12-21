// WAV sample zero is the first frame after the count-in. IEEE float preserves
// the capture worklet's mono Float32 samples, including values outside ±1.
export function captureWav(samples, sampleRate) {
  const headerBytes = 58;
  const riffSize = headerBytes - 8 + samples.byteLength;
  if (riffSize > 0xffffffff) throw new RangeError('This take exceeds the WAV file size limit.');
  const bytes = new ArrayBuffer(headerBytes + samples.byteLength);
  const view = new DataView(bytes);
  const tag = (offset, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  tag(0, 'RIFF');
  view.setUint32(4, riffSize, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 18, true); // WAVEFORMATEX, no extension bytes.
  view.setUint16(20, 3, true); // WAVE_FORMAT_IEEE_FLOAT
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 32, true);
  tag(38, 'fact');
  view.setUint32(42, 4, true);
  view.setUint32(46, samples.length, true);
  tag(50, 'data');
  view.setUint32(54, samples.byteLength, true);
  for (let i = 0; i < samples.length; i++) view.setFloat32(headerBytes + i * 4, samples[i], true);
  return new Blob([bytes], { type: 'audio/wav' });
}

// Read the demo's mono IEEE Float32 WAV without decoder gain changes or resampling.
export function readCaptureWav(bytes) {
  const view = new DataView(bytes);
  const tag = offset => String.fromCharCode(...new Uint8Array(bytes, offset, 4));
  if (bytes.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || view.getUint32(4, true) !== bytes.byteLength - 8) {
    throw new Error('Choose an original recording-demo WAV.');
  }
  let sampleRate, samples;
  for (let offset = 12; offset + 8 <= bytes.byteLength;) {
    const name = tag(offset), length = view.getUint32(offset + 4, true), start = offset + 8;
    if (start + length > bytes.byteLength) throw new Error('Incomplete WAV chunk.');
    if (name === 'fmt ') {
      if (length < 16 || view.getUint16(start, true) !== 3 || view.getUint16(start + 2, true) !== 1
        || view.getUint16(start + 12, true) !== 4 || view.getUint16(start + 14, true) !== 32) {
        throw new Error('Choose a mono Float32 WAV from the recording demo.');
      }
      sampleRate = view.getUint32(start + 4, true);
    }
    if (name === 'data') {
      if (length % 4) throw new Error('Incomplete Float32 WAV data.');
      samples = new Float32Array(length / 4);
      for (let i = 0; i < samples.length; i++) samples[i] = view.getFloat32(start + i * 4, true);
    }
    offset = start + length + (length % 2);
  }
  if (!sampleRate || !samples?.length || !samples.every(Number.isFinite)) throw new Error('Missing or invalid WAV samples.');
  return { samples, sampleRate };
}
