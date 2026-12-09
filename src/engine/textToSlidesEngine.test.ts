import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSlidesOfflineHeuristic } from './textToSlidesEngine';
import { buildProjectFromDeckPlan, relayoutSceneClips } from './notebookLayoutBuilder';
import { changeWavSpeakingSpeed, encodeFloat32ToWavBlob } from './audioSynth';
import { evaluateClipAtTime } from './timelineMath';
import { computeProjectChapters } from './exportEngine';
import {
  buildDomainDiagramDataUrl,
  selectDomainDiagramForSlide,
} from './diagramGenerators';
import { buildDataChartSvgUrl } from './chartSvgBuilder';
import { classifySubjectDomain } from './subjectClassifier';
import {
  buildEnergyAlignedSegmentsFromPcm,
  CURATED_VOICE_MODELS,
  getVoicesForLanguage,
  pickSystemSpeechVoice,
  resolveVoiceModel,
} from './piperTtsEngine';
import { planFastRenderSlices } from './fastCanvasExporter';
import { buildProsodicBeats, normalizeTextForTts } from './ttsTextNormalizer';
import { applyProsodicPitchContour, getMasteringProfileForVoice, masterNarrationPcm } from './voiceMasteringDsp';
import { formatExportMetadataBundleText, generateExportVideoMetadata } from './exportMetadataBuilder';
import { irfft1024 } from './indicTinyTtsEngine';
import {
  buildTimedCaptionsForProject,
  exportCaptionsToSrt,
  getActiveCaptionAtTime,
  splitCaptionChunks,
} from './captionEngine';
import { checkDeckPlanQuality, checkProjectSlideQuality } from './slideQualityChecker';
import {
  applySceneStyleToAllScenes,
  applyStyleToMatchingClips,
  countMatchingClipsForBulk,
  inferClipSemanticRole,
} from './bulkStyleEngine';

const SAMPLE_TEXT = `# Photosynthesis Revision Notes
Plants convert light energy into chemical energy inside chloroplasts.

## Core Process Steps
- Light absorption: Chlorophyll absorbs red and blue light.
- Water splitting: Releases oxygen gas as a byproduct.
- Warning: Do not over-fertilize during severe dry spells.

## Quick Comparison Table
Input | Role | Output
Sunlight | Powers reaction | ATP & NADPH
Carbon Dioxide | Carbon source | Glucose

## Quick Check Quiz
Which pigment captures sunlight in plant leaves?
A. Chlorophyll
B. Hemoglobin
C. Melanin`;

test('generateSlidesOfflineHeuristic structures topics, tables, quizzes, and teacher scripts', () => {
  const deck = generateSlidesOfflineHeuristic({
    rawText: SAMPLE_TEXT,
    paperTheme: 'spiral-dotgrid',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });

  assert.equal(deck.engineUsed, 'offline-heuristic');
  assert.ok(deck.slides.length >= 5);
  assert.equal(deck.slides[0].layoutKind, 'title');
  assert.ok(deck.slides.some((s) => s.layoutKind === 'sketch-table' && (s.tableRows?.length ?? 0) >= 3));
  assert.ok(deck.slides.some((s) => s.layoutKind === 'quiz-circle' && (s.quizOptions?.length ?? 0) >= 3));
  assert.equal(deck.slides[deck.slides.length - 2].layoutKind, 'summary');
  assert.equal(deck.slides[deck.slides.length - 1].layoutKind, 'outro-cta');

  for (const slide of deck.slides) {
    assert.ok(slide.title.trim().length > 0);
    assert.ok(slide.narrationScript.trim().length > 10);
    assert.ok(slide.estimatedSeconds >= 4);
  }
});

test('buildProjectFromDeckPlan creates sequential scenes with staggered sketchbook clips', () => {
  const plan = generateSlidesOfflineHeuristic({
    rawText: SAMPLE_TEXT,
    paperTheme: 'spiral-lined',
    language: 'en',
    narrationStyle: 'revision',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });

  const project = buildProjectFromDeckPlan({
    plan,
    aspectRatio: '16:9',
    fps: 30,
    language: 'en',
    interSlidePauseSec: 0.6,
  });

  assert.equal(project.scenes.length, plan.slides.length);
  assert.equal(project.scenes[0].startTime, 0);
  assert.equal(project.scenes[0].paperTheme, 'spiral-lined');
  for (let i = 1; i < project.scenes.length; i++) {
    assert.ok(
      Math.abs(project.scenes[i].startTime - (project.scenes[i - 1].startTime + project.scenes[i - 1].duration)) < 0.01,
    );
  }

  // Verify staggered timing & draw-on animation evaluation
  const sketchClips = project.clips.filter((c) => c.type === 'shape');
  assert.ok(sketchClips.length > 0);
  const drawClip = sketchClips.find((c) => c.animation.preset === 'draw-on');
  if (drawClip) {
    const mid = evaluateClipAtTime(drawClip, drawClip.startTime + 0.35);
    assert.ok(mid.drawProgress !== undefined && mid.drawProgress > 0 && mid.drawProgress <= 1);
  }
});

