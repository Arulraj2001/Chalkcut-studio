import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parsePptxArchive } from './pptxParser';
import {
  alignSlidesToTranscript,
  applyAudioCutsToPcm,
  buildDeadAirCutSuggestions,
  computeWaveformPeaks,
  concatenatePerSlideAudioWithGaps,
  detectAcousticSilenceRanges,
  detectRetakeCandidates,
  estimateSlideTimingsByWeight,
  extractSlideNumberFromFileName,
  mapOriginalTimeToEditedTime,
  masterHumanRecordingPcm,
  matchBulkAudioFilesToSlides,
  measureRecordingLoudness,
  remapSegmentsThroughCuts,
  trimHeadTailSilencePcm,
} from './voiceSyncEngine';
import type { TtsTimedSegment } from '../types/project';

test('parsePptxArchive extracts all 22 slides, tables, media & widescreen ratio from reference PPTX', () => {
  const refPath = path.resolve(process.cwd(), 'reference', 'UGC NET June 2027 – The Mission Begins.pptx');
  if (!fs.existsSync(refPath)) return; // skip cleanly in CI without local reference folder
  const bytes = new Uint8Array(fs.readFileSync(refPath));
  const deck = parsePptxArchive(bytes);

  assert.equal(deck.slides.length, 22);
  assert.ok(deck.aspectRatio > 1.75 && deck.aspectRatio < 1.80, `Expected 16:9 ratio, got ${deck.aspectRatio}`);
  assert.ok(Object.keys(deck.mediaBlobs).length >= 40, 'Should extract embedded media blobs');
  assert.ok(deck.slides[0].text.includes('UGC NET June 2027'));
  assert.ok(deck.slides[7].text.includes('Discrete Structures') && deck.slides[7].text.includes('Artificial Intelligence'));
  assert.ok(deck.slides[10].text.includes('Phase 1') && deck.slides[10].text.includes('Phase 6'));
  assert.ok(deck.slides[14].tables.length >= 1 || deck.slides[14].text.includes('Morning'));
  assert.ok(deck.slides[21].text.includes('Subscribe'));
});

test('masterHumanRecordingPcm lifts quiet -30 dB recording cleanly toward -15.5 dBFS without clipping or duration drift', () => {
  const sr = 24000;
  const durSec = 2.0;
  const n = sr * durSec;
  const quiet = new Float32Array(n);
  // Simulated quiet human speech (~ -30 dB mean) with a short natural pause
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const isPause = t > 0.9 && t < 1.15;
    if (isPause) continue;
    quiet[i] = 0.04 * Math.sin(2 * Math.PI * 160 * t) + 0.02 * Math.sin(2 * Math.PI * 320 * t);
  }
  const before = measureRecordingLoudness(quiet, sr);
  const mastered = masterHumanRecordingPcm(quiet, sr, -15.5);
  const after = measureRecordingLoudness(mastered, sr);

  assert.equal(mastered.length, quiet.length, 'Duration must stay 100% locked');
  assert.ok(before.activeRmsDb < -25, `Input should be quiet (< -25 dB), got ${before.activeRmsDb}`);
  assert.ok(after.activeRmsDb > -18 && after.activeRmsDb < -12, `Mastered RMS should hit target zone, got ${after.activeRmsDb}`);
  assert.ok(after.maxDb <= -0.9, `True-peak limiter must prevent clipping, got ${after.maxDb} dB`);

  const peaks = computeWaveformPeaks(mastered, 120);
  assert.equal(peaks.length, 120);
  assert.ok(peaks.some((p) => p >= 0.95));
});

