import test from 'node:test';
import assert from 'node:assert/strict';
import { captureWav } from '../src/capture-wav.mjs';

test('float WAV preserves the capture clock, silence and every original mono sample', async () => {
  const source = Float32Array.of(0, 0, 0, 1 / 3, -0.75, 1.125);
  for (const rate of [44100, 48000]) {
    const data = Buffer.from(await captureWav(source, rate).arrayBuffer());
    assert.equal(data.toString('ascii', 0, 4), 'RIFF');
    assert.equal(data.readUInt32LE(4), data.length - 8);
    assert.equal(data.toString('ascii', 8, 12), 'WAVE');
    const chunks = new Map();
    for (let offset = 12; offset < data.length;) {
      const length = data.readUInt32LE(offset + 4);
      chunks.set(data.toString('ascii', offset, offset + 4), data.subarray(offset + 8, offset + 8 + length));
      offset += 8 + length + length % 2;
    }
    const format = chunks.get('fmt ');
    assert.equal(format.readUInt16LE(0), 3);
    assert.equal(format.readUInt16LE(2), 1);
    assert.equal(format.readUInt32LE(4), rate);
    assert.equal(format.readUInt16LE(14), 32);
    assert.equal(chunks.get('fact').readUInt32LE(0), source.length);
    const pcm = chunks.get('data');
    assert.equal(pcm.length, source.byteLength);
    assert.deepEqual(Array.from(source, (_, i) => pcm.readFloatLE(i * 4)), [...source]);
  }
});
