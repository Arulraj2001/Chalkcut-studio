import {
  canRenderMediaOnWeb,
  renderMediaOnWeb,
  type CanRenderMediaOnWebResult,
  type WebRendererContainer,
} from '@remotion/web-renderer';
import type { Project } from '../types/project';
import {
  evaluateAudioVolumeAtTime,
  evaluateClipAtTime,
  evaluateCountdownState,
  evaluateSceneTransition,
  getProjectDuration,
  getSceneAtTime,
  secondsToFrames,
} from './timelineMath';
import { buildTimedCaptionsForProject, getActiveCaptionAtTime } from './captionEngine';
import {
  EducationalVideoComposition,
  type EducationalCompositionProps,
} from '../remotion/EducationalVideoComposition';

export type ExportResolution = '1080p' | '720p';
export type ExportContainer = 'mp4' | 'webm';

export interface ExportCapabilities {
  mp4: CanRenderMediaOnWebResult;
  webm: CanRenderMediaOnWebResult;
  webCodecsAvailable: boolean;
  mediaRecorderWebmFallback: boolean;
}

export interface ExportProgressState {
  phase: 'checking' | 'rendering' | 'encoding' | 'done' | 'cancelled' | 'error';
  progress: number; // 0..1
  encodedFrames: number;
  totalFrames: number;
  estimatedMsRemaining: number | null;
  engineUsed: 'remotion-web-renderer' | 'canvas-mediarecorder-fallback';
  message: string;
}

export interface ChapterSlice {
  index: number;
  label: string;
  startTime: number;
  endTime: number;
  duration: number;
  projectSlice: Project;
}

/**
 * Splits a long project along exact scene boundaries into safe chapter slices
 * (default <= 10 minutes each) so browser WebCodecs rendering stays well below RAM limits.
 */
export function computeProjectChapters(
  project: Project,
  maxChapterSeconds = 600,
  assetDurationById?: Record<string, number>,
): ChapterSlice[] {
  if (project.scenes.length === 0) {
    const dur = getProjectDuration(project);
    return [{ index: 0, label: 'Part 1', startTime: 0, endTime: dur, duration: dur, projectSlice: project }];
  }

  const chapters: ChapterSlice[] = [];
  let batchScenes: Project['scenes'] = [];
  let batchStart = project.scenes[0].startTime;
  let batchDur = 0;

  const flushBatch = () => {
    if (batchScenes.length === 0) return;
    const batchEnd = batchStart + batchDur;
    const sceneIdSet = new Set(batchScenes.map((s) => s.id));
    const shiftedScenes = batchScenes.map((s, idx) => ({
      ...s,
      order: idx,
      startTime: Math.round((s.startTime - batchStart) * 1000) / 1000,
    }));
    const shiftedClips = project.clips
      .filter((c) => {
        if (c.sceneId && sceneIdSet.has(c.sceneId)) return true;
        const cEnd = c.startTime + c.duration;
        return c.startTime < batchEnd - 0.01 && cEnd > batchStart + 0.01;
      })
      .map((c) => {
        const clippedStart = Math.max(batchStart, c.startTime);
        const clippedEnd = Math.min(batchEnd, c.startTime + c.duration);
        const extraTrim = clippedStart - c.startTime;
        let nextTrim = Math.round((c.trimStart + extraTrim) * 1000) / 1000;
        const srcDur = c.assetId ? assetDurationById?.[c.assetId] : undefined;
        if (c.audio?.loop && srcDur && srcDur > 0.05) {
          nextTrim = Math.round((nextTrim % srcDur) * 1000) / 1000;
        }
        return {
          ...c,
          startTime: Math.round((clippedStart - batchStart) * 1000) / 1000,
          duration: Math.max(0.25, Math.round((clippedEnd - clippedStart) * 1000) / 1000),
          trimStart: nextTrim,
        };
      });

    chapters.push({
      index: chapters.length,
      label: `Part ${chapters.length + 1}: ${shiftedScenes[0].title}`,
      startTime: batchStart,
      endTime: batchEnd,
      duration: Math.round(batchDur * 1000) / 1000,
      projectSlice: {
        ...project,
        scenes: shiftedScenes,
        clips: shiftedClips,
      },
    });
  };

  for (const scene of project.scenes) {
    if (batchScenes.length > 0 && batchDur + scene.duration > maxChapterSeconds) {
      flushBatch();
      batchScenes = [];
      batchStart = scene.startTime;
      batchDur = 0;
    }
    batchScenes.push(scene);
    batchDur += scene.duration;
  }
  flushBatch();

  return chapters;
}

export async function renderProjectChaptersInBrowser(params: {
  project: Project;
  assetUrlMap: Record<string, string>;
  assetDurationById?: Record<string, number>;
  resolution: ExportResolution;
  fps: number;
  container: ExportContainer;
  maxChapterSeconds?: number;
  signal: AbortSignal;
  onChapterProgress: (info: {
    chapterIndex: number;
    chapterCount: number;
    chapterLabel: string;
    state: ExportProgressState;
  }) => void;
}): Promise<
  Array<{
    chapterIndex: number;
    label: string;
    blob: Blob;
    mimeType: string;
    extension: string;
    engineUsed: string;
    fallbackReason?: string;
  }>