test('detectAcousticSilenceRanges, dead-air cuts, applyAudioCutsToPcm & timestamp remapping stay synchronized', () => {
  const sr = 16000;
  const n = sr * 6;
  const pcm = new Float32Array(n);
  // Speech [0..1.5], dead air [1.5..3.5] (2.0s!), speech [3.5..6.0]
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    if ((t >= 0 && t < 1.5) || (t >= 3.5 && t < 6.0)) {
      pcm[i] = 0.25 * Math.sin(2 * Math.PI * 190 * t);
    }
  }
  const silences = detectAcousticSilenceRanges(pcm, sr, { minSilenceSec: 0.5 });
  assert.equal(silences.length, 1);
  assert.ok(silences[0].durationSec >= 1.9);

  const cuts = buildDeadAirCutSuggestions(silences, { triggerSec: 1.25, keepPaddingSec: 0.35 });
  assert.equal(cuts.length, 1);
  assert.ok(cuts[0].endSec - cuts[0].startSec > 1.0);

  const trimmed = applyAudioCutsToPcm(pcm, sr, cuts);
  assert.ok(trimmed.length < pcm.length - sr, 'Expected >1s trimmed');

  const mapped = mapOriginalTimeToEditedTime(4.0, cuts, 6.0);
  const removedLen = cuts[0].endSec - cuts[0].startSec;
  assert.ok(Math.abs(mapped - (4.0 - removedLen)) < 0.05);

  const segs: TtsTimedSegment[] = [
    { text: 'Welcome to class.', startOffsetSec: 0.1, endOffsetSec: 1.4 },
    { text: 'Let us begin Unit 1.', startOffsetSec: 3.6, endOffsetSec: 5.8 },
  ];
  const remapped = remapSegmentsThroughCuts(segs, cuts, 6.0);
  assert.equal(remapped.length, 2);
  assert.ok(remapped[1].startOffsetSec < 3.0);
});

test('detectRetakeCandidates catches real restarted phrases and leaves normal speech untouched', () => {
  const segs: TtsTimedSegment[] = [
    { text: 'Welcome to CS GovTech Radar.', startOffsetSec: 0, endOffsetSec: 2.5 },
    { text: 'Before you clicking this video', startOffsetSec: 3.0, endOffsetSec: 4.9 },
    { text: 'Before you clicking off this video pause and comment.', startOffsetSec: 5.2, endOffsetSec: 8.6 },
    { text: 'I am in for UGC NET just', startOffsetSec: 9.0, endOffsetSec: 10.6 },
    { text: 'I am in for UGC NET June 2027.', startOffsetSec: 10.9, endOffsetSec: 13.0 },
    { text: 'Thank you for watching everyone.', startOffsetSec: 13.5, endOffsetSec: 15.8 },
  ];
  const retakes = detectRetakeCandidates(segs);
  assert.equal(retakes.length, 2);
  assert.ok(retakes.every((r) => r.kind === 'retake' && r.enabled === false), 'Retake suggestions default opt-in');
  assert.ok(retakes[0].reason.includes('Before you clicking this video'));
  assert.ok(retakes[1].reason.includes('I am in for UGC NET just'));
});

test('alignSlidesToTranscript orders slides monotonically and snaps transitions onto acoustic pauses', () => {
  const slides = [
    { id: 's1', order: 0, title: 'The Mission Begins', text: 'UGC NET June 2027 Computer Science' },
    { id: 's2', order: 1, title: 'Why Most Students Struggle', text: 'No roadmap late start burnout zero revision' },
    { id: 's3', order: 2, title: 'Three Big Doors', text: 'JRF Assistant Professor PhD admission' },
    { id: 's4', order: 3, title: 'Examination Pattern', text: 'Paper 1 50 questions Paper 2 100 questions 300 marks' },
  ];
  const transcript: TtsTimedSegment[] = [
    { text: 'Welcome to UGC NET June 2027, the mission begins.', startOffsetSec: 0.2, endOffsetSec: 4.5 },
    { text: 'Today we look at why most students struggle with burnout and no roadmap.', startOffsetSec: 5.6, endOffsetSec: 11.2 },
    { text: 'Our target is three big doors: JRF, Assistant Professor, and PhD.', startOffsetSec: 12.4, endOffsetSec: 18.0 },
    { text: 'Now review the examination pattern with 150 questions and 300 marks.', startOffsetSec: 19.3, endOffsetSec: 26.0 },
  ];
  const silences = [
    { startSec: 4.6, endSec: 5.5, durationSec: 0.9, midSec: 5.05 },
    { startSec: 11.3, endSec: 12.3, durationSec: 1.0, midSec: 11.8 },
    { startSec: 18.1, endSec: 19.2, durationSec: 1.1, midSec: 18.65 },
  ];
  const markers = alignSlidesToTranscript(slides, transcript, silences, 28.0);
  assert.equal(markers.length, 4);
  assert.equal(markers[0].startSec, 0);
  assert.ok(Math.abs(markers[1].startSec - 5.05) < 0.05);
  assert.ok(Math.abs(markers[2].startSec - 11.8) < 0.05);
  assert.ok(Math.abs(markers[3].startSec - 18.65) < 0.05);
  assert.ok(markers.every((m) => m.confidence === 'ai'));

  const offline = estimateSlideTimingsByWeight(slides, silences, 28.0);
  assert.equal(offline.length, 4);
  assert.ok(offline[0].startSec < offline[1].startSec && offline[1].startSec < offline[2].startSec && offline[2].startSec < offline[3].startSec);
});

