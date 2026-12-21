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
