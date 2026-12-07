import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEasing,
  computeSnapTime,
  evaluateAudioVolumeAtTime,
  evaluateClipAtTime,
  evaluateKeyframeProperty,
  evaluateSceneTransition,
  formatTimecode,
  getProjectDuration,
  getSceneAtTime,
  recalculateSceneTimings,
  sanitizeSvgMarkup,
  splitClipAtTime,
  validatePortableProject,
} from './timelineMath';
import {
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_TRACKS,
  DEFAULT_VISUAL_EFFECTS,
  type Clip,
  type Scene,
} from '../types/project';

function makeTestClip(overrides: Partial<Clip> = {}): Clip {
  return {
    id: 'clip_1',
    trackId: 'V3',
    sceneId: 'scene_1',
    type: 'text',
    name: 'Title',
    startTime: 2,
    duration: 4,
    trimStart: 0,
    transform: {
      x: 960,
      y: 540,
      width: 800,
      height: 160,
      scale: 1,
      rotation: 0,
      opacity: 1,
      crop: { top: 0, right: 0, bottom: 0, left: 0 },
    },
    textStyle: {
      text: 'Hello World Classroom',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 64,
      fontWeight: 700,
      color: '#0f172a',
      backgroundColor: 'transparent',
      backgroundPadding: 0,
      borderRadius: 0,
      textAlign: 'center',
      lineHeight: 1.2,
      letterSpacing: 0,
    },
    animation: { preset: 'none', duration: 0.5, easing: 'ease-out' },
    effects: { ...DEFAULT_VISUAL_EFFECTS },
    keyframes: [],
    audio: { ...DEFAULT_AUDIO_SETTINGS },
    ...overrides,
  };
}

test('recalculateSceneTimings orders scenes sequentially with accurate startTimes', () => {
  const scenes: Scene[] = [
    { id: 's1', title: 'Intro', order: 2, startTime: 99, duration: 5, backgroundColor: '#ffffff', transitionIn: { type: 'none', duration: 0 } },
    { id: 's2', title: 'Body', order: 0, startTime: 0, duration: 6.5, backgroundColor: '#f8fafc', transitionIn: { type: 'crossfade', duration: 0.5 } },
    { id: 's3', title: 'Summary', order: 1, startTime: 0, duration: 0.2, backgroundColor: '#ffffff', transitionIn: { type: 'slide', duration: 0.5 } },
  ];
  const result = recalculateSceneTimings(scenes);
  assert.equal(result[0].order, 0);
  assert.equal(result[0].startTime, 0);
  assert.equal(result[1].startTime, 5);
  assert.equal(result[2].startTime, 11.5);
  // Clamps duration to minimum 1s
  assert.equal(result[2].duration, 1);
});

test('getSceneAtTime resolves exact active scene across boundaries', () => {
  const scenes = recalculateSceneTimings([
    { id: 's1', title: 'One', order: 0, startTime: 0, duration: 4, backgroundColor: '#fff', transitionIn: { type: 'none', duration: 0 } },
    { id: 's2', title: 'Two', order: 1, startTime: 4, duration: 6, backgroundColor: '#fff', transitionIn: { type: 'none', duration: 0 } },
  ]);
  assert.equal(getSceneAtTime(scenes, 0)?.id, 's1');
  assert.equal(getSceneAtTime(scenes, 3.99)?.id, 's1');
  assert.equal(getSceneAtTime(scenes, 4.0)?.id, 's2');
  assert.equal(getSceneAtTime(scenes, 12)?.id, 's2');
});

test('formatTimecode displays MM:SS:FF at 30fps', () => {
  assert.equal(formatTimecode(0, 30), '00:00:00');
  assert.equal(formatTimecode(65.5, 30), '01:05:15');
});

test('applyEasing satisfies boundary invariants across all curves', () => {
  for (const curve of ['linear', 'ease-in', 'ease-out', 'ease-in-out', 'smooth'] as const) {
    assert.equal(applyEasing(0, curve), 0);
    assert.equal(applyEasing(1, curve), 1);
    const mid = applyEasing(0.5, curve);
    assert.ok(mid > 0 && mid < 1);
  }
});

test('evaluateKeyframeProperty interpolates values cleanly between keyframes', () => {
  const kfs = [
    { id: 'k1', time: 0, property: 'x' as const, value: 100, easing: 'linear' as const },
    { id: 'k2', time: 2, property: 'x' as const, value: 300, easing: 'linear' as const },
  ];
  assert.equal(evaluateKeyframeProperty(kfs, 'x', 0, 0), 100);
  assert.equal(evaluateKeyframeProperty(kfs, 'x', 1, 0), 200);
  assert.equal(evaluateKeyframeProperty(kfs, 'x', 3, 0), 300);
});