test('extractSlideNumberFromFileName and matchBulkAudioFilesToSlides pair numbered, keyword, and leftover clips accurately', () => {
  assert.equal(extractSlideNumberFromFileName('1.m4a', 22), 1);
  assert.equal(extractSlideNumberFromFileName('02_welcome.mp3', 22), 2);
  assert.equal(extractSlideNumberFromFileName('slide_10.wav', 22), 10);
  assert.equal(extractSlideNumberFromFileName('page-14.m4a', 22), 14);
  assert.equal(extractSlideNumberFromFileName('Recording (7).m4a', 22), 7);
  assert.equal(extractSlideNumberFromFileName('UGC_2027_intro.m4a', 22), null);

  const slides = [
    { id: 's1', order: 0, title: 'Mission Begins', text: 'UGC NET June 2027 welcome' },
    { id: 's2', order: 1, title: 'Why Students Struggle', text: 'No roadmap burnout' },
    { id: 's3', order: 2, title: 'Six-Phase Preparation Roadmap', text: 'Phase 1 to Phase 6 mocks' },
    { id: 's4', order: 3, title: 'Daily Study Timetable', text: 'Morning afternoon evening night' },
  ];
  const files = [
    { id: 'f_extra', name: 'extra_note.wav' },
    { id: 'f_road', name: 'roadmap_talk.m4a' },
    { id: 'f_2', name: '2.m4a' },
    { id: 'f_1', name: '01_intro.wav' },
    { id: 'f_last', name: 'zz_final.wav' },
  ];
  const res = matchBulkAudioFilesToSlides(files, slides);
  assert.equal(res.assignedBySlideId.s1?.id, 'f_1');
  assert.equal(res.matchReasonBySlideId.s1, 'number');
  assert.equal(res.assignedBySlideId.s2?.id, 'f_2');
  assert.equal(res.matchReasonBySlideId.s2, 'number');
  assert.equal(res.assignedBySlideId.s3?.id, 'f_road');
  assert.equal(res.matchReasonBySlideId.s3, 'keyword');
  assert.equal(res.assignedBySlideId.s4?.id, 'f_extra');
  assert.equal(res.matchReasonBySlideId.s4, 'order');
  assert.equal(res.unmatchedFiles.length, 1);
  assert.equal(res.unmatchedFiles[0].id, 'f_last');
  assert.equal(res.missingSlideIds.length, 0);
});

test('trimHeadTailSilencePcm removes click dead-air and concatenatePerSlideAudioWithGaps preserves exact markers & silent holds', () => {
  const sr = 16000;
  const clipA = new Float32Array(sr * 3); // 0.6s silent head, 1.8s speech, 0.6s silent tail
  for (let i = Math.round(sr * 0.6); i < Math.round(sr * 2.4); i++) {
    clipA[i] = 0.28 * Math.sin((2 * Math.PI * 180 * i) / sr);
  }
  const trimmed = trimHeadTailSilencePcm(clipA, sr, { padSec: 0.08 });
  const trimmedDur = trimmed.length / sr;
  assert.ok(trimmedDur > 1.85 && trimmedDur < 2.15, `Expected ~1.96s trimmed clip, got ${trimmedDur}`);

  const clipB = new Float32Array(sr * 1.5);
  clipB.fill(0.15);

  const stitched = concatenatePerSlideAudioWithGaps(
    [
      { slideId: 's1', order: 0, samples: trimmed },
      { slideId: 's2', order: 1, samples: null, silentHoldSec: 3.0 },
      { slideId: 's3', order: 2, samples: clipB },
    ],
    sr,
    0.5,
  );
  assert.equal(stitched.markers.length, 3);
  assert.equal(stitched.markers[0].startSec, 0);
  assert.ok(Math.abs(stitched.markers[1].startSec - (trimmedDur + 0.5)) < 0.02);
  assert.ok(Math.abs(stitched.markers[2].startSec - (trimmedDur + 0.5 + 3.0 + 0.5)) < 0.02);
  assert.ok(Math.abs(stitched.totalDurationSec - (trimmedDur + 0.5 + 3.0 + 0.5 + 1.5)) < 0.02);
});
