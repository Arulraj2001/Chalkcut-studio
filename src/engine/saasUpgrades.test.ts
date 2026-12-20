import test from 'node:test';
import assert from 'node:assert/strict';
import { enhanceSpeechAudioPcm } from './audioEnhancer';
import { estimateScriptReadSeconds, parseBulkSlideScripts } from './scriptSplitter';
import { buildMultiPageJpegPdfBlob } from './annotatedPdfExporter';

test('enhanceSpeechAudioPcm reduces stationary noise floor, lifts quiet speech, and prevents clipping', () => {
  const sr = 24000;
  const n = sr * 2;
  const noisy = new Float32Array(n);
  // Deterministic pseudo-random fan hiss noise floor + quiet speech bursts
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const fanNoise = 0.012 * rand();
    const isSpeech = (t >= 0.35 && t <= 0.95) || (t >= 1.25 && t <= 1.8);
    const speech = isSpeech ? 0.07 * Math.sin(2 * Math.PI * 175 * t) + 0.03 * Math.sin(2 * Math.PI * 350 * t) : 0;
    noisy[i] = speech + fanNoise;
  }

  const bypass = enhanceSpeechAudioPcm(noisy, sr, { preset: 'off' });
  assert.equal(bypass.report.noiseReductionDb, 0);
  assert.equal(bypass.samples.length, noisy.length);

  const enhanced = enhanceSpeechAudioPcm(noisy, sr, { preset: 'studio-auto', strength: 0.9 });
  assert.equal(enhanced.samples.length, noisy.length, 'Duration must remain 100% locked');
  assert.ok(enhanced.report.noiseReductionDb >= 2.5, `Expected measurable noise reduction, got ${enhanced.report.noiseReductionDb} dB`);
  assert.ok(enhanced.report.meanAfterDb > enhanced.report.meanBeforeDb + 4, 'Expected quiet speech lifted');
  assert.ok(enhanced.report.maxAfterDb <= -0.8, `True-peak limiter must prevent clipping, got ${enhanced.report.maxAfterDb}`);
});

test('parseBulkSlideScripts accurately parses markers, dividers, CSV, and JSON formats', () => {
  const markers = parseBulkSlideScripts(
    `=== Slide 1 ===
Welcome everyone!
=== Slide 3 ===
Now skip straight to slide three.`,
    5,
  );
  assert.equal(markers.format, 'markers');
  assert.equal(markers.scriptsBySlideIndex[0], 'Welcome everyone!');
  assert.equal(markers.scriptsBySlideIndex[1], undefined);
  assert.equal(markers.scriptsBySlideIndex[2], 'Now skip straight to slide three.');

  const divided = parseBulkSlideScripts('First slide script.\n---\nSecond slide script.\n---\nThird slide.', 5);
  assert.equal(divided.format, 'divider');
  assert.equal(divided.totalMatched, 3);
  assert.equal(divided.scriptsBySlideIndex[1], 'Second slide script.');

  const csv = parseBulkSlideScripts('slide,script\n1,"Hello, students!"\n2,"Next topic here."', 5);
  assert.equal(csv.format, 'csv');
  assert.equal(csv.scriptsBySlideIndex[0], 'Hello, students!');
  assert.equal(csv.scriptsBySlideIndex[1], 'Next topic here.');

  const json = parseBulkSlideScripts('[{"slide":2,"script":"JSON slide two"}]', 5);
  assert.equal(json.format, 'json');
  assert.equal(json.scriptsBySlideIndex[1], 'JSON slide two');

  assert.equal(estimateScriptReadSeconds('word '.repeat(140)), 60);
});

test('buildMultiPageJpegPdfBlob writes a valid PDF 1.4 multi-page handout binary', async () => {
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0xff, 0xd9]);
  const blob = buildMultiPageJpegPdfBlob([
    { jpegBytes: fakeJpeg, widthPx: 1280, heightPx: 720 },
    { jpegBytes: fakeJpeg, widthPx: 1280, heightPx: 720 },
  ]);
  const buf = new Uint8Array(await blob.arrayBuffer());
  const text = new TextDecoder('latin1').decode(buf);

  assert.ok(text.startsWith('%PDF-1.4\n%'));
  assert.ok(text.includes('/Count 2'));
  assert.ok(text.includes('/Filter /DCTDecode'));
  assert.ok(text.includes('xref'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
});