> {
  const {
    project,
    assetUrlMap,
    assetDurationById,
    resolution,
    fps,
    container,
    maxChapterSeconds = 600,
    signal,
    onChapterProgress,
  } = params;
  const chapters = computeProjectChapters(project, maxChapterSeconds, assetDurationById);
  const results: Array<{
    chapterIndex: number;
    label: string;
    blob: Blob;
    mimeType: string;
    extension: string;
    engineUsed: string;
    fallbackReason?: string;
  }> = [];

  for (const ch of chapters) {
    if (signal.aborted) {
      throw new Error('Export cancelled by user.');
    }
    const res = await renderProjectInBrowser({
      project: ch.projectSlice,
      assetUrlMap,
      resolution,
      fps,
      container,
      signal,
      onProgress: (state) =>
        onChapterProgress({
          chapterIndex: ch.index,
          chapterCount: chapters.length,
          chapterLabel: ch.label,
          state,
        }),
    });
    results.push({
      chapterIndex: ch.index,
      label: ch.label,
      ...res,
    });
  }

  return results;
}

export function computeExportDimensions(project: Project, target: ExportResolution): { width: number; height: number } {
  const aspect = project.settings.aspectRatio;
  if (target === '720p') {
    if (aspect === '9:16') return { width: 720, height: 1280 };
    if (aspect === '1:1') return { width: 720, height: 720 };
    return { width: 1280, height: 720 };
  }
  if (aspect === '9:16') return { width: 1080, height: 1920 };
  if (aspect === '1:1') return { width: 1080, height: 1080 };
  return { width: 1920, height: 1080 };
}

export async function checkExportCapabilities(
  project: Project,
  resolution: ExportResolution,
): Promise<ExportCapabilities> {
  const { width, height } = computeExportDimensions(project, resolution);
  const webCodecsAvailable =
    typeof window !== 'undefined' &&
    typeof (window as unknown as { VideoEncoder?: unknown }).VideoEncoder === 'function';

  const safeCheck = async (container: WebRendererContainer): Promise<CanRenderMediaOnWebResult> => {
    try {
      return await canRenderMediaOnWeb({
        width,
        height,
        container,
      });
    } catch (err) {
      return {
        canRender: false,
        issues: [
          {
            type: 'webcodecs-unavailable',
            message: err instanceof Error ? err.message : 'Browser WebCodecs capability probe failed.',
            severity: 'error',
          },
        ],
        resolvedVideoCodec: null,
        resolvedAudioCodec: null,
        resolvedOutputTarget: 'arraybuffer',
      };
    }
  };

  const [mp4, webm] = await Promise.all([safeCheck('mp4'), safeCheck('webm')]);
  const mediaRecorderWebmFallback =
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    (MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ||
      MediaRecorder.isTypeSupported('video/webm;codecs=vp8') ||
      MediaRecorder.isTypeSupported('video/webm'));

  return {
    mp4,
    webm,
    webCodecsAvailable,
    mediaRecorderWebmFallback,
  };
}

/**
 * Primary Export Path: Remotion Web Renderer (`renderMediaOnWeb`) using WebCodecs + Mediabunny.
 * Renders the exact same `EducationalVideoComposition` component used in Preview.
 * If the user's browser fails WebCodecs encoding (e.g., headless software environment without H.264/VP8 encoder),
 * falls back cleanly to a local Canvas + MediaRecorder WebM encoder so a genuine video Blob is produced.
 */
