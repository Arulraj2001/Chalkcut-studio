import type {
  Clip,
  ClipTransform,
  EasingType,
  Keyframe,
  KeyframeProperty,
  PortableProjectBundle,
  Project,
  Scene,
  TransitionConfig,
} from '../types/project';

export const MIN_CLIP_DURATION = 0.25;
export const MIN_SCENE_DURATION = 1;

export function createId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 8);
  const time = Date.now().toString(36);
  return `${prefix}_${time}_${random}`;
}

/**
 * Recomputes sequential scene order and startTime values.
 * Also optionally shifts scene-anchored clips when a scene moves or resizes.
 */
export function recalculateSceneTimings(scenes: Scene[]): Scene[] {
  let cursor = 0;
  return scenes.map((scene, index) => {
    const duration = Math.max(MIN_SCENE_DURATION, roundTime(scene.duration));
    const next: Scene = {
      ...scene,
      order: index,
      startTime: roundTime(cursor),
      duration,
    };
    cursor += duration;
    return next;
  });
}

export function roundTime(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

export function getProjectDuration(project: Pick<Project, 'scenes' | 'clips'>): number {
  const scenesEnd = project.scenes.reduce((max, s) => Math.max(max, s.startTime + s.duration), 0);
  const clipsEnd = project.clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
  return Math.max(MIN_SCENE_DURATION, roundTime(Math.max(scenesEnd, clipsEnd)));
}

export function secondsToFrames(seconds: number, fps: number): number {
  return Math.max(0, Math.round(seconds * fps));
}

export function framesToSeconds(frame: number, fps: number): number {
  if (fps <= 0) return 0;
  return roundTime(Math.max(0, frame) / fps);
}

export function formatTimecode(seconds: number, fps: number): string {
  const safeSeconds = Math.max(0, seconds);
  const totalFrames = Math.floor(safeSeconds * fps + 0.0001);
  const mins = Math.floor(totalFrames / (fps * 60));
  const secs = Math.floor((totalFrames % (fps * 60)) / fps);
  const frames = totalFrames % fps;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
}

export function formatDurationShort(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

export function getSceneAtTime(scenes: Scene[], timeSeconds: number): Scene | undefined {
  if (scenes.length === 0) return undefined;
  const clamped = Math.max(0, timeSeconds);
  const match = scenes.find((s) => clamped >= s.startTime && clamped < s.startTime + s.duration);
  return match ?? scenes[scenes.length - 1];
}

export function getClipsForScene(project: Pick<Project, 'scenes' | 'clips'>, sceneId: string): Clip[] {
  const scene = project.scenes.find((s) => s.id === sceneId);
  if (!scene) return [];
  const sceneEnd = scene.startTime + scene.duration;
  return project.clips.filter((clip) => {
    if (clip.sceneId === sceneId) return true;
    const clipEnd = clip.startTime + clip.duration;
    return clip.startTime < sceneEnd - 0.01 && clipEnd > scene.startTime + 0.01;
  });
}

export function applyEasing(t: number, easing: EasingType): number {
  const x = Math.min(1, Math.max(0, t));
  switch (easing) {
    case 'linear':
      return x;
    case 'ease-in':
      return x * x * x;
    case 'ease-out':
      return 1 - Math.pow(1 - x, 3);
    case 'ease-in-out':
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case 'smooth':
      return x * x * (3 - 2 * x);
    default:
      return x;
  }
}

export function evaluateKeyframeProperty(
  keyframes: Keyframe[],
  property: KeyframeProperty,
  localTime: number,
  baseValue: number,
): number {
  const matching = keyframes
    .filter((k) => k.property === property)
    .sort((a, b) => a.time - b.time);

  if (matching.length === 0) return baseValue;
  if (localTime <= matching[0].time) return matching[0].value;
  if (localTime >= matching[matching.length - 1].time) return matching[matching.length - 1].value;

  for (let i = 0; i < matching.length - 1; i++) {
    const k0 = matching[i];
    const k1 = matching[i + 1];
    if (localTime >= k0.time && localTime <= k1.time) {
      const span = k1.time - k0.time;
      if (span <= 0) return k1.value;
      const progress = applyEasing((localTime - k0.time) / span, k1.easing);
      return k0.value + (k1.value - k0.value) * progress;
    }
  }
  return baseValue;
}

export interface EvaluatedTransform extends ClipTransform {
  clipPath?: string;
  visibleTextChars?: number;
  visibleWordCount?: number;
  drawProgress?: number;
  wipeProgress?: number;
}

export function evaluateClipAtTime(clip: Clip, projectTime: number): EvaluatedTransform {
  const localTime = Math.max(0, projectTime - clip.startTime);

  let x = evaluateKeyframeProperty(clip.keyframes, 'x', localTime, clip.transform.x);
  let y = evaluateKeyframeProperty(clip.keyframes, 'y', localTime, clip.transform.y);
  let scale = evaluateKeyframeProperty(clip.keyframes, 'scale', localTime, clip.transform.scale);
  let rotation = evaluateKeyframeProperty(clip.keyframes, 'rotation', localTime, clip.transform.rotation);
  let opacity = evaluateKeyframeProperty(clip.keyframes, 'opacity', localTime, clip.transform.opacity);

  let visibleTextChars: number | undefined;
  let visibleWordCount: number | undefined;
  let drawProgress: number | undefined;
  let wipeProgress: number | undefined;
  let animClipPath: string | undefined;

  const animDuration = Math.max(0.05, clip.animation.duration || 0.6);
  const rawProgress = Math.min(1, localTime / animDuration);
  const eased = applyEasing(rawProgress, clip.animation.easing || 'ease-out');

  switch (clip.animation.preset) {
    case 'fade-in':
    case 'fade': {
      opacity *= eased;
      break;
    }
    case 'fade-out': {
      const fadeStart = Math.max(0, clip.duration - animDuration);
      if (localTime > fadeStart) {
        const outP = applyEasing((localTime - fadeStart) / animDuration, clip.animation.easing || 'ease-in');
        opacity *= 1 - outP;
      }
      break;
    }
    case 'slide-in':
    case 'slide': {
      opacity *= Math.min(1, eased * 1.4);
      y += (1 - eased) * 72;
      break;
    }
    case 'zoom-in':
    case 'zoom': {
      opacity *= Math.min(1, eased * 1.5);
      scale *= 0.72 + 0.28 * eased;
      break;
    }
    case 'pop-up': {
      opacity *= Math.min(1, rawProgress * 2.5);
      const overshoot = rawProgress < 0.7
        ? 0.5 + 0.62 * applyEasing(rawProgress / 0.7, 'ease-out')
        : 1.12 - 0.12 * applyEasing((rawProgress - 0.7) / 0.3, 'ease-in-out');
      scale *= overshoot;
      break;
    }
    case 'pan': {
      const span = Math.max(0.1, clip.duration);
      const p = applyEasing(Math.min(1, localTime / span), 'linear');
      x += (p - 0.5) * 90;
      break;
    }
    case 'ken-burns': {
      const span = Math.max(0.1, clip.duration);
      const p = applyEasing(Math.min(1, localTime / span), 'smooth');
      scale *= 1 + p * 0.14;
      x += (p - 0.5) * 44;
      y += (p - 0.5) * 20;
      break;
    }
    case 'typewriter': {
      const fullText = clip.textStyle?.text ?? '';
      visibleTextChars = Math.max(1, Math.floor(fullText.length * eased));
      break;
    }
    case 'word-reveal': {
      const words = (clip.textStyle?.text ?? '').split(/\s+/).filter(Boolean);
      visibleWordCount = Math.max(1, Math.ceil(words.length * eased));
      break;
    }
    case 'draw-on': {
      drawProgress = eased;
      opacity *= Math.min(1, rawProgress * 4);
      break;
    }
    case 'highlight-wipe': {
      wipeProgress = eased;
      animClipPath = `inset(0 ${((1 - eased) * 100).toFixed(2)}% 0 0)`;
      break;
    }
    case 'none':
    default:
      break;
  }

  return {
    ...clip.transform,
    x,
    y,
    scale,
    rotation,
    opacity: Math.max(0, Math.min(1, opacity)),
    clipPath: animClipPath,
    visibleTextChars,
    visibleWordCount,
    drawProgress,
    wipeProgress,
  };
}

export function evaluateAudioVolumeAtTime(clip: Clip, projectTime: number): number {
  if (clip.audio.muted) return 0;
  const localTime = Math.max(0, projectTime - clip.startTime);
  let vol = evaluateKeyframeProperty(clip.keyframes, 'volume', localTime, clip.audio.volume);

  if (clip.audio.fadeIn > 0 && localTime < clip.audio.fadeIn) {
    vol *= Math.max(0, localTime / clip.audio.fadeIn);
  }
  if (clip.audio.fadeOut > 0) {
    const remaining = clip.duration - localTime;
    if (remaining < clip.audio.fadeOut) {
      vol *= Math.max(0, remaining / clip.audio.fadeOut);
    }
  }
  return Math.max(0, Math.min(1.5, vol));
}

export interface TransitionStyleResult {
  opacity: number;
  translateXPercent: number;
  scale: number;
  clipPath?: string;
  blackOverlayOpacity: number;
  outgoingTranslateXPercent: number;
  outgoingOpacity: number;
}

export function evaluateSceneTransition(
  transition: TransitionConfig,
  sceneLocalTime: number,
): TransitionStyleResult {
  if (transition.type === 'none' || transition.duration <= 0 || sceneLocalTime >= transition.duration) {
    return {
      opacity: 1,
      translateXPercent: 0,
      scale: 1,
      blackOverlayOpacity: 0,
      outgoingTranslateXPercent: 0,
      outgoingOpacity: 0,
    };
  }
  const p = applyEasing(sceneLocalTime / transition.duration, 'ease-out');
  switch (transition.type) {
    case 'crossfade':
      return {
        opacity: p,
        translateXPercent: 0,
        scale: 1,
        blackOverlayOpacity: 0,
        outgoingTranslateXPercent: 0,
        outgoingOpacity: 1,
      };
    case 'fade-black':
      return {
        opacity: 1,
        translateXPercent: 0,
        scale: 1,
        blackOverlayOpacity: 1 - p,
        outgoingTranslateXPercent: 0,
        outgoingOpacity: 0,
      };
    case 'slide':
      return {
        opacity: 1,
        translateXPercent: (1 - p) * 100,
        scale: 1,
        blackOverlayOpacity: 0,
        outgoingTranslateXPercent: 0,
        outgoingOpacity: 1,
      };
    case 'push':
      return {
        opacity: 1,
        translateXPercent: (1 - p) * 100,
        scale: 1,
        blackOverlayOpacity: 0,
        outgoingTranslateXPercent: -p * 100,
        outgoingOpacity: 1,
      };
    case 'zoom':
      return {
        opacity: p,
        translateXPercent: 0,
        scale: 0.86 + 0.14 * p,
        blackOverlayOpacity: 0,
        outgoingTranslateXPercent: 0,
        outgoingOpacity: 1,
      };
    case 'wipe':
      return {
        opacity: 1,
        translateXPercent: 0,
        scale: 1,
        clipPath: `inset(0 ${(1 - p) * 100}% 0 0)`,
        blackOverlayOpacity: 0,
        outgoingTranslateXPercent: 0,
        outgoingOpacity: 1,
      };
    default:
      return {
        opacity: 1,
        translateXPercent: 0,
        scale: 1,
        blackOverlayOpacity: 0,
        outgoingTranslateXPercent: 0,
        outgoingOpacity: 0,
      };
  }
}

export function splitClipAtTime(clip: Clip, splitTime: number): [Clip, Clip] | null {
  const localSplit = roundTime(splitTime - clip.startTime);
  if (localSplit < MIN_CLIP_DURATION || clip.duration - localSplit < MIN_CLIP_DURATION) {
    return null;
  }

  const firstDuration = localSplit;
  const secondDuration = roundTime(clip.duration - localSplit);

  const firstKeyframes = clip.keyframes.filter((k) => k.time <= firstDuration);
  const secondKeyframes = clip.keyframes
    .filter((k) => k.time >= firstDuration)
    .map((k) => ({ ...k, id: createId('kf'), time: roundTime(k.time - firstDuration) }));

  const first: Clip = {
    ...clip,
    duration: firstDuration,
    trimEnd: clip.trimStart + firstDuration,
    keyframes: firstKeyframes,
  };

  const second: Clip = {
    ...clip,
    id: createId('clip'),
    name: `${clip.name} (Part 2)`,
    startTime: roundTime(splitTime),
    duration: secondDuration,
    trimStart: roundTime(clip.trimStart + firstDuration),
    keyframes: secondKeyframes,
  };

  return [first, second];
}

export function computeSnapTime(
  candidateTime: number,
  snapTargets: number[],
  thresholdSeconds: number,
): number {
  let best = Math.max(0, candidateTime);
  let bestDistance = thresholdSeconds;
  for (const target of snapTargets) {
    const dist = Math.abs(candidateTime - target);
    if (dist <= bestDistance) {
      bestDistance = dist;
      best = target;
    }
  }
  return roundTime(Math.max(0, best));
}

export function sanitizeSvgMarkup(rawSvg: string): string {
  const regexClean = (input: string) =>
    input
      .replace(/<script[\s\S]*?(?:\/>|<\/script>)/gi, '')
      .replace(/<foreignObject[\s\S]*?(?:\/>|<\/foreignObject>)/gi, '')
      .replace(/<iframe[\s\S]*?(?:\/>|<\/iframe>)/gi, '')
      .replace(/<(?:object|embed|meta|link|base)[\s\S]*?(?:\/>|<\/(?:object|embed|meta|link|base)>)/gi, '')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/(?:javascript|vbscript)\s*:/gi, '')
      .replace(/data\s*:\s*text\/html/gi, '');

  if (typeof DOMParser !== 'undefined' && typeof XMLSerializer !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(rawSvg, 'image/svg+xml');
      if (doc.querySelector('parsererror')) {
        return regexClean(rawSvg);
      }
      const forbiddenTags = new Set([
        'script',
        'foreignobject',
        'iframe',
        'object',
        'embed',
        'link',
        'meta',
        'base',
        'animate',
        'set',
      ]);
      const walk = (el: Element) => {
        for (const child of Array.from(el.children)) {
          if (forbiddenTags.has(child.localName.toLowerCase())) {
            child.remove();
          } else {
            walk(child);
          }
        }
        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase();
          const val = attr.value.replace(/[\u0000-\u0020\u00A0]+/g, '').toLowerCase();
          if (
            name.startsWith('on') ||
            ((name === 'href' || name === 'xlink:href' || name === 'src') &&
              (val.startsWith('javascript:') || val.startsWith('vbscript:') || val.startsWith('data:text/html')))
          ) {
            el.removeAttribute(attr.name);
          }
        }
      };
      if (doc.documentElement) {
        walk(doc.documentElement);
      }
      return new XMLSerializer().serializeToString(doc.documentElement);
    } catch {
      return regexClean(rawSvg);
    }
  }

  return regexClean(rawSvg);
}

