import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSlidesOfflineHeuristic } from './textToSlidesEngine';
import { buildProjectFromDeckPlan, relayoutSceneClips } from './notebookLayoutBuilder';
import { changeWavSpeakingSpeed, encodeFloat32ToWavBlob } from './audioSynth';
import { evaluateClipAtTime } from './timelineMath';
import { computeProjectChapters } from './exportEngine';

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
  assert.equal(deck.slides[deck.slides.length - 1].layoutKind, 'sticky-recap');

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
