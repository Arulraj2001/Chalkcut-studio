import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILT_IN_AUDIO_PRESETS,
  encodeFloat32ToWavBlob,
  synthesizeOfflineCadenceNarration,
  synthesizePresetAudio,
} from './audioSynth';

test('encodeFloat32ToWavBlob outputs valid RIFF/WAVE header and PCM size', async () => {
  const samples = new Float32Array(2205); // 0.1s at 22050 Hz
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.sin((2 * Math.PI * 440 * i) / 22050) * 0.5;
  }
  const blob = encodeFloat32ToWavBlob(samples, 22050);
  assert.equal(blob.type, 'audio/wav');
  assert.equal(blob.size, 44 + samples.length * 2);

  const bytes = new Uint8Array(await blob.arrayBuffer());
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  assert.equal(riff, 'RIFF');
  assert.equal(wave, 'WAVE');
});

test('synthesizePresetAudio generates valid audio/wav blobs for every built-in preset', () => {
  for (const preset of BUILT_IN_AUDIO_PRESETS) {
    const res = synthesizePresetAudio(preset.id);
    assert.equal(res.blob.type, 'audio/wav');
    assert.ok(res.blob.size > 44);
    assert.equal(res.duration, preset.duration);
  }
});

test('synthesizeOfflineCadenceNarration produces proportional duration WAV', () => {
  const res = synthesizeOfflineCadenceNarration('Photosynthesis converts light energy into glucose.');
  assert.equal(res.blob.type, 'audio/wav');
  assert.ok(res.duration >= 1.5);
  assert.ok(res.blob.size > 10000);
});