export function validatePortableProject(raw: unknown): { ok: true; bundle: PortableProjectBundle } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'File does not contain a valid JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.format !== 'chalkcut-project-bundle') {
    return { ok: false, error: 'Unsupported file format. Expected a ChalkCut project bundle (.chalkcut.json).' };
  }
  if (!obj.project || typeof obj.project !== 'object') {
    return { ok: false, error: 'Missing project payload inside bundle.' };
  }
  const proj = obj.project as Record<string, unknown>;
  if (typeof proj.name !== 'string' || !Array.isArray(proj.scenes) || !Array.isArray(proj.tracks) || !Array.isArray(proj.clips)) {
    return { ok: false, error: 'Project structure is incomplete or corrupted.' };
  }
  if (!proj.settings || typeof proj.settings !== 'object') {
    return { ok: false, error: 'Missing project settings.' };
  }
  const settings = proj.settings as Record<string, unknown>;
  if (typeof settings.width !== 'number' || typeof settings.height !== 'number' || typeof settings.fps !== 'number') {
    return { ok: false, error: 'Invalid project video dimensions or frame rate.' };
  }
  return { ok: true, bundle: raw as PortableProjectBundle };
}

export interface CountdownVisualState {
  totalSec: number;
  elapsedSec: number;
  remainingSec: number;
  remainingFraction: number;
  isWarning: boolean;
  isFinished: boolean;
}

/**
 * Deterministic countdown evaluation shared identically by Remotion SVG preview,
 * WebCodecs MP4 renderer, and Canvas 2D fallback export.
 */
export function evaluateCountdownState(clip: Pick<Clip, 'startTime' | 'duration' | 'shapeStyle'>, globalTimeSec: number): CountdownVisualState {
  const meta = clip.shapeStyle?.sketchMeta;
  const totalSec = Math.max(1, meta?.timerTotalSec ?? clip.duration);
  const elapsedSec = Math.max(0, Math.min(totalSec, globalTimeSec - clip.startTime));
  const rawRemaining = Math.max(0, totalSec - elapsedSec);
  const remainingSec = rawRemaining <= 0.02 ? 0 : Math.ceil(rawRemaining);
  const remainingFraction = Math.max(0, Math.min(1, rawRemaining / totalSec));
  const warningThreshold = meta?.timerWarningSec ?? 3;
  return {
    totalSec,
    elapsedSec,
    remainingSec,
    remainingFraction,
    isWarning: remainingSec > 0 && remainingSec <= warningThreshold,
    isFinished: remainingSec === 0,
  };
}