test('evaluateClipAtTime applies fade-in and typewriter animations accurately', () => {
  const fadeClip = makeTestClip({
    startTime: 0,
    animation: { preset: 'fade-in', duration: 1, easing: 'linear' },
  });
  const mid = evaluateClipAtTime(fadeClip, 0.5);
  assert.ok(Math.abs(mid.opacity - 0.5) < 0.001);

  const typeClip = makeTestClip({
    startTime: 0,
    animation: { preset: 'typewriter', duration: 2, easing: 'linear' },
  });
  const halfway = evaluateClipAtTime(typeClip, 1);
  assert.equal(halfway.visibleTextChars, 10);
});

test('evaluateAudioVolumeAtTime respects fadeIn, fadeOut, and mute', () => {
  const audioClip = makeTestClip({
    type: 'audio',
    trackId: 'A1',
    startTime: 0,
    duration: 10,
    audio: { volume: 1, fadeIn: 2, fadeOut: 2, muted: false, loop: false },
  });
  assert.equal(evaluateAudioVolumeAtTime(audioClip, 1), 0.5);
  assert.equal(evaluateAudioVolumeAtTime(audioClip, 5), 1);
  assert.equal(evaluateAudioVolumeAtTime(audioClip, 9), 0.5);

  const muted = { ...audioClip, audio: { ...audioClip.audio, muted: true } };
  assert.equal(evaluateAudioVolumeAtTime(muted, 5), 0);
});

test('splitClipAtTime splits clip, trims source, and partitions keyframes', () => {
  const clip = makeTestClip({
    startTime: 2,
    duration: 4,
    trimStart: 1,
    keyframes: [
      { id: 'k1', time: 0.5, property: 'opacity', value: 0.2, easing: 'linear' },
      { id: 'k2', time: 3, property: 'opacity', value: 1, easing: 'linear' },
    ],
  });
  // Too close to edge -> null
  assert.equal(splitClipAtTime(clip, 2.1), null);

  const split = splitClipAtTime(clip, 4);
  assert.ok(split !== null);
  const [left, right] = split;
  assert.equal(left.duration, 2);
  assert.equal(right.startTime, 4);
  assert.equal(right.duration, 2);
  assert.equal(right.trimStart, 3);
  assert.equal(left.keyframes.length, 1);
  assert.equal(right.keyframes.length, 1);
  assert.equal(right.keyframes[0].time, 1);
});

test('computeSnapTime snaps to nearest boundary within threshold', () => {
  assert.equal(computeSnapTime(4.92, [0, 5, 10], 0.15), 5);
  assert.equal(computeSnapTime(4.5, [0, 5, 10], 0.15), 4.5);
});

test('evaluateSceneTransition handles wipe, fade-black, and slide vs push outgoing offsets', () => {
  const wipe = evaluateSceneTransition({ type: 'wipe', duration: 1 }, 0.5);
  assert.ok(wipe.clipPath?.includes('inset('));
  assert.equal(wipe.outgoingOpacity, 1);

  const fadeBlack = evaluateSceneTransition({ type: 'fade-black', duration: 1 }, 0);
  assert.equal(fadeBlack.blackOverlayOpacity, 1);

  const slide = evaluateSceneTransition({ type: 'slide', duration: 1 }, 0.5);
  assert.equal(slide.outgoingTranslateXPercent, 0);
  assert.ok(slide.translateXPercent > 0);

  const push = evaluateSceneTransition({ type: 'push', duration: 1 }, 0.5);
  assert.ok(push.outgoingTranslateXPercent < 0);
  assert.ok(push.translateXPercent > 0);
});

test('sanitizeSvgMarkup removes script tags, foreignObject, inline handlers, and javascript URIs', () => {
  const dirty = '<svg onload="alert(1)"><script>evil()</script><script /><foreignObject><div>hi</div></foreignObject><a href="javascript:alert(2)"><circle cx="10" cy="10" r="5" onclick="bad()" /></a></svg>';
  const clean = sanitizeSvgMarkup(dirty);
  assert.ok(!clean.includes('<script'));
  assert.ok(!clean.includes('<foreignObject'));
  assert.ok(!clean.includes('onload'));
  assert.ok(!clean.includes('onclick'));
  assert.ok(!clean.includes('javascript:'));
  assert.ok(clean.includes('<circle'));
});

test('validatePortableProject validates schema and rejects invalid bundles', () => {
  assert.equal(validatePortableProject(null).ok, false);
  assert.equal(validatePortableProject({ format: 'wrong' }).ok, false);

  const valid = validatePortableProject({
    format: 'chalkcut-project-bundle',
    schemaVersion: 1,
    exportedAt: Date.now(),
    project: {
      id: 'proj_1',
      schemaVersion: 1,
      name: 'Biology Lesson',
      description: '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      settings: {
        width: 1920,
        height: 1080,
        fps: 30,
        aspectRatio: '16:9',
        backgroundColor: '#ffffff',
        defaultExportResolution: '1080p',
        defaultLanguage: 'en',
      },
      scenes: [],
      tracks: DEFAULT_TRACKS,
      clips: [],
      assetIds: [],
    },
    assets: [],
  });
  assert.equal(valid.ok, true);
  assert.equal(getProjectDuration({ scenes: [], clips: [makeTestClip({ startTime: 2, duration: 5 })] }), 7);
});
