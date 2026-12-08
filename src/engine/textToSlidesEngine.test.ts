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
  CURATED_VOICE_MODELS,
  getVoicesForLanguage,
  pickSystemSpeechVoice,
  resolveVoiceModel,
} from './piperTtsEngine';
import { buildProsodicBeats, normalizeTextForTts } from './ttsTextNormalizer';
import { getMasteringProfileForVoice, masterNarrationPcm } from './voiceMasteringDsp';
import { irfft1024 } from './indicTinyTtsEngine';
import {
  buildTimedCaptionsForProject,
  exportCaptionsToSrt,
  getActiveCaptionAtTime,
  splitCaptionChunks,
} from './captionEngine';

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

  // Caption engine splits multilingual lines & formats valid SRT
  const chunks = splitCaptionChunks(
    'First, a process in Ready state waits for CPU scheduling cleanly. नमस्ते, आज के पाठ में आपका स्वागत है। आइए प्रत्येक चरण को विस्तार से समझते हैं।',
    54,
  );
  assert.ok(chunks.length >= 3);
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