test('relayoutSceneClips switches layout while preserving attached A1 audio clip', () => {
  const plan = generateSlidesOfflineHeuristic({
    rawText: SAMPLE_TEXT,
    paperTheme: 'spiral-dotgrid',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  const project = buildProjectFromDeckPlan({
    plan,
    aspectRatio: '16:9',
    fps: 30,
    language: 'en',
    interSlidePauseSec: 0.5,
  });
  const targetScene = project.scenes[1];
  const fakeAudioClip = {
    ...project.clips[0],
    id: 'audio_keep',
    type: 'audio' as const,
    trackId: 'A1' as const,
    sceneId: targetScene.id,
  };
  const sceneClips = [...project.clips.filter((c) => c.sceneId === targetScene.id), fakeAudioClip];
  const rebuilt = relayoutSceneClips({
    scene: targetScene,
    sceneClips,
    targetLayout: 'mind-map',
    width: 1920,
    height: 1080,
  });

  assert.ok(rebuilt.some((c) => c.id === 'audio_keep' && c.type === 'audio'));
  assert.ok(rebuilt.some((c) => c.type === 'text'));
  assert.ok(rebuilt.some((c) => c.shapeStyle?.kind === 'sketch-box'));
});

test('changeWavSpeakingSpeed scales WAV duration proportionally while preserving valid WAV format', async () => {
  const sr = 22050;
  const samples = new Float32Array(sr * 2); // 2.0s
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.sin((2 * Math.PI * 300 * i) / sr) * 0.4;
  }
  const baseWav = encodeFloat32ToWavBlob(samples, sr);
  const faster = await changeWavSpeakingSpeed(baseWav, 1.25);
  assert.equal(faster.blob.type, 'audio/wav');
  assert.ok(faster.duration < 1.8 && faster.duration > 1.3);
});

test('relayoutSceneClips preserves sketch-table rows across layout switches', () => {
  const plan = generateSlidesOfflineHeuristic({
    rawText: SAMPLE_TEXT,
    paperTheme: 'spiral-dotgrid',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  const project = buildProjectFromDeckPlan({
    plan,
    aspectRatio: '16:9',
    fps: 30,
    language: 'en',
    interSlidePauseSec: 0.5,
  });
  const tableScene = project.scenes.find((s) => s.layoutKind === 'sketch-table')!;
  const origClips = project.clips.filter((c) => c.sceneId === tableScene.id);

  // Switch sketch-table -> mind-map -> sketch-table
  const asMindMap = relayoutSceneClips({
    scene: tableScene,
    sceneClips: origClips,
    targetLayout: 'mind-map',
    width: 1920,
    height: 1080,
  });
  const backToTable = relayoutSceneClips({
    scene: { ...tableScene, layoutKind: 'mind-map' },
    sceneClips: asMindMap,
    targetLayout: 'sketch-table',
    width: 1920,
    height: 1080,
  });
  const tableShape = backToTable.find((c) => c.shapeStyle?.kind === 'sketch-table');
  assert.ok((tableShape?.shapeStyle?.sketchMeta?.tableRows?.length ?? 0) >= 3);
});

test('computeProjectChapters splits long projects cleanly on scene boundaries', () => {
  const plan = generateSlidesOfflineHeuristic({
    rawText: SAMPLE_TEXT,
    paperTheme: 'spiral-dotgrid',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  const project = buildProjectFromDeckPlan({
    plan,
    aspectRatio: '16:9',
    fps: 30,
    language: 'en',
    interSlidePauseSec: 0.5,
  });
  // Force maxChapterSeconds = 12s with looped BGM clip to verify modulo trimStart
  const firstClip = project.clips[0];
  project.clips.push({
    ...firstClip,
    id: 'bgm_loop_test',
    sceneId: undefined,
    trackId: 'A2',
    type: 'audio',
    assetId: 'asset_bgm_6s',
    startTime: 0,
    duration: 200,
    trimStart: 0,
    audio: { volume: 0.35, fadeIn: 0.2, fadeOut: 0.2, muted: false, loop: true },
  });
  const chapters = computeProjectChapters(project, 12, { asset_bgm_6s: 6 });
  assert.ok(chapters.length >= 2);
  for (const ch of chapters) {
    assert.equal(ch.projectSlice.scenes[0].startTime, 0);
    assert.ok(ch.projectSlice.clips.length > 0);
    const bgm = ch.projectSlice.clips.find((c) => c.id === 'bgm_loop_test');
    assert.ok(bgm !== undefined);
    assert.ok(bgm.trimStart >= 0 && bgm.trimStart < 6);
  }
});

test('Phase 1 regressions: zero pipe leaks, preserved split table headers, and zero mid-word ellipsis', () => {
  const englishTableAndBullets = `# Parts of Speech in English Grammar
Parts of speech describe how words function inside clear and grammatical English sentences without ambiguity.

## 3. Verb & Action Clauses
- Definition: A verb expresses a physical action, an occurrence, or a distinct state of being within a complete grammatical sentence that conveys clear meaning across clauses.
- Tip: Match singular subjects with singular verbs every single time.
- Warning: Do not confuse helping verbs with main action verbs in compound predicates!

## Quick Revision Table
Part | Role | Example
Noun | Names person, place, thing | Teacher, Book
Pronoun | Replaces a noun | He, She, They
Verb | Shows action or state | Run, Write
Adjective | Describes a noun | Brave, Bright
Adverb | Modifies a verb or adjective | Quickly, Very
Preposition | Shows spatial relation | Under, Between`;

  const deck = generateSlidesOfflineHeuristic({
    rawText: englishTableAndBullets,
    paperTheme: 'spiral-lined',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });

  // Table splits preserve the original header ['Part', 'Role', 'Example'] on every table slide
  const tableSlides = deck.slides.filter((s) => s.layoutKind === 'sketch-table');
  assert.ok(tableSlides.length >= 2);
  for (const ts of tableSlides) {
    assert.equal(ts.tableRows?.[0][0], 'Part');
    assert.equal(ts.tableRows?.[0][1], 'Role');
  }

  // Zero raw pipe characters left in bullets or script
  for (const slide of deck.slides) {
    for (const b of slide.bullets) {
      assert.ok(!b.includes('|'), `Unexpected raw pipe in bullet: ${b}`);
      assert.ok(!b.endsWith('...'), `Unexpected mid-word truncation ellipsis: ${b}`);
    }
    if (slide.keyTakeaway) {
      assert.ok(!slide.bullets.includes(slide.keyTakeaway), 'Takeaway duplicated inside body bullets');
    }
  }
});

test('Multi-subject intelligence classifies and builds specialized visuals for all 6 subjects', () => {
  const csText = `# Computer Architecture & Shortcuts
## Central Processing Unit (CPU)
- Control Unit directs instructions between ALU and memory registers cleanly.
- ALU performs arithmetic and logic operations inside the processor.
## Essential Keyboard Shortcuts
- Step 1: Press Ctrl + C to copy selected text to clipboard.
- Step 2: Press Ctrl + V to paste cleanly.`;
  const csDeck = generateSlidesOfflineHeuristic({
    rawText: csText,
    paperTheme: 'spiral-dotgrid',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  assert.equal(csDeck.subject, 'computer-science');
  assert.ok(csDeck.slides.some((s) => s.diagramUrl?.startsWith('data:image/svg+xml')));
  const csProject = buildProjectFromDeckPlan({
    plan: csDeck,
    aspectRatio: '16:9',
    fps: 30,
    language: 'en',
    interSlidePauseSec: 0.5,
  });
  assert.ok(csProject.clips.some((c) => c.shapeStyle?.kind === 'keycap'));

  const reasoningText = `# Reasoning Puzzles & Syllogism
## Circular Seating Arrangement
- Eight persons sit facing the centre around a circular table.
- A sits second to the right of B while C faces opposite to D.
## Syllogism Rules
- Some A are B and All B are C forms a transitive Venn relationship.`;
  const rDeck = generateSlidesOfflineHeuristic({
    rawText: reasoningText,
    paperTheme: 'spiral-dotgrid',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  assert.equal(rDeck.subject, 'reasoning');
  assert.ok(rDeck.slides.some((s) => s.diagramUrl?.startsWith('data:image/svg+xml')));

  const diText = `# Data Analysis: Quarterly Sales Bar Chart
## Sales Performance Chart
Region | Q1 | Q2
North | 120 | 150
South | 95 | 140
West | 110 | 135`;
  const diDeck = generateSlidesOfflineHeuristic({
    rawText: diText,
    paperTheme: 'spiral-dotgrid',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  assert.equal(diDeck.subject, 'data-interpretation');
  assert.ok(diDeck.slides.some((s) => s.chartSpec && s.diagramUrl?.includes('svg')));

  const quantText = `# Quantitative Aptitude: Time Speed Distance
## Core Speed Formula
- Formula: Speed = Distance / Time
- Where S = average speed in km/h
- Shortcut: Multiply km/h by 5/18 to convert directly into m/s.`;
  const qDeck = generateSlidesOfflineHeuristic({
    rawText: quantText,
    paperTheme: 'spiral-dotgrid',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  assert.equal(qDeck.subject, 'quantitative');
  assert.ok(qDeck.slides.some((s) => s.layoutKind === 'formula-board' && s.formulaSpec?.expression.includes('=')));

  const gaText = `# Indian History & Constitutional Timeline
## Key Constitutional Milestones
- 1946: Constituent Assembly convened for framing India Constitution.
- 1949: Constitution formally adopted by the Assembly on November 26.
- 1950: Constitution came into force establishing the Republic of India.`;
  const gaDeck = generateSlidesOfflineHeuristic({
    rawText: gaText,
    paperTheme: 'study-spread',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  assert.equal(gaDeck.subject, 'general-awareness');
  assert.ok(gaDeck.slides.some((s) => s.layoutKind === 'timeline-track' && (s.timelineEvents?.length ?? 0) >= 3));

  const engText = `# English Grammar: Prepositions & Errors
## Spotting Error Example
- Incorrect: He discuss about the matter with his senior.
- Correct: He discusses the matter with his senior.`;
  assert.equal(classifySubjectDomain(engText), 'english');
  const engDeck = generateSlidesOfflineHeuristic({
    rawText: engText,
    paperTheme: 'spiral-lined',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  assert.equal(engDeck.subject, 'english');
  assert.ok(engDeck.slides.some((s) => s.layoutKind === 'before-after'));
});

test('Domain diagrams and SVG charts generate valid encoded SVGs + narration beat timing aligns reveals', () => {
  const cpuDiag = selectDomainDiagramForSlide('CPU Architecture', 'ALU and control unit registers', 'computer-science');
  assert.equal(cpuDiag, 'cpu-architecture');
  const svgUrl = buildDomainDiagramDataUrl('cpu-architecture');
  assert.ok(svgUrl.startsWith('data:image/svg+xml'));
  assert.ok(decodeURIComponent(svgUrl).includes('ALU'));

  const chartUrl = buildDataChartSvgUrl({
    chartType: 'bar',
    title: 'Sample Bar Chart',
    labels: ['2022', '2023'],
    series: [{ name: 'Units', values: [40, 80] }],
  });
  assert.ok(decodeURIComponent(chartUrl).includes('2023'));

  // Beat sync: headings start at 0s, reveal stamp triggers late (~62-72%)
  const deck = generateSlidesOfflineHeuristic({
    rawText: SAMPLE_TEXT,
    paperTheme: 'spiral-dotgrid',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  const project = buildProjectFromDeckPlan({
    plan: deck,
    aspectRatio: '16:9',
    fps: 30,
    language: 'en',
    interSlidePauseSec: 0.5,
  });
  const quizScene = project.scenes.find((s) => s.layoutKind === 'quiz-circle')!;
  const qClips = project.clips.filter((c) => c.sceneId === quizScene.id);
  const stamp = qClips.find((c) => c.name === 'Answer Stamp')!;
  const prompt = qClips.find((c) => c.name === 'Quiz Prompt')!;
  assert.equal(prompt.startTime, quizScene.startTime);
  assert.ok(stamp.startTime > quizScene.startTime + quizScene.duration * 0.55);
});

test('Welcome statement and Like/Comment/Subscribe Outro CTA build cleanly across languages', () => {
  const withCta = generateSlidesOfflineHeuristic({
    rawText: SAMPLE_TEXT,
    paperTheme: 'spiral-dotgrid',
    channelName: 'AcademyPro',
    welcomeGreeting: 'Hello learners! Ready to master Photosynthesis today?',
    includeOutroCta: true,
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  assert.ok(withCta.slides[0].narrationScript.includes('Hello learners!'));
  const outroSlide = withCta.slides[withCta.slides.length - 1];
  assert.equal(outroSlide.layoutKind, 'outro-cta');
  assert.ok(outroSlide.narrationScript.includes('AcademyPro'));
  assert.ok(/subscribe/i.test(outroSlide.narrationScript));

  const project = buildProjectFromDeckPlan({
    plan: withCta,
    aspectRatio: '16:9',
    fps: 30,
    language: 'en',
    interSlidePauseSec: 0.5,
  });
  const introScene = project.scenes[0];
  const welcomeClip = project.clips.find(
    (c) => c.sceneId === introScene.id && c.shapeStyle?.kind === 'cta-pill',
  );
  assert.equal(welcomeClip?.shapeStyle?.sketchMeta?.ctaKind, 'welcome');

  const outroScene = project.scenes[project.scenes.length - 1];
  const ctaKinds = project.clips
    .filter((c) => c.sceneId === outroScene.id && c.shapeStyle?.kind === 'cta-pill')
    .map((c) => c.shapeStyle?.sketchMeta?.ctaKind);
  assert.deepEqual(ctaKinds, ['like', 'comment', 'subscribe']);

  const noCta = generateSlidesOfflineHeuristic({
    rawText: SAMPLE_TEXT,
    paperTheme: 'clean',
    includeOutroCta: false,
    language: 'hi',
    narrationStyle: 'revision',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  assert.equal(noCta.slides[noCta.slides.length - 1].layoutKind, 'summary');
  assert.ok(noCta.slides[0].narrationScript.includes('स्वागत'));
});

test('Multi-voice EN/HI/TA Male & Female catalog and synced caption SRT engine', () => {
  const enVoices = getVoicesForLanguage('en');
  const hiVoices = getVoicesForLanguage('hi');
  const taVoices = getVoicesForLanguage('ta');
  assert.ok(enVoices.some((v) => v.gender === 'male') && enVoices.some((v) => v.gender === 'female'));
  assert.ok(hiVoices.some((v) => v.gender === 'male') && hiVoices.some((v) => v.gender === 'female'));
  assert.ok(taVoices.some((v) => v.gender === 'male') && taVoices.some((v) => v.gender === 'female'));

  // Shared multi-speaker Tamil model resolves distinct speaker IDs for male (#s39/#s37) vs female (#s0)
  const taFemale = resolveVoiceModel('ta_IN-google-medium#s0');
  const taMale = resolveVoiceModel('ta_IN-google-medium#s39');
  const taMaleLegacy = resolveVoiceModel('ta_IN-google-medium#s23');
  assert.equal(taFemale.modelKey, 'ta_IN-google-medium');
  assert.equal(taMale.modelKey, 'ta_IN-google-medium');
  assert.equal(taMale.speakerId, 39);
  assert.equal(taMaleLegacy.id, 'ta_IN-google-medium#s39');
  assert.notEqual(taFemale.speakerId, taMale.speakerId);
  assert.ok(CURATED_VOICE_MODELS.every((v) => v.piperSupported));

  // OS SpeechSynthesis fallback must NEVER select a female Chrome/Windows voice when Male is requested
  const chromeVoices = [
    { name: 'Google US English', lang: 'en-US' },
    { name: 'Google हिन्दी', lang: 'hi-IN' },
    { name: 'Microsoft Zira - English (United States)', lang: 'en-US' },
    { name: 'Microsoft Heera - English (India)', lang: 'en-IN' },
    { name: 'Microsoft Ravi - English (India)', lang: 'en-IN' },
    { name: 'Microsoft David - English (United States)', lang: 'en-US' },
  ];
  const enInMalePick = pickSystemSpeechVoice('en-IN', 'male', chromeVoices);
  assert.equal(enInMalePick.voice?.name, 'Microsoft Ravi - English (India)');
  assert.equal(enInMalePick.matchedGender, true);

  const enUsMalePick = pickSystemSpeechVoice('en-US', 'male', chromeVoices);
  assert.equal(enUsMalePick.voice?.name, 'Microsoft David - English (United States)');

  // Hindi Male must NOT fall back to female Google हिन्दी
  const hiMalePick = pickSystemSpeechVoice('hi-IN', 'male', chromeVoices);
  assert.equal(hiMalePick.voice, null);

  // Tamil Male with 0 Tamil OS voices must NOT fall back to female Google US English
  const taMalePick = pickSystemSpeechVoice('ta-IN', 'male', chromeVoices);
  assert.equal(taMalePick.voice, null);

  // Educational TTS Text Normalizer handles Hinglish/Tanglish acronyms, %, and emphasis beats
  const hiNorm = normalizeTextForTts('आज हम **CPU** और 50% speed सीखेंगे।', 'hi');
  assert.ok(hiNorm.includes('सी पी यू') && hiNorm.includes('50 प्रतिशत'), `Got: ${hiNorm}`);
  const taNorm = normalizeTextForTts('இன்று CPU மற்றும் 50% வேகம் பார்க்கலாம்.', 'ta');
  assert.ok(taNorm.includes('சி பி யு') && taNorm.includes('50 சதவீதம்'), `Got: ${taNorm}`);

  const beats = buildProsodicBeats('# Intro\n**Key Formula:** Always verify!', 'en');
  assert.ok(beats.some((b) => b.role === 'heading' && b.pauseAfterMs >= 300));
  assert.ok(beats.some((b) => b.role === 'emphasis' && b.emphasisGainDb >= 1.0 && b.speedMultiplier < 1.0));

  // Vocos 1024-pt IRFFT accurately reconstructs cosine tone at bin k=8
  const realSpec = new Float32Array(513);
  const imagSpec = new Float32Array(513);
  realSpec[8] = 512; // cosine amplitude 1.0 in 1024-pt real DFT
  const timeOut = irfft1024(realSpec, imagSpec, 0, 1);
  assert.ok(Math.abs(timeOut[0] - 1.0) < 1e-6 && Math.abs(timeOut[128] - 1.0) < 1e-6);

  // Studio Vocal Mastering normalizes quiet -26 dB Tamil voice cleanly without clipping
  const sr = 22050;
  const quietMale = new Float32Array(sr);
  for (let i = 0; i < sr; i++) {
    quietMale[i] = 0.05 * Math.sin((2 * Math.PI * 112 * i) / sr);
  }
  const mastered = masterNarrationPcm(
    quietMale,
    sr,
    getMasteringProfileForVoice({ voiceId: 'ta_IN-google-medium#s39', gender: 'male', langGroup: 'ta' }),
  );
  const outRms = Math.sqrt(mastered.reduce((s, x) => s + x * x, 0) / mastered.length);
  const outDb = 20 * Math.log10(Math.max(1e-6, outRms));
  assert.ok(outDb > -18 && outDb < -11, `Expected broadcast RMS near -15.2 dB, got ${outDb.toFixed(1)} dB`);

  // TD-PSOLA pitch deepening shifts a 165 Hz harmonic waveform down cleanly without duration drift
  const highHarmonic = new Float32Array(sr);
  for (let i = 0; i < sr; i++) {
    const ph = (2 * Math.PI * 165 * i) / sr;
    highHarmonic[i] = 0.25 * (Math.sin(ph) + 0.5 * Math.sin(2 * ph) + 0.25 * Math.sin(3 * ph));
  }
  const deepened = masterNarrationPcm(
    highHarmonic,
    sr,
    getMasteringProfileForVoice({ voiceId: 'hi_IN-indic_tiny-male', gender: 'male', langGroup: 'hi' }),
  );
  assert.equal(deepened.length, highHarmonic.length);
  // Check dominant autocorrelation period shifted slower than original 165 Hz (~133.6 samples -> >=155 samples)
  let bestLag = 0;
  let bestCorr = -1e18;
  const segStart = Math.floor(sr * 0.25);
  for (let lag = 100; lag <= 260; lag++) {
    let c = 0;
    for (let j = 0; j < 600; j++) c += deepened[segStart + j] * deepened[segStart + j + lag];
    if (c > bestCorr) {
      bestCorr = c;
      bestLag = lag;
    }
  }
  const newF0 = sr / bestLag;
  assert.ok(newF0 >= 100 && newF0 <= 140, `Expected deepened male F0 in 100-140 Hz, got ${newF0.toFixed(1)} Hz`);

  // Curated catalog exposes HD Indic-Tiny & native Valluvar Tamil/Hindi male models
  assert.equal(resolveVoiceModel('hi_IN-indic_tiny-male').backend, 'indic-tiny');
  assert.equal(resolveVoiceModel('ta_IN-indic_tiny-male').backend, 'indic-tiny');
  assert.ok(resolveVoiceModel('ta_IN-ValluvarNeural-medium').onnxUrl?.includes('ValluvarNeural'));

  // Caption engine splits multilingual lines, strips markdown **emphasis**, & formats valid SRT
  const chunks = splitCaptionChunks(
    'First, let us understand **CPU Registers** clearly. नमस्ते, आज के पाठ में आपका स्वागत है। आइए प्रत्येक चरण को विस्तार से समझते हैं।',
    54,
  );
  assert.ok(chunks.length >= 3);
  assert.ok(!chunks.some((c) => c.includes('*')), 'Caption chunks must never show raw markdown asterisks');
  assert.ok(!chunks.includes('First,'), 'Should keep brief transition comma attached to clause');

  const deck = generateSlidesOfflineHeuristic({
    rawText: SAMPLE_TEXT,
    paperTheme: 'spiral-dotgrid',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  const project = buildProjectFromDeckPlan({
    plan: deck,
    aspectRatio: '16:9',
    fps: 30,
    language: 'en',
    interSlidePauseSec: 0.5,
  });
  const cues = buildTimedCaptionsForProject(project);
  assert.ok(cues.length >= project.scenes.length);
  const firstCue = getActiveCaptionAtTime(cues, cues[0].startTime + 0.05);
  assert.equal(firstCue?.id, cues[0].id);

  const srt = exportCaptionsToSrt(cues);
  assert.ok(srt.includes(' --> '));
  assert.ok(srt.startsWith('1\n'));
});

test('Zero-loss slide splitting preserves long prose and 6+ bullets across continuation slides', () => {
  const denseLesson = `# Computer Architecture Deep Dive
## Memory & Pipeline Stages
- Fetch Unit: Reads instructions from L1 instruction cache sequentially without stalling on predicted branches.
- Decode Unit: Breaks complex machine opcodes into micro-operations for execution ports.
- Execute ALU: Performs integer addition, subtraction, bitwise logic, and shift operations inside CPU cores.
- Memory Stage: Handles L1/L2 cache lookups and translates virtual memory addresses via TLB.
- Writeback Stage: Commits register results cleanly in strict architectural program order.
- UniqueTailMarker: Seventh bullet point must never be silently dropped by slide splitting logic.`;

  const deck = generateSlidesOfflineHeuristic({
    rawText: denseLesson,
    paperTheme: 'spiral-dotgrid',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });

  const combinedBullets = deck.slides.flatMap((s) => s.bullets).join('\n');
  assert.ok(
    combinedBullets.includes('UniqueTailMarker'),
    '7th bullet must be preserved via continuation slide instead of truncated',
  );
  assert.ok(
    deck.slides.some((s) => /\(\d+\/\d+\)/.test(s.title) || deck.slides.length >= 4),
    'Dense section should split into balanced continuation slides',
  );
  for (const s of deck.slides) {
    assert.ok(
      !s.narrationScript.startsWith(`${s.title}. ${s.bullets[0] ?? ''}`),
      'Teacher narration should use natural explanatory openers rather than robotic verbatim reads',
    );
  }
});

test('Subject-aware domain visuals & quality verification across all 8 required educational topics', () => {
  const numberSeriesSvg = selectDomainDiagramForSlide(
    'Number Series Pattern Analysis',
    '2, 6, 12, 20, 30 find next term using +4, +6, +8, +10 differences',
    'quantitative',
  );
  assert.equal(numberSeriesSvg, 'number-series-arcs');

  const percentageSvg = selectDomainDiagramForSlide(
    'Percentage to Fraction Benchmarks',
    'Convert 25% into 1/4 and 12.5% into 1/8 for rapid exam calculations',
    'quantitative',
  );
  assert.equal(percentageSvg, 'percentage-ratio-bar');

  const historySvg = selectDomainDiagramForSlide(
    'Indian National Movement (1885–1947)',
    'Non-Cooperation 1920, Civil Disobedience 1930, Quit India 1942',
    'general-awareness',
  );
  assert.equal(historySvg, 'indian-history-scroll');

  for (const id of ['number-series-arcs', 'percentage-ratio-bar', 'indian-history-scroll'] as const) {
    const uri = buildDomainDiagramDataUrl(id);
    assert.ok(uri.startsWith('data:image/svg+xml'), `Expected valid SVG data URI for ${id}`);
  }

  const curriculumFixtures: Array<{ name: string; expectedDomain?: string; rawText: string }> = [
    {
      name: 'Parts of Speech',
      expectedDomain: 'english',
      rawText: `# Parts of Speech Grammar Guide
Every sentence relies on nouns, verbs, adjectives, and prepositions working together clearly.

## Core Word Classes
- Noun: Names a person, place, idea, or object (Example: notebook, wisdom).
- Verb: Expresses action or state of being (Example: calculates, writes).
- Adjective: Modifies a noun cleanly (Example: bright, accurate).
- Preposition: Shows spatial or time relationship between terms (Example: inside, before).`,
    },
    {
      name: 'Computer Fundamentals',
      expectedDomain: 'computer-science',
      rawText: `# Computer Fundamentals
A computer converts raw data into meaningful output through input, processing, storage, and output units.

## Functional Units & Memory Hierarchy
Input Device | Role | Example
Keyboard & Mouse | Capture user commands | USB / Bluetooth
RAM (Primary) | Volatile fast workspace | DDR5 16GB
SSD (Secondary) | Non-volatile long-term storage | NVMe Drive`,
    },
    {
      name: 'CPU Architecture',
      expectedDomain: 'computer-science',
      rawText: `# CPU Architecture & Registers
The Central Processing Unit runs the Fetch-Decode-Execute cycle coordinated by the Control Unit and ALU.

## Key Internal Components
- Control Unit (CU): Directs timing and instruction flow between registers and memory.
- Arithmetic Logic Unit (ALU): Computes binary arithmetic and boolean comparisons.
- Registers: Ultra-fast on-chip storage such as PC, IR, MAR, and MDR.`,
    },
    {
      name: 'Seating Arrangements',
      expectedDomain: 'reasoning',
      rawText: `# Circular Seating Arrangement
Eight friends P, Q, R, S, T, U, V, and W sit around a circular table facing the center.

## Step-by-Step Solving Strategy
- Lock definite positions first before trying multiple branching cases.
- Facing center means left is clockwise and right is anti-clockwise.
- Example: P sits third to the right of Q while S faces P directly across.`,
    },
    {
      name: 'Number Series',
      expectedDomain: 'quantitative',
      rawText: `# Number Series Shortcuts
Number series questions test difference chains, alternating operations, and square/cube progressions.

## Pattern Identification Steps
- Check adjacent differences first: +4, +6, +8, +10 reveals a second-order linear rule.
- Check multiplication plus offset: 3, 7, 15, 31 follows x2 + 1 cleanly.
- Verify prime numbers and square differences (n^2 - 1) before guessing.`,
    },
    {
      name: 'Percentage and Profit & Loss',
      expectedDomain: 'quantitative',
      rawText: `# Percentage and Profit & Loss
Profit or loss percentage is always calculated on Cost Price (CP), whereas discount is calculated on Marked Price (MP).

## Essential Exam Formulas
- Profit % = (Profit / CP) x 100 when SP > CP.
- Successive Change % = a + b + (a x b) / 100.
- Example: Buying at Rs 400 and selling at Rs 500 yields a 25% profit.`,
    },
    {
      name: 'Data Interpretation',
      expectedDomain: 'data-interpretation',
      rawText: `# Data Interpretation Revenue Analysis
Quarterly regional sales tables help calculate percentage share, growth rate, and ratio comparisons accurately.

## Regional Quarterly Sales (in Lakhs)
Region | Q1 | Q2 | Q3
North | 45 | 60 | 75
South | 50 | 55 | 70
West | 35 | 48 | 62`,
    },
    {
      name: 'Indian History',
      expectedDomain: 'general-awareness',
      rawText: `# Modern Indian History Timeline
Key constitutional and mass movements shaped India's independence struggle between 1885 and 1947.

## Milestone Events
- 1885: Foundation of Indian National Congress in Bombay.
- 1920: Non-Cooperation Movement led across towns and villages.
- 1930: Dandi Salt March launched Civil Disobedience nationwide.
- 1947: Indian Independence Act established sovereign nationhood.`,
    },
  ];

  for (const fixture of curriculumFixtures) {
    const plan = generateSlidesOfflineHeuristic({
      rawText: fixture.rawText,
      paperTheme: 'spiral-dotgrid',
      language: 'en',
      narrationStyle: 'teacher',
      speakingSpeed: 1.0,
      aiMode: 'offline',
    });
    assert.ok(plan.slides.length >= 3, `${fixture.name} must generate >= 3 slides`);
    if (fixture.expectedDomain) {
      assert.equal(plan.subject, fixture.expectedDomain, `Domain mismatch for ${fixture.name}`);
    }

    const planReport = checkDeckPlanQuality(plan);
    assert.equal(
      planReport.errorCount,
      0,
      `Expected 0 quality errors for ${fixture.name}, got: ${JSON.stringify(planReport.issues)}`,
    );

    const project = buildProjectFromDeckPlan({
      plan,
      aspectRatio: '16:9',
      fps: 30,
      language: 'en',
      interSlidePauseSec: 0.5,
    });
    const textClips = project.clips.filter((c) => c.type === 'text');
    for (const tc of textClips) {
      if (!/badge|tag|label|margin|caption|stamp/i.test(tc.name)) {
        assert.ok(
          (tc.textStyle?.fontSize ?? 24) >= 22,
          `${fixture.name} has unreadable tiny text (${tc.textStyle?.fontSize}px) in clip "${tc.name}"`,
        );
      }
    }
  }
});

test('Slide Quality Checker detects empty slides, incomplete sentences, overlaps, tiny text, and missing assets', () => {
  const basePlan = generateSlidesOfflineHeuristic({
    rawText: SAMPLE_TEXT,
    paperTheme: 'clean',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  const project = buildProjectFromDeckPlan({
    plan: basePlan,
    aspectRatio: '16:9',
    fps: 30,
    language: 'en',
    interSlidePauseSec: 0.5,
  });

  // Inject deliberate defects onto scene 0 + an empty scene
  const s0 = project.scenes[0];
  const sampleTextClip = project.clips.find((c) => c.type === 'text')!;
  const brokenProject = {
    ...project,
    scenes: [
      ...project.scenes,
      {
        ...s0,
        id: 'scene_empty_test',
        title: 'Blank Placeholder',
        order: project.scenes.length,
        startTime: 999,
      },
    ],
    clips: [
      ...project.clips,
      // Tiny text + clipped sentence
      {
        ...sampleTextClip,
        id: 'clip_tiny_incomplete',
        sceneId: s0.id,
        track: 'V3' as const,
        name: 'Tiny Clipped',
        startTime: s0.startTime,
        duration: s0.duration,
        transform: { ...sampleTextClip.transform, x: 400, y: 400, width: 300, height: 120 },
        textStyle: {
          ...sampleTextClip.textStyle!,
          text: 'Incomplete thought trailing with...',
          fontSize: 13,
        },
      },
      // Overlapping text box right on top of clip_tiny_incomplete
      {
        ...sampleTextClip,
        id: 'clip_overlap',
        sceneId: s0.id,
        track: 'V4' as const,
        name: 'Overlapping Box',
        startTime: s0.startTime,
        duration: s0.duration,
        transform: { ...sampleTextClip.transform, x: 410, y: 405, width: 300, height: 120 },
        textStyle: {
          ...sampleTextClip.textStyle!,
          text: 'This box collides directly over Tiny Clipped text.',
          fontSize: 24,
        },
      },
      // Missing media asset
      {
        ...sampleTextClip,
        id: 'clip_missing_img',
        sceneId: s0.id,
        type: 'image' as const,
        track: 'V2' as const,
        name: 'Broken Illustration',
        assetId: 'asset_does_not_exist',
        textStyle: undefined,
        startTime: s0.startTime,
        duration: 4,
        transform: { ...sampleTextClip.transform, x: 1400, y: 500, width: 400, height: 300 },
      },
    ],
  };

  const report = checkProjectSlideQuality(brokenProject, {});
  const categories = new Set(report.issues.map((i) => i.category));
  assert.ok(
    report.errorCount >= 2,
    `Expected >= 2 errors (empty + missing asset), got ${report.errorCount}: ${JSON.stringify(report.issues)}`,
  );
  assert.ok(categories.has('empty-slide'), 'Should flag empty-slide');
  assert.ok(categories.has('incomplete-sentence'), 'Should flag incomplete-sentence');
  assert.ok(categories.has('tiny-text'), 'Should flag tiny-text');
  assert.ok(categories.has('element-overlap'), 'Should flag element-overlap');
  assert.ok(categories.has('missing-asset'), 'Should flag missing-asset');
});

test('Acoustic pause alignment & ttsMeta.segments preserve silent MCQ gaps and timeline trims', () => {
  const sr = 16000;
  // Create a 6s PCM signal with Burst 1 at [0.1s..1.4s], silence gap [1.4s..3.2s], Burst 2 at [3.2s..5.8s]
  const pcm = new Float32Array(sr * 6);
  for (let i = Math.floor(0.1 * sr); i < Math.floor(1.4 * sr); i++) {
    pcm[i] = 0.4 * Math.sin((2 * Math.PI * 180 * i) / sr);
  }
  for (let i = Math.floor(3.2 * sr); i < Math.floor(5.8 * sr); i++) {
    pcm[i] = 0.4 * Math.sin((2 * Math.PI * 195 * i) / sr);
  }

  const aligned = buildEnergyAlignedSegmentsFromPcm(
    pcm,
    sr,
    'Short question? Now explanation explains everything clearly in full detail!',
  );
  assert.equal(aligned.length, 2);
  // First segment ends near the 1.4s..3.2s silence dip instead of drifting late; second starts cleanly on burst 2
  assert.ok(
    aligned[0].endOffsetSec <= 2.6,
    `Expected phrase 1 boundary snapped near silence dip (<= 2.6s), got ${aligned[0].endOffsetSec}`,
  );
  assert.ok(
    aligned[1].startOffsetSec >= aligned[0].endOffsetSec - 0.05 && aligned[1].endOffsetSec >= 5.5,
    `Expected phrase 2 aligned onto burst 2, got ${JSON.stringify(aligned[1])}`,
  );

  // Verify A1 ttsMeta.segments preserves a 15-second silent countdown window + trimStart offset
  const basePlan = generateSlidesOfflineHeuristic({
    rawText: SAMPLE_TEXT,
    paperTheme: 'clean',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  const baseProj = buildProjectFromDeckPlan({
    plan: basePlan,
    aspectRatio: '16:9',
    fps: 30,
    language: 'en',
    interSlidePauseSec: 0.5,
  });
  const s0 = baseProj.scenes[0];
  s0.startTime = 0;
  s0.duration = 25;
  const anchoredProject = {
    ...baseProj,
    scenes: [s0],
    clips: [
      ...baseProj.clips.filter((c) => c.sceneId === s0.id && c.type !== 'audio'),
      {
        id: 'clip_a1_anchored',
        trackId: 'A1' as const,
        sceneId: s0.id,
        type: 'audio' as const,
        name: 'Anchored Voice',
        startTime: 0,
        duration: 24,
        trimStart: 0.5,
        transform: { x: 0, y: 0, width: 100, height: 100, scale: 1, rotation: 0, opacity: 1, crop: { top: 0, right: 0, bottom: 0, left: 0 } },
        effects: { blur: 0, brightness: 100, contrast: 100, saturation: 100, grayscale: 0, shadow: false, shadowColor: '#000', shadowBlur: 0, frameDecoration: 'none' as const },
        animation: { preset: 'none' as const, duration: 0, easing: 'linear' as const },
        keyframes: [],
        audio: { volume: 1, fadeIn: 0, fadeOut: 0, muted: false, loop: false },
        ttsMeta: {
          text: 'Question stage ends early. Answer Reveal starts after countdown!',
          voiceId: 'en_US-hfc_female-medium',
          engine: 'piper-onnx' as const,
          generatedAt: Date.now(),
          segments: [
            { text: 'Question stage ends early.', startOffsetSec: 0.5, endOffsetSec: 4.5 },
            { text: 'Answer Reveal starts after countdown!', startOffsetSec: 20.5, endOffsetSec: 23.5 },
          ],
        },
      },
    ],
  };

  const cues = buildTimedCaptionsForProject(anchoredProject);
  assert.equal(cues.length, 2);
  // trimStart=0.5 shifts 0.5..4.5 -> 0.0..4.0 and 20.5..23.5 -> 20.0..23.0
  assert.equal(getActiveCaptionAtTime(cues, 2.0)?.text, 'Question stage ends early.');
  assert.equal(getActiveCaptionAtTime(cues, 12.0), null, 'Silent countdown gap should have zero stale caption');
  assert.equal(getActiveCaptionAtTime(cues, 21.0)?.text, 'Answer Reveal starts after countdown!');
});

test('planFastRenderSlices compresses a 1-hour (3600s, 108k frames) course via static plateau batching', () => {
  const basePlan = generateSlidesOfflineHeuristic({
    rawText: SAMPLE_TEXT,
    paperTheme: 'spiral-dotgrid',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  const tplProj = buildProjectFromDeckPlan({
    plan: basePlan,
    aspectRatio: '16:9',
    fps: 30,
    language: 'en',
    interSlidePauseSec: 0.5,
  });

  // Tile 240 x 15s scenes = exactly 3600s (1 hour = 108,000 frames @ 30fps)
  const scenes1h = [];
  const clips1h = [];
  const cues1h = [];
  const templateScene = tplProj.scenes[1] || tplProj.scenes[0];
  const tplClips = tplProj.clips.filter((c) => c.sceneId === templateScene.id && c.type !== 'audio');

  for (let i = 0; i < 240; i++) {
    const start = i * 15;
    const sid = `scene_hr_${i}`;
    scenes1h.push({
      ...templateScene,
      id: sid,
      order: i,
      startTime: start,
      duration: 15,
    });
    for (const tc of tplClips) {
      clips1h.push({
        ...tc,
        id: `${tc.id}_${i}`,
        sceneId: sid,
        startTime: start + Math.max(0, tc.startTime - templateScene.startTime),
        duration: Math.min(15, tc.duration),
      });
    }
    for (let k = 0; k < 4; k++) {
      cues1h.push({
        id: `cap_hr_${i}_${k}`,
        sceneId: sid,
        startTime: start + k * 3.5,
        endTime: start + k * 3.5 + 3.2,
        text: `Slide ${i + 1} spoken sentence ${k + 1}.`,
      });
    }
  }

  const oneHourProj = {
    ...tplProj,
    scenes: scenes1h,
    clips: clips1h,
  };

  const t0 = performance.now();
  const plan = planFastRenderSlices(oneHourProj, cues1h, 30, 3600);
  const elapsedMs = performance.now() - t0;

  assert.equal(plan.totalTicks, 108_000);
  assert.ok(plan.uniqueDraws < 25_000, `Expected massive canvas draw savings, got ${plan.uniqueDraws} draws`);
  assert.ok(plan.compressionRatio >= 4, `Expected >= 4x frame compression, got ${plan.compressionRatio}x`);
  assert.ok(elapsedMs < 800, `1-hour slice planning should take <800ms, took ${elapsedMs.toFixed(1)}ms`);

  const coveredDuration = plan.slices.reduce((acc, s) => acc + s.durationSec, 0);
  assert.ok(Math.abs(coveredDuration - 3600) < 0.1, `Covered duration ${coveredDuration} should equal 3600s`);
});

test('Text-to-Video Bulk Style Sync updates matching headings, cards, sticky notes, and scene themes without overwriting per-slide text', () => {
  const deck = generateSlidesOfflineHeuristic({
    rawText: SAMPLE_TEXT,
    paperTheme: 'spiral-dotgrid',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  const proj = buildProjectFromDeckPlan({
    plan: deck,
    aspectRatio: '16:9',
    fps: 30,
    language: 'en',
    interSlidePauseSec: 0.5,
  });

  const headingClips = proj.clips.filter((c) => inferClipSemanticRole(c).role === 'heading-text');
  assert.ok(headingClips.length >= 2, 'Expected multiple heading clips across Text-to-Video slides');

  const h1 = headingClips[0];
  const h2 = headingClips[1];
  const h2TextBefore = h2.textStyle!.text;
  h1.textStyle!.fontFamily = 'Merriweather';
  h1.textStyle!.color = '#1D4ED8';
  h1.textStyle!.fontSize = 52;

  assert.equal(countMatchingClipsForBulk(proj, h1, 'matching-role'), headingClips.length - 1);
  const res = applyStyleToMatchingClips({
    project: proj,
    sourceClip: h1,
    scope: 'matching-role',
    categories: ['typography'],
  });
  assert.equal(res.updatedCount, headingClips.length - 1);
  const h2After = res.nextProject.clips.find((c) => c.id === h2.id)!;
  assert.equal(h2After.textStyle?.fontFamily, 'Merriweather');
  assert.equal(h2After.textStyle?.color, '#1D4ED8');
  assert.equal(h2After.textStyle?.fontSize, 52);
  assert.equal(h2After.textStyle?.text, h2TextBefore);

  // Sync scene paperTheme across all slides
  const sceneSync = applySceneStyleToAllScenes({
    project: proj,
    fields: ['paperTheme'],
    paperTheme: 'study-spread',
  });
  assert.equal(sceneSync.updatedScenes, proj.scenes.length);
  assert.ok(sceneSync.nextProject.scenes.every((s) => s.paperTheme === 'study-spread'));
});

test('Authentic Indian English (en-IN) Female & Male voices, OS voice priority, INR/exam normalizer & existing voice compatibility', () => {
  const enVoices = getVoicesForLanguage('en');
  const enInFemales = enVoices.filter((v) => v.languageCode === 'en-IN' && v.gender === 'female');
  const enInMales = enVoices.filter((v) => v.languageCode === 'en-IN' && v.gender === 'male');

  assert.ok(enInFemales.length >= 3, `Expected >=3 Indian English female voices, got ${enInFemales.length}`);
  assert.ok(enInMales.length >= 4, `Expected >=4 Indian English male voices, got ${enInMales.length}`);

  // Distinct speaker IDs on shared VCTK and L2-ARCTIC ONNX models + backward compatibility with Kusal & US/UK voices
  const priya = resolveVoiceModel('en_IN-vctk_p248-female');
  const vikram = resolveVoiceModel('en_IN-vctk_p251-male');
  const ananya = resolveVoiceModel('en_IN-l2arctic_svbi-female');
  const arjun = resolveVoiceModel('en_IN-l2arctic_rrbi-male');
  const kusal = resolveVoiceModel('en_US-kusal-medium');
  const hfc = resolveVoiceModel('en_US-hfc_female-medium');
  assert.equal(priya.modelKey, vikram.modelKey);
  assert.equal(priya.speakerId, 87);
  assert.equal(vikram.speakerId, 92);
  assert.equal(ananya.modelKey, arjun.modelKey);
  assert.equal(ananya.speakerId, 2);
  assert.equal(arjun.speakerId, 19);
  assert.equal(kusal.id, 'en_US-kusal-medium');
  assert.equal(hfc.id, 'en_US-hfc_female-medium');

  // OS SpeechSynthesis fallback prioritizes Natural/Online en-IN female & male without mixing genders
  const winVoices = [
    { name: 'Microsoft Heera - English (India)', lang: 'en-IN' },
    { name: 'Microsoft Neerja Online (Natural) - English (India)', lang: 'en-IN' },
    { name: 'Microsoft Ravi - English (India)', lang: 'en-IN' },
    { name: 'Microsoft Prabhat Online (Natural) - English (India)', lang: 'en-IN' },
  ];
  assert.equal(
    pickSystemSpeechVoice('en-IN', 'female', winVoices).voice?.name,
    'Microsoft Neerja Online (Natural) - English (India)',
  );
  assert.equal(
    pickSystemSpeechVoice('en-IN', 'male', winVoices).voice?.name,
    'Microsoft Prabhat Online (Natural) - English (India)',
  );

  // Indian currency, comma-grouped numbers & exam terms normalize cleanly for eSpeak-ng
  const normalized = normalizeTextForTts('Q.1 Cost is ₹1,50,000 or Rs. 2500 at 60 km/hr under Art. 21 for UPSC MCQ.', 'en');
  assert.ok(normalized.includes('Question 1'), normalized);
  assert.ok(normalized.includes('150000 rupees'), normalized);
  assert.ok(normalized.includes('2500 rupees'), normalized);
  assert.ok(normalized.includes('kilometres per hour'), normalized);
  assert.ok(normalized.includes('Article 21'), normalized);
  assert.ok(normalized.includes('U P S C') && normalized.includes('M C Q'), normalized);

  // en-IN DSP profile adds consonant clarity presence without clipping
  const profile = getMasteringProfileForVoice({ voiceId: priya.id, gender: 'female', langGroup: 'en' });
  assert.ok(profile.presenceBoostDb >= 3.0);
});

test('Audit regression: Computer Networks Unit 9 preserves formulas, numericals, MCQs, answer keys, and content-driven diagrams', () => {
  const cnLesson = `# Computer Networks — Unit 9 Complete One-Shot Revision
## Data Communication Components and Data Flow
- Definition: Data communication is the exchange of binary data between two devices via a guided or unguided transmission medium under a shared protocol.
- Working Principle: A sender encodes a message into electromagnetic signals, transmits across a channel subject to noise, and the receiver decodes the bits.
- Simplex Mode: Communication is strictly unidirectional, where one station only transmits and the other only receives, such as television broadcasting.
- Half-Duplex and Full-Duplex: Half-duplex alternates transmission directions one at a time, whereas full-duplex transmits simultaneously in both directions.

## Channel Capacity — Nyquist and Shannon Limits
- Nyquist Bit Rate: Defines theoretical maximum data rate for a noiseless channel of bandwidth B Hz using L discrete signal voltage levels.
- Formula: Nyquist Capacity C = 2 x B x log2(L) bits per second, assuming zero thermal or impulse noise.
- Shannon-Hartley Theorem: Defines upper bound on error-free data rate over a noisy channel with bandwidth B Hz and linear signal-to-noise ratio SNR.
- Formula: Shannon Capacity C = B x log2(1 + SNR) bits per second, where linear SNR = 10^(SNR_dB / 10).

## Numerical Problem — Sliding Window Link Efficiency
- Formula: Ratio a = Tp / Tt, Stop-and-Wait efficiency eta = 1 / (1 + 2a), and Sliding Window efficiency eta = min(1, N / (1 + 2a)).
- Example: A 1 Mbps satellite link has a one-way propagation delay of 250 ms and transmits 1000-byte frames. Find Stop-and-Wait efficiency.
- Solution: Compute Tt = (1000 x 8) / 10^6 = 8 ms. Ratio a = 250 ms / 8 ms = 31.25. Efficiency eta = 1 / (1 + 2 x 31.25) = 1 / 63.5 = 0.01575.
- Answer: Stop-and-Wait link efficiency is 1.57 percent, requiring window size N = 64 for 100 percent utilization.

## OSI Reference Model — Layers 1 to 4
- Layer 1 (Physical): Defines mechanical, electrical, and timing interfaces for raw bit transmission over physical media.
- Layer 2 (Data Link): Provides node-to-node framing, physical MAC addressing, error detection/correction, and medium access control.
- Layer 3 (Network): Performs host-to-host logical IP addressing, routing across internetworks, and packet fragmentation.
- Layer 4 (Transport): Delivers process-to-process communication via 16-bit port numbers, segmentation, flow control, and reliability.

## IPv4 Header Structure and Field Bit Lengths
- Header Size: Minimum 20 bytes (HLEN = 5) up to 60 bytes (HLEN = 15) when 40 bytes of optional fields are included.
- Version and Service: 4-bit Version (value 4), 4-bit HLEN (in 4-byte words), 8-bit Differentiated Services (DSCP/ECN), and 16-bit Total Length.
- Fragmentation Fields: 16-bit Identification, 3-bit Flags (Bit 0 Reserved, Bit 1 Do Not Fragment DF, Bit 2 More Fragments MF), and 13-bit Fragment Offset.
- Control Fields: 8-bit Time to Live (TTL), 8-bit Protocol (1=ICMP, 6=TCP, 17=UDP), 16-bit Header Checksum, and 32-bit Source/Destination IPs.

## TCP Three-Way Handshake and Four-Way Teardown
- Connection Establishment: Client sends SYN (seq=x), Server responds SYN-ACK (seq=y, ack=x+1), and Client confirms with ACK (seq=x+1, ack=y+1).
- Ghost Byte Rule: Both SYN and FIN flags consume 1 sequence number each even when carrying zero bytes of application payload.
- Graceful Termination: Each direction closes independently via FIN and ACK pairs (four segments total), preventing premature data truncation.
- Warning: Client enters TIME-WAIT state for 2 x MSL after sending the final ACK to ensure lost final ACKs can be retransmitted safely.

## Cryptography — Symmetric Ciphers and Hash Functions
- Symmetric Key Cryptography: Uses one shared secret key for encryption and decryption, offering high throughput for bulk payload encryption.
- DES and AES Standards: DES uses 64-bit blocks and a 56-bit key (16 rounds); AES uses 128-bit blocks and 128, 192, or 256-bit keys (10, 12, 14 rounds).
- Cryptographic Hash Functions: SHA-256 produces a 256-bit fixed digest satisfying pre-image resistance, second pre-image resistance, and collision resistance.
- Trap: Because arbitrary-length messages map to a fixed-length hash, collisions exist mathematically by the Pigeonhole Principle even if computationally infeasible.

## Common Exam Traps and Misconceptions
- Trap 1 (Baud vs Bit Rate): Baud rate measures signal symbol changes per second, equaling bit rate divided by log2(L), not always equal to bit rate.
- Trap 2 (ICMP Layer): Although ICMP carries IP addresses, it is encapsulated inside IP datagrams and operates logically as a Network Layer helper protocol.
- Trap 3 (Signature Keys): Confidentiality encrypts with the receiver's public key, whereas Digital Signatures sign with the sender's private key.
- Trap 4 (Private Class B Range): Private Class B space spans 172.16.0.0 to 172.31.255.255; addresses starting with 172.32 are public internet IPs.

## Comprehensive MCQ Practice — Question 5
Match the routing protocol with its underlying algorithm and transport mechanism: (1) RIP, (2) OSPF, (3) BGP.
A. 1-Link State/UDP, 2-Distance Vector/TCP, 3-Path Vector/IP.
B. 1-Distance Vector/UDP, 2-Link State/IP, 3-Path Vector/TCP.
C. 1-Path Vector/TCP, 2-Link State/UDP, 3-Distance Vector/IP.
D. 1-Distance Vector/IP, 2-Path Vector/TCP, 3-Link State/UDP.

## MCQ Practice Answer Key and Explanations — Part 2
- Practice Q5 Answer: B — RIP uses Bellman-Ford over UDP 520, OSPF uses Dijkstra directly over IP 89, and BGP uses Path Vector over TCP 179.

## Thank You — CS GovTech Radar
- Thank you for watching this complete Unit 9 Computer Networks One-Shot Revision on CS GovTech Radar.`;

  const deck = generateSlidesOfflineHeuristic({
    rawText: cnLesson,
    paperTheme: 'spiral-dotgrid',
    channelName: 'CS GovTech Radar',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });

  // 1. No Label: Description coercion into truncated 78-char tables
  const dataComm = deck.slides.find((s) => s.title.includes('Data Communication'))!;
  assert.notEqual(dataComm.layoutKind, 'sketch-table');
  assert.ok(dataComm.bullets[0].includes('guided or unguided transmission medium'), 'Must preserve full sentence without 78-char truncation');

  // 2. Nyquist & Shannon slide must render as formula-board with BOTH formulas
  const capSlide = deck.slides.find((s) => s.title.includes('Channel Capacity'))!;
  assert.equal(capSlide.layoutKind, 'formula-board');
  assert.ok(capSlide.formulaSpec?.expression.includes('log2(L)'));
  assert.ok(capSlide.formulaSpec?.secondaryExpression?.includes('log2(1 + SNR)'));

  // 3. Numerical problem must stay atomic as worked-example, NEVER misclassified as a 1000 timeline!
  const numSlides = deck.slides.filter((s) => s.title.includes('Sliding Window Link Efficiency'));
  assert.equal(numSlides.length, 1, 'Worked numerical problem must stay atomic on 1 slide');
  assert.equal(numSlides[0].layoutKind, 'worked-example');
  assert.ok(numSlides[0].workedProblem?.answer.includes('1.57 percent'));

  // 4. Content-driven parametric diagrams (OSI stack, IPv4 bitfield, TCP handshake) + NO fake CPU diagram on Cryptography!
  const osiSlide = deck.slides.find((s) => s.title.includes('OSI Reference Model'))!;
  assert.ok(osiSlide.diagramUrl && decodeURIComponent(osiSlide.diagramUrl).includes('Physical'));
  const ipv4Slide = deck.slides.find((s) => s.title.includes('IPv4 Header Structure'))!;
  assert.ok(ipv4Slide.diagramUrl && decodeURIComponent(ipv4Slide.diagramUrl).includes('4-bit'));
  const tcpSlide = deck.slides.find((s) => s.title.includes('TCP Three-Way Handshake'))!;
  assert.ok(tcpSlide.diagramUrl && decodeURIComponent(tcpSlide.diagramUrl).includes('SYN-ACK'));
  const cryptoSlide = deck.slides.find((s) => s.title.includes('Cryptography'))!;
  assert.ok(
    !cryptoSlide.diagramUrl || !decodeURIComponent(cryptoSlide.diagramUrl).includes('ALU'),
    'Cryptography slide must NEVER show a fake CPU/ALU diagram',
  );

  // 5. Common Exam Traps must NOT become steps-flow (STEP 01 -> STEP 02)
  const trapSlide = deck.slides.find((s) => s.title.includes('Common Exam Traps'))!;
  assert.notEqual(trapSlide.layoutKind, 'steps-flow');
  assert.equal(trapSlide.allWarnings?.length, 4);

  // 6. Question 5 (no '?') must stay atomic as quiz-circle with all 4 options AND resolve Answer B (index 1) from Answer Key!
  const q5Slides = deck.slides.filter((s) => s.title.includes('Question 5'));
  assert.equal(q5Slides.length, 1, 'MCQ Question 5 must not split across (1/2) and (2/2)');
  assert.equal(q5Slides[0].layoutKind, 'quiz-circle');
  assert.equal(q5Slides[0].quizOptions?.length, 4);
  assert.equal(q5Slides[0].correctOptionIndex, 1, 'Answer Key must resolve Practice Q5 Answer B -> index 1');

  // 7. Answer key slide must NOT render as worked-example
  const akSlide = deck.slides.find((s) => s.title.includes('Answer Key'))!;
  assert.equal(akSlide.layoutKind, 'qa-card');

  // 8. Trailing Thank You section merges cleanly into outro-cta without duplication
  assert.equal(deck.slides[deck.slides.length - 1].layoutKind, 'outro-cta');
  assert.equal(deck.slides.filter((s) => s.title.includes('Thank You')).length, 1);

  // 9. With bottom captions enabled, project quality check must report zero caption collisions
  const proj = buildProjectFromDeckPlan({
    plan: deck,
    aspectRatio: '16:9',
    fps: 30,
    language: 'en',
    interSlidePauseSec: 0.5,
  });
  proj.settings.captions = { enabled: true, style: 'pill', position: 'bottom', fontSize: 'md' };
  const qReport = checkProjectSlideQuality(proj);
  assert.equal(qReport.errorCount, 0);
  assert.ok(
    !qReport.issues.some((i) => i.message.includes('caption safe zone')),
    `Unexpected caption safe zone collisions: ${JSON.stringify(qReport.issues)}`,
  );
});

test('Multi-discipline scalability: Mathematics, Science, History, Geography, and Economics generate domain-accurate slides without fake diagrams', () => {
  const subjects: Array<{ domain: string; text: string; expectedLayout?: string }> = [
    {
      domain: 'mathematics',
      text: `# Calculus: Chain Rule & Derivatives
## Derivative Power & Chain Rule
- Formula: dy/dx = (dy/du) * (du/dx)
- Where u = inner differentiable function of x
- Shortcut: Differentiate the outer shell first, keeping inner g(x) untouched.`,
      expectedLayout: 'formula-board',
    },
    {
      domain: 'science',
      text: `# Cellular Respiration & Thermodynamics
## ATP Yield in Aerobic Respiration
- Glycolysis: Splits 6-carbon glucose into two 3-carbon pyruvate molecules inside the cytosol.
- Krebs Cycle: Oxidizes acetyl-CoA in the mitochondrial matrix generating NADH and FADH2.
- Electron Transport Chain: Drives oxidative phosphorylation to synthesize up to 32 ATP.`,
    },
    {
      domain: 'history',
      text: `# The French Revolution (1789–1799)
## Major Revolutionary Milestones
- 1789: Storming of the Bastille and Declaration of the Rights of Man.
- 1791: Constitutional Monarchy established by the National Assembly.
- 1793: Execution of Louis XVI and beginning of the Reign of Terror.
- 1799: Napoleon Bonaparte rose to power via the Coup of 18 Brumaire.`,
      expectedLayout: 'timeline-track',
    },
    {
      domain: 'geography',
      text: `# Earth's Atmosphere & Weather Layers
## Atmospheric Strata Profile
- Layer 1 (Troposphere): Lowest layer (0-12 km) containing 75% of atmospheric mass and all weather.
- Layer 2 (Stratosphere): Houses the ozone layer absorbing harmful ultraviolet solar radiation.
- Layer 3 (Mesosphere): Coldest atmospheric layer where most incoming meteors burn up.
- Layer 4 (Thermosphere): Ionized upper layer enabling long-distance radio propagation and auroras.`,
    },
    {
      domain: 'economics',
      text: `# Macroeconomics: Monetary Policy Tools
## Central Bank Liquidity Instruments
- Repo Rate: Interest rate at which the central bank lends short-term funds to commercial banks.
- Open Market Operations: Buying or selling government bonds to expand or contract money supply.
- Cash Reserve Ratio: Minimum fraction of deposits commercial banks must hold as reserves.`,
    },
  ];

  for (const s of subjects) {
    const plan = generateSlidesOfflineHeuristic({
      rawText: s.text,
      paperTheme: 'spiral-dotgrid',
      language: 'en',
      narrationStyle: 'teacher',
      speakingSpeed: 1.0,
      aiMode: 'offline',
    });
    assert.equal(plan.subject, s.domain);
    if (s.expectedLayout) {
      assert.ok(
        plan.slides.some((sl) => sl.layoutKind === s.expectedLayout),
        `Expected ${s.expectedLayout} for ${s.domain}`,
      );
    }
    // Never attach unrelated CPU/Polity diagrams to Math/Science/History/Geo/Economics!
    for (const sl of plan.slides) {
      if (sl.diagramUrl) {
        const decoded = decodeURIComponent(sl.diagramUrl);
        assert.ok(!decoded.includes('CONSTITUTION OF INDIA'), `${s.domain} leaked Polity diagram!`);
        assert.ok(!decoded.includes('Control Unit (CU)'), `${s.domain} leaked CPU diagram!`);
      }
    }
    const report = checkDeckPlanQuality(plan);
    assert.equal(report.errorCount, 0, `${s.domain} quality errors: ${JSON.stringify(report.issues)}`);
  }
});

test('Post-export YouTube metadata builder generates 3 titles, 00:00 chapter timestamps, description, and <=500-char tags', () => {
  const plan = generateSlidesOfflineHeuristic({
    rawText: `# Computer Networks — IPv4 & TCP Revision
## IPv4 Subnetting Formula
- Usable Hosts = 2^h - 2
- Prefix /24 provides 254 usable host addresses.
## Practice Question 1
Which TCP flag initiates a connection handshake?
A. FIN
B. SYN
C. RST
D. URG
Answer: B (SYN initiates the three-way handshake).`,
    paperTheme: 'spiral-dotgrid',
    language: 'en',
    narrationStyle: 'teacher',
    speakingSpeed: 1.0,
    aiMode: 'offline',
  });
  const builtProject = buildProjectFromDeckPlan({
    plan,
    aspectRatio: '16:9',
    fps: 30,
    language: 'en',
    interSlidePauseSec: 0.6,
  });
  const meta = generateExportVideoMetadata(builtProject);

  assert.ok(meta.titles.length >= 2 && meta.titles.length <= 3);
  for (const t of meta.titles) {
    assert.ok(t.length > 0 && t.length <= 100);
  }
  assert.ok(meta.chapters.length >= 2);
  assert.equal(meta.chapters[0].timecode, '00:00');
  assert.ok(meta.description.includes('Chapters / Timestamps:'));
  assert.ok(meta.description.includes('00:00 '));
  assert.ok(meta.tags.length >= 4);
  assert.ok(meta.tagsCsv.length <= 490);
  assert.ok(meta.hashtags.some((h) => h.startsWith('#')));
  assert.ok(formatExportMetadataBundleText(meta).includes('SUGGESTED VIDEO TITLES'));
});

test('Expressive TTS prosody splits comma/colon/dash pauses and applies duration-locked pitch contours', () => {
  const script =
    'Pay close attention here! When packets arrive fast, the router buffers them carefully, then forwards each frame. Why does IPv4 drop oversized packets? Watch out for the DF flag trap: it triggers an ICMP error.';
  const beats = buildProsodicBeats(script, 'en');

  assert.ok(beats.length >= 5, `Expected >= 5 prosodic beats across ! , ? : , got ${beats.length}`);
  assert.ok(beats.some((b) => b.role === 'exclamation' && b.pitchContour === 'hook-lift'));
  assert.ok(beats.some((b) => b.role === 'question' && b.pitchContour === 'question-rise'));
  assert.ok(beats.some((b) => b.role === 'warning' && b.pitchContour === 'warning-drop'));
  assert.ok(beats.some((b) => b.pitchContour === 'clause-continue' && b.text.endsWith(',')));

  // Verify TD-PSOLA pitch contour keeps buffer duration 100% locked while sculpting voiced waveform
  const sr = 22050;
  const durSec = 0.6;
  const n = Math.round(sr * durSec);
  const tone = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    tone[i] = 0.35 * Math.sin(2 * Math.PI * 145 * t) + 0.15 * Math.sin(2 * Math.PI * 290 * t);
  }
  const pitched = applyProsodicPitchContour(tone, sr, 'question-rise');
  assert.equal(pitched.length, tone.length);
  let maxEnergy = 0;
  for (let i = 0; i < pitched.length; i++) maxEnergy = Math.max(maxEnergy, Math.abs(pitched[i]));
  assert.ok(maxEnergy > 0.15, 'Pitched waveform retained healthy voiced amplitude');
});