export async function renderProjectInBrowser(params: {
  project: Project;
  assetUrlMap: Record<string, string>;
  resolution: ExportResolution;
  fps: number;
  container: ExportContainer;
  signal: AbortSignal;
  onProgress: (state: ExportProgressState) => void;
}): Promise<{
  blob: Blob;
  mimeType: string;
  extension: string;
  engineUsed: 'remotion-web-renderer' | 'canvas-mediarecorder-fallback';
  fallbackReason?: string;
}> {
  const { project, assetUrlMap, resolution, fps, container, signal, onProgress } = params;
  const durationSeconds = getProjectDuration(project);
  const durationInFrames = Math.max(1, secondsToFrames(durationSeconds, fps));
  const { width, height } = computeExportDimensions(project, resolution);

  // Scale project coordinates cleanly if exporting at 720p vs 1080p
  const scaleRatio = width / project.settings.width;

  onProgress({
    phase: 'checking',
    progress: 0.02,
    encodedFrames: 0,
    totalFrames: durationInFrames,
    estimatedMsRemaining: null,
    engineUsed: 'remotion-web-renderer',
    message: `Checking browser ${container.toUpperCase()} encoder support...`,
  });

  const cap = await canRenderMediaOnWeb({
    width: project.settings.width,
    height: project.settings.height,
    scale: scaleRatio,
    container,
  });

  let fallbackReason: string | undefined;

  if (cap.canRender) {
    try {
      onProgress({
        phase: 'rendering',
        progress: 0.05,
        encodedFrames: 0,
        totalFrames: durationInFrames,
        estimatedMsRemaining: null,
        engineUsed: 'remotion-web-renderer',
        message: `Rendering ${durationInFrames} frames locally via Remotion Web Renderer...`,
      });

      const compositionProps: EducationalCompositionProps = {
        project,
        assetUrlMap,
      };

      const result = await renderMediaOnWeb({
        composition: {
          id: 'chalkcut-educational-video',
          component: EducationalVideoComposition,
          durationInFrames,
          fps,
          width: project.settings.width,
          height: project.settings.height,
          defaultProps: compositionProps,
          calculateMetadata: null,
        },
        inputProps: compositionProps,
        container,
        scale: scaleRatio,
        videoBitrate: resolution === '1080p' ? 'high' : 'medium',
        pageResponsiveness: 'medium',
        licenseKey: 'free-license',
        signal,
        onProgress: ({ encodedFrames, progress, renderEstimatedTime }) => {
          onProgress({
            phase: progress >= 0.99 ? 'encoding' : 'rendering',
            progress,
            encodedFrames,
            totalFrames: durationInFrames,
            estimatedMsRemaining: Number.isFinite(renderEstimatedTime) ? renderEstimatedTime : null,
            engineUsed: 'remotion-web-renderer',
            message: `Encoding frame ${encodedFrames} of ${durationInFrames} (${Math.round(progress * 100)}%)...`,
          });
        },
      });

      const blob = await result.getBlob();
      if (blob.size === 0) {
        throw new Error('Rendered video blob was empty.');
      }

      onProgress({
        phase: 'done',
        progress: 1,
        encodedFrames: durationInFrames,
        totalFrames: durationInFrames,
        estimatedMsRemaining: 0,
        engineUsed: 'remotion-web-renderer',
        message: 'Video rendered locally and ready to download.',
      });

      return {
        blob,
        mimeType: container === 'mp4' ? 'video/mp4' : 'video/webm',
        extension: container,
        engineUsed: 'remotion-web-renderer',
      };
    } catch (err) {
      if (signal.aborted) {
        throw new Error('Export cancelled by user.');
      }
      // If Remotion Web Renderer fails on a browser WebCodecs quirk, fall back to Canvas MediaRecorder WebM
      fallbackReason = err instanceof Error ? err.message : 'Remotion Web Renderer failed.';
      console.warn('Remotion Web Renderer fallback triggered:', err);
    }
  } else {
    fallbackReason =
      cap.issues.map((i) => i.message).filter(Boolean).join('; ') ||
      `Browser WebCodecs unavailable for ${container.toUpperCase()}.`;
  }

  // Fallback local renderer using Canvas 2D + WebAudio + MediaRecorder (WebM)
  return renderViaCanvasFallback({
    project,
    assetUrlMap,
    width,
    height,
    fps,
    durationSeconds,
    durationInFrames,
    fallbackReason,
    signal,
    onProgress,
  });
}

const FALLBACK_TRACK_Z_ORDER: Record<string, number> = { V1: 10, V2: 20, V3: 30, V4: 40 };

async function buildFallbackMixedAudioBuffer(
  project: Project,
  assetUrlMap: Record<string, string>,
  durationSeconds: number,
): Promise<AudioBuffer | null> {
  if (typeof OfflineAudioContext === 'undefined') return null;
  const trackMap = new Map(project.tracks.map((t) => [t.id, t]));
  const playable = project.clips.filter((clip) => {
    if (clip.type !== 'audio' && clip.type !== 'video') return false;
    const track = trackMap.get(clip.trackId);
    if (track?.muted || clip.audio.muted) return false;
    const src = (clip.assetId ? assetUrlMap[clip.assetId] : undefined) || clip.inlineSourceUrl;
    return Boolean(src);
  });
  if (playable.length === 0) return null;

  const sampleRate = 48000;
  const totalSamples = Math.max(sampleRate, Math.ceil(durationSeconds * sampleRate));
  const offline = new OfflineAudioContext(2, totalSamples, sampleRate);
  let scheduled = 0;

  for (const clip of playable) {
    const src = (clip.assetId ? assetUrlMap[clip.assetId] : undefined) || clip.inlineSourceUrl;
    if (!src) continue;
    try {
      const resp = await fetch(src);
      const arr = await resp.arrayBuffer();
      const decoded = await offline.decodeAudioData(arr);
      const gain = offline.createGain();
      const steps = Math.max(2, Math.ceil(clip.duration * 10));
      for (let i = 0; i <= steps; i++) {
        const dt = Math.min(clip.duration, (clip.duration * i) / steps);
        const v = Math.max(0, Math.min(1.5, evaluateAudioVolumeAtTime(clip, clip.startTime + dt)));
        if (i === 0) {
          gain.gain.setValueAtTime(v, clip.startTime);
        } else {
          gain.gain.linearRampToValueAtTime(v, clip.startTime + dt);
        }
      }
      gain.connect(offline.destination);

      const source = offline.createBufferSource();
      source.buffer = decoded;
      if (clip.audio.loop && decoded.duration > 0.05) {
        source.loop = true;
        source.loopStart = 0;
        source.loopEnd = decoded.duration;
      }
      source.connect(gain);
      const offset = decoded.duration > 0.05 ? clip.trimStart % decoded.duration : 0;
      source.start(clip.startTime, offset, clip.duration);
      scheduled++;
    } catch {
      // Skip clips without audio tracks (e.g. silent video or undecodable media)
    }
  }

  if (scheduled === 0) return null;
  return await offline.startRendering();
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  txt: string,
  x: number,
  centerY: number,
  maxWidth: number,
  lineHeight: number,
) {
  const rawLines = txt.split('\n');
  const wrapped: string[] = [];
  for (const rawLine of rawLines) {
    const words = rawLine.split(/\s+/);
    let current = '';
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width > maxWidth && current) {
        wrapped.push(current);
        current = w;
      } else {
        current = test;
      }
    }
    wrapped.push(current);
  }
  const startY = centerY - ((wrapped.length - 1) * lineHeight) / 2;
  wrapped.forEach((line, idx) => {
    ctx.fillText(line, x, startY + idx * lineHeight);
  });
}

async function renderViaCanvasFallback(params: {
  project: Project;
  assetUrlMap: Record<string, string>;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  durationInFrames: number;
  fallbackReason?: string;
  signal: AbortSignal;
  onProgress: (state: ExportProgressState) => void;
}): Promise<{
  blob: Blob;
  mimeType: string;
  extension: string;
  engineUsed: 'canvas-mediarecorder-fallback';
  fallbackReason?: string;
}> {
  const {
    project,
    assetUrlMap,
    width,
    height,
    fps,
    durationSeconds,
    durationInFrames,
    fallbackReason,
    signal,
    onProgress,
  } = params;

  if (typeof MediaRecorder === 'undefined') {
    throw new Error('This browser does not support WebCodecs or MediaRecorder video encoding. Please use a recent version of Chrome, Edge, or Firefox.');
  }

  const mixedAudio = await buildFallbackMixedAudioBuffer(project, assetUrlMap, durationSeconds);

  const hasAudio = Boolean(mixedAudio);
  const mimeCandidates = hasAudio
    ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? 'video/webm';

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas context for export.');

  // Preload images and videos used by clips
  const loadedImages = new Map<string, HTMLImageElement>();
  const loadedVideos = new Map<string, HTMLVideoElement>();
  for (const clip of project.clips) {
    const src = (clip.assetId ? assetUrlMap[clip.assetId] : undefined) || clip.inlineSourceUrl;
    if (!src) continue;
    if (clip.type === 'image' && !loadedImages.has(src)) {
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.crossOrigin = 'anonymous';
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Image load failed'));
          el.src = src;
        });
        loadedImages.set(src, img);
      } catch {
        // Ignore missing asset
      }
    } else if (clip.type === 'video' && !loadedVideos.has(src)) {
      try {
        const vid = await new Promise<HTMLVideoElement>((resolve, reject) => {
          const v = document.createElement('video');
          v.muted = true;
          v.playsInline = true;
          v.preload = 'auto';
          v.crossOrigin = 'anonymous';
          v.onloadeddata = () => resolve(v);
          v.onerror = () => reject(new Error('Video load failed'));
          v.src = src;
        });
        loadedVideos.set(src, vid);
      } catch {
        // Ignore video decode failure
      }
    }
  }

  const canvasStream = canvas.captureStream(fps);
  let audioCtx: AudioContext | null = null;
  let combinedStream: MediaStream = canvasStream;
  if (mixedAudio && typeof AudioContext !== 'undefined') {
    audioCtx = new AudioContext({ sampleRate: mixedAudio.sampleRate });
    const dest = audioCtx.createMediaStreamDestination();
    const srcNode = audioCtx.createBufferSource();
    srcNode.buffer = mixedAudio;
    srcNode.connect(dest);
    srcNode.start();
    combinedStream = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...dest.stream.getAudioTracks(),
    ]);
  }

  const recorder = new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond: 4_500_000 });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    recorder.onerror = () => reject(new Error('MediaRecorder encoding failed.'));
  });

  recorder.start(250);
  const trackMap = new Map(project.tracks.map((t) => [t.id, t]));
  const sx = width / project.settings.width;
  const sy = height / project.settings.height;
  const capSettings = project.settings.captions;
  const captionCues = capSettings?.enabled ? buildTimedCaptionsForProject(project) : [];
  const startWall = performance.now();

  for (let f = 0; f < durationInFrames; f++) {
    if (signal.aborted) {
      recorder.stop();
      await audioCtx?.close().catch(() => undefined);
      throw new Error('Export cancelled by user.');
    }
    const t = f / fps;
    const scene = getSceneAtTime(project.scenes, t);
    const transition = scene
      ? evaluateSceneTransition(scene.transitionIn, Math.max(0, t - scene.startTime))
      : {
          opacity: 1,
          translateXPercent: 0,
          scale: 1,
          blackOverlayOpacity: 0,
          outgoingTranslateXPercent: 0,
          outgoingOpacity: 0,
        };

    ctx.save();
    const theme = scene?.paperTheme ?? 'clean';
    const bgHex =
      scene?.backgroundColor && scene.backgroundColor !== '#FFFFFF'
        ? scene.backgroundColor
        : theme !== 'clean'
          ? '#FAF6EB'
          : project.settings.backgroundColor || '#ffffff';
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, width, height);

    if (theme !== 'clean') {
      const isSpiral = theme === 'spiral-lined' || theme === 'spiral-dotgrid';
      if (theme === 'spiral-dotgrid') {
        ctx.fillStyle = '#C7C0B0';
        const step = Math.max(18, Math.round(34 * sx));
        for (let gx = step / 2; gx < width; gx += step) {
          for (let gy = step / 2; gy < height; gy += step) {
            ctx.beginPath();
            ctx.arc(gx, gy, Math.max(1, 1.5 * sx), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else {
        ctx.strokeStyle = 'rgba(203, 213, 225, 0.65)';
        ctx.lineWidth = Math.max(1, 1.4 * sy);
        const lineStep = Math.max(24, Math.round(48 * sy));
        for (let gy = lineStep; gy < height; gy += lineStep) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(width, gy);
          ctx.stroke();
        }
      }
      if (isSpiral) {
        const marginX = Math.round(width * 0.145);
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.75)';
        ctx.lineWidth = Math.max(1.5, width * 0.0018);
        ctx.beginPath();
        ctx.moveTo(marginX, 0);
        ctx.lineTo(marginX, height);
        ctx.stroke();
      }
    }

    ctx.globalAlpha = transition.opacity;
    if (transition.translateXPercent !== 0 || transition.scale !== 1) {
      ctx.translate(width / 2 + (transition.translateXPercent / 100) * width, height / 2);
      ctx.scale(transition.scale, transition.scale);
      ctx.translate(-width / 2, -height / 2);
    }

    const activeClips = project.clips
      .filter((c) => {
        if (c.type === 'audio') return false;
        if (trackMap.get(c.trackId)?.hidden) return false;
        return t >= c.startTime && t < c.startTime + c.duration;
      })
      .sort((a, b) => (FALLBACK_TRACK_Z_ORDER[a.trackId] ?? 15) - (FALLBACK_TRACK_Z_ORDER[b.trackId] ?? 15));

    for (const clip of activeClips) {
      const ev = evaluateClipAtTime(clip, t);
      ctx.save();
      ctx.globalAlpha = ev.opacity * transition.opacity;
      ctx.translate(ev.x * sx, ev.y * sy);
      ctx.rotate((ev.rotation * Math.PI) / 180);
      ctx.scale(ev.scale, ev.scale);

      const bw = ev.width * sx;
      const bh = ev.height * sy;
      const { crop } = clip.transform;
      if (crop.top > 0 || crop.right > 0 || crop.bottom > 0 || crop.left > 0) {
        ctx.beginPath();
        ctx.rect(
          -bw / 2 + (bw * crop.left) / 100,
          -bh / 2 + (bh * crop.top) / 100,
          bw * (1 - (crop.left + crop.right) / 100),
          bh * (1 - (crop.top + crop.bottom) / 100),
        );
        ctx.clip();
      }

      if ((clip.type === 'shape' || clip.type === 'overlay') && clip.shapeStyle) {
        const sk = clip.shapeStyle;
        if (sk.kind === 'circle' || sk.kind === 'sketch-circle') {
          ctx.beginPath();
          ctx.ellipse(0, 0, bw / 2, bh / 2, 0, 0, Math.PI * 2);
          if (sk.fill && sk.fill !== 'transparent') {
            ctx.fillStyle = sk.fill;
            ctx.fill();
          }
          if (sk.strokeWidth > 0 || sk.kind === 'sketch-circle') {
            ctx.strokeStyle = sk.stroke || '#DC2626';
            ctx.lineWidth = Math.max(2, (sk.strokeWidth || 4) * sx);
            ctx.stroke();
          }
        } else if (sk.kind === 'highlighter') {
          ctx.globalAlpha *= 0.7;
          ctx.fillStyle = sk.fill || '#FEF08A';
          ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
        } else if (sk.kind === 'sketch-arrow' || sk.kind === 'arrow') {
          ctx.strokeStyle = sk.stroke || sk.fill || '#DC2626';
          ctx.lineWidth = Math.max(2, (sk.strokeWidth || 4) * sx);
          ctx.beginPath();
          ctx.moveTo(-bw * 0.4, 0);
          ctx.lineTo(bw * 0.35, 0);
          ctx.lineTo(bw * 0.2, -bh * 0.22);
          ctx.moveTo(bw * 0.35, 0);
          ctx.lineTo(bw * 0.2, bh * 0.22);
          ctx.stroke();
        } else if (sk.kind === 'countdown-ring') {
          const ts = evaluateCountdownState(clip, t);
          const rad = Math.max(12, Math.min(bw, bh) * 0.39);
          const col = ts.isFinished
            ? '#16A34A'
            : ts.isWarning
              ? '#DC2626'
              : sk.sketchMeta?.accentColor || sk.stroke || '#2563EB';
          ctx.beginPath();
          ctx.arc(0, 0, rad, 0, Math.PI * 2);
          ctx.fillStyle = sk.fill && sk.fill !== 'transparent' ? sk.fill : '#FFFFFF';
          ctx.fill();
          ctx.strokeStyle = '#E2E8F0';
          ctx.lineWidth = Math.max(4, Math.min(bw, bh) * 0.085);
          ctx.stroke();

          if (ts.remainingFraction > 0.005) {
            ctx.beginPath();
            ctx.arc(0, 0, rad, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ts.remainingFraction);
            ctx.strokeStyle = col;
            ctx.lineWidth = Math.max(4, Math.min(bw, bh) * 0.095);
            ctx.lineCap = 'round';
            ctx.stroke();
          }

          ctx.fillStyle = col;
          ctx.font = `800 ${Math.max(14, Math.round(Math.min(bw, bh) * (ts.isFinished ? 0.16 : 0.31)))}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(ts.isFinished ? sk.sketchMeta?.timerCompleteLabel || 'TIME UP' : `${ts.remainingSec}s`, 0, 0);
        } else if (sk.kind === 'countdown-bar') {
          const ts = evaluateCountdownState(clip, t);
          const col = ts.isFinished
            ? '#16A34A'
            : ts.isWarning
              ? '#DC2626'
              : sk.sketchMeta?.accentColor || sk.stroke || '#2563EB';
          ctx.beginPath();
          ctx.roundRect(-bw / 2, -bh / 2, bw, bh, bh / 2);
          ctx.fillStyle = sk.fill && sk.fill !== 'transparent' ? sk.fill : '#E2E8F0';
          ctx.fill();
          const fillW = Math.max(0, (bw - 8) * ts.remainingFraction);
          if (fillW > 2) {
            ctx.beginPath();
            ctx.roundRect(-bw / 2 + 4, -bh / 2 + 4, fillW, Math.max(4, bh - 8), bh / 2);
            ctx.fillStyle = col;
            ctx.fill();
          }
          ctx.fillStyle = ts.remainingFraction > 0.85 ? '#FFFFFF' : '#0F172A';
          ctx.font = `800 ${Math.max(12, Math.round(bh * 0.48))}px monospace`;
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          ctx.fillText(ts.isFinished ? sk.sketchMeta?.timerCompleteLabel || 'ANSWER!' : `${ts.remainingSec}s`, bw / 2 - 14 * sx, 0);
        } else if (sk.kind === 'mcq-option-card') {
          const optState = sk.sketchMeta?.optionState ?? 'neutral';
          const letter = sk.sketchMeta?.optionLetter ?? 'A';
          const cardBg =
            optState === 'correct'
              ? '#DCFCE7'
              : optState === 'incorrect'
                ? '#FEE2E2'
                : optState === 'dimmed'
                  ? '#F8FAFC'
                  : sk.fill && sk.fill !== 'transparent'
                    ? sk.fill
                    : '#FFFFFF';
          const borderCol =
            optState === 'correct'
              ? '#16A34A'
              : optState === 'incorrect'
                ? '#EF4444'
                : sk.stroke || '#CBD5E1';
          if (optState === 'dimmed') ctx.globalAlpha *= 0.56;
          ctx.beginPath();
          ctx.roundRect(-bw / 2, -bh / 2, bw, bh, (sk.borderRadius || 16) * sx);
          ctx.fillStyle = cardBg;
          ctx.fill();
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = Math.max(2, (optState === 'correct' ? 4 : sk.strokeWidth || 2) * sx);
          ctx.stroke();

          const pillSize = Math.max(28, Math.round(bh * 0.58));
          ctx.beginPath();
          ctx.roundRect(-bw / 2 + 12 * sx, -pillSize / 2, pillSize * 1.15, pillSize, 10 * sx);
          ctx.fillStyle = optState === 'correct' ? '#16A34A' : optState === 'incorrect' ? '#DC2626' : (sk.sketchMeta?.accentColor || '#1D4ED8');
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `800 ${Math.max(12, Math.round(bh * 0.34))}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(optState === 'correct' ? `${letter} ✓` : letter, -bw / 2 + 12 * sx + (pillSize * 1.15) / 2, 0);
        } else if (sk.kind === 'scoreboard-card') {
          const score = sk.sketchMeta?.scoreSummary;
          ctx.beginPath();
          ctx.roundRect(-bw / 2, -bh / 2, bw, bh, (sk.borderRadius || 18) * sx);
          ctx.fillStyle = sk.fill && sk.fill !== 'transparent' ? sk.fill : '#0F172A';
          ctx.fill();
          ctx.strokeStyle = sk.sketchMeta?.accentColor || sk.stroke || '#FACC15';
          ctx.lineWidth = Math.max(2, 3 * sx);
          ctx.stroke();
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `700 ${Math.max(12, Math.round(bh * 0.30))}px sans-serif`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(
            score?.questionIndex
              ? `Q${score.questionIndex}/${score.totalQuestions}`
              : `${score?.totalQuestions ?? 0} ${score?.totalQuestions === 1 ? 'Question' : 'Questions'}`,
            -bw / 2 + 16 * sx,
            0,
          );
          ctx.fillStyle = '#FACC15';
          ctx.textAlign = 'right';
          ctx.fillText(`+${score?.pointsPerCorrect ?? 1} / ${score?.negativeMark ? `-${score.negativeMark}` : 'No Neg'} · Max ${score?.maxScore ?? 0}`, bw / 2 - 16 * sx, 0);
        } else if (sk.kind === 'badge-pill' || sk.kind === 'keycap' || sk.kind === 'cta-pill') {
          const rx = sk.kind === 'badge-pill' ? Math.min(bw, bh) / 2 : sk.kind === 'cta-pill' ? Math.min(24 * sx, bh * 0.38) : 10 * sx;
          ctx.beginPath();
          ctx.roundRect(-bw / 2, -bh / 2, bw, bh, rx);
          const defaultBg =
            sk.kind === 'keycap' ? '#FFFFFF' : sk.kind === 'cta-pill' ? '#DC2626' : '#DBEAFE';
          ctx.fillStyle = sk.fill && sk.fill !== 'transparent' ? sk.fill : defaultBg;
          ctx.fill();
          ctx.strokeStyle = sk.stroke || '#1E3A8A';
          ctx.lineWidth = Math.max(2, (sk.strokeWidth || 2.5) * sx);
          ctx.stroke();
          if (sk.sketchMeta?.badgeText) {
            ctx.fillStyle =
              sk.kind === 'keycap'
                ? '#0F172A'
                : sk.sketchMeta?.accentColor
                  ? sk.sketchMeta.accentColor
                  : sk.kind === 'cta-pill' && (sk.fill || '').toUpperCase() === '#DC2626'
                    ? '#FFFFFF'
                    : (sk.stroke || '#1E3A8A');
            ctx.font = `800 ${Math.max(12, Math.round(bh * (sk.kind === 'cta-pill' ? 0.34 : 0.42)))}px sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(sk.sketchMeta.badgeText, 0, 0, bw * 0.9);
          }
        } else if (sk.kind === 'timeline-axis') {
          const accent = sk.sketchMeta?.accentColor || sk.stroke || '#9A3412';
          ctx.strokeStyle = accent;
          ctx.lineWidth = Math.max(3, 5 * sx);
          ctx.beginPath();
          ctx.moveTo(-bw * 0.46, 0);
          ctx.lineTo(bw * 0.46, 0);
          ctx.stroke();
          const evs = sk.sketchMeta?.timelineEvents ?? [];
          evs.forEach((ev, idx) => {
            const x = evs.length === 1 ? 0 : -bw * 0.36 + (bw * 0.72 * idx) / (evs.length - 1);
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(x, 0, Math.max(6, 10 * sx), 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = accent;
            ctx.font = `700 ${Math.max(11, Math.round(16 * sy))}px sans-serif`;
            ctx.textAlign = 'center';
            ctx.fillText(ev.year, x, idx % 2 === 0 ? 22 * sy : -16 * sy, 100 * sx);
          });
        } else {
          if (sk.fill && sk.fill !== 'transparent') {
            ctx.fillStyle = sk.fill;
            ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
          }
          if (
            sk.strokeWidth > 0 ||
            sk.kind === 'sketch-box' ||
            sk.kind === 'sketch-table' ||
            sk.kind === 'stamp' ||
            sk.kind === 'concept-card' ||
            sk.kind === 'formula-card' ||
            sk.kind === 'callout-banner' ||
            sk.kind === 'before-after-card'
          ) {
            ctx.strokeStyle = sk.sketchMeta?.accentColor || sk.stroke || '#0F172A';
            ctx.lineWidth = Math.max(2, (sk.strokeWidth || 3) * sx);
            ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
          }
          if (sk.kind === 'stamp') {
            ctx.fillStyle = sk.stroke || '#15803D';
            ctx.font = `800 ${Math.max(14, Math.round(bh * 0.4))}px sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(sk.sketchMeta?.stampText ?? 'KEY FACT!', 0, 0, bw * 0.9);
          }
        }
      } else if (clip.type === 'image') {
        const src = (clip.assetId ? assetUrlMap[clip.assetId] : undefined) || clip.inlineSourceUrl;
        const img = src ? loadedImages.get(src) : undefined;
        if (img) {
          ctx.drawImage(img, -bw / 2, -bh / 2, bw, bh);
        }
      } else if (clip.type === 'video') {
        const src = (clip.assetId ? assetUrlMap[clip.assetId] : undefined) || clip.inlineSourceUrl;
        const vid = src ? loadedVideos.get(src) : undefined;
        if (vid && vid.readyState >= 2) {
          const targetVidTime = Math.max(0, t - clip.startTime + clip.trimStart);
          if (Math.abs(vid.currentTime - targetVidTime) > 0.08) {
            vid.currentTime = targetVidTime;
          }
          ctx.drawImage(vid, -bw / 2, -bh / 2, bw, bh);
        }
      } else if (clip.type === 'text' && clip.textStyle) {
        const ts = clip.textStyle;
        if (ts.backgroundColor !== 'transparent') {
          ctx.fillStyle = ts.backgroundColor;
          ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
        }
        ctx.fillStyle = ts.color;
        ctx.font = `${ts.fontWeight} ${Math.round(ts.fontSize * sy)}px ${ts.fontFamily}`;
        ctx.textAlign = ts.textAlign;
        ctx.textBaseline = 'middle';
        let txt = ts.text;
        if (typeof ev.visibleTextChars === 'number') txt = txt.slice(0, ev.visibleTextChars);
        if (typeof ev.visibleWordCount === 'number') txt = txt.split(/\s+/).slice(0, ev.visibleWordCount).join(' ');
        const lh = ts.fontSize * sy * ts.lineHeight;
        const tx = ts.textAlign === 'left' ? -bw / 2 : ts.textAlign === 'right' ? bw / 2 : 0;
        drawWrappedText(ctx, txt, tx, 0, bw, lh);
      }
      ctx.restore();
    }

    if (transition.blackOverlayOpacity > 0.01) {
      ctx.fillStyle = `rgba(0,0,0,${transition.blackOverlayOpacity})`;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.restore();

    if (capSettings?.enabled && captionCues.length > 0) {
      const cap = getActiveCaptionAtTime(captionCues, t);
      if (cap) {
        const sizeScale = capSettings.fontSize === 'sm' ? 0.85 : capSettings.fontSize === 'lg' ? 1.2 : 1;
        const capFs = Math.max(16, Math.round(Math.min(width, height) * 0.03 * sizeScale));
        const isHighlight = capSettings.style === 'highlight';
        const isBar = capSettings.style === 'subtitle-bar';
        const isTop = capSettings.position === 'top';
        ctx.save();
        ctx.font = `${isHighlight ? 700 : 600} ${capFs}px "Noto Sans Tamil", "Noto Sans Devanagari", "DM Sans", sans-serif`;
        const maxBoxW = isBar ? width : width * 0.82;
        const metrics = ctx.measureText(cap.text);
        const boxW = isBar ? width : Math.min(maxBoxW, Math.max(width * 0.25, metrics.width + 44 * sx));
        const boxH = capFs * 1.8;
        const boxX = width / 2 - boxW / 2;
        const boxY = isTop ? (isBar ? 0 : height * 0.035) : (isBar ? height - boxH : height * 0.962 - boxH);
        ctx.fillStyle = isHighlight ? '#FEF08A' : 'rgba(15, 23, 42, 0.85)';
        ctx.beginPath();
        ctx.roundRect(boxX, boxY, boxW, boxH, isBar ? 0 : 12 * sx);
        ctx.fill();
        if (isHighlight) {
          ctx.strokeStyle = '#CA8A04';
          ctx.lineWidth = Math.max(1.5, 2 * sx);
          ctx.stroke();
        }
        ctx.fillStyle = isHighlight ? '#0F172A' : '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cap.text, width / 2, boxY + boxH / 2, boxW - 28 * sx);
        ctx.restore();
      }
    }

    if (f % 3 === 0 || f === durationInFrames - 1) {
      const elapsed = performance.now() - startWall;
      const frac = (f + 1) / durationInFrames;
      const estRemain = frac > 0.05 ? (elapsed / frac) * (1 - frac) : null;
      onProgress({
        phase: 'rendering',
        progress: frac,
        encodedFrames: f + 1,
        totalFrames: durationInFrames,
        estimatedMsRemaining: estRemain,
        engineUsed: 'canvas-mediarecorder-fallback',
        message: `Fallback WebM render: frame ${f + 1} of ${durationInFrames} (${Math.round(frac * 100)}%)...`,
      });
    }

    // Pace to wall-clock FPS so captured video & WebAudio stream stay synchronized
    const targetWallMs = ((f + 1) * 1000) / fps;
    const waitMs = Math.max(4, Math.round(startWall + targetWallMs - performance.now()));
    await new Promise((r) => setTimeout(r, waitMs));
  }

  recorder.stop();
  const blob = await stopPromise;
  await audioCtx?.close().catch(() => undefined);
  if (blob.size === 0) {
    throw new Error('Fallback WebM video export produced an empty file.');
  }

  onProgress({
    phase: 'done',
    progress: 1,
    encodedFrames: durationInFrames,
    totalFrames: durationInFrames,
    estimatedMsRemaining: 0,
    engineUsed: 'canvas-mediarecorder-fallback',
    message: 'WebM video rendered locally and ready to download.',
  });

  return {
    blob,
    mimeType,
    extension: 'webm',
    engineUsed: 'canvas-mediarecorder-fallback',
    fallbackReason,
  };
}
