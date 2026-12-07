import {
  canRenderMediaOnWeb,
  renderMediaOnWeb,
  type CanRenderMediaOnWebResult,
  type WebRendererContainer,
} from '@remotion/web-renderer';
import type { Project } from '../types/project';
import {
  evaluateClipAtTime,
  evaluateSceneTransition,
  getProjectDuration,
  getSceneAtTime,
  secondsToFrames,
} from './timelineMath';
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
export function computeProjectChapters(project: Project, maxChapterSeconds = 600): ChapterSlice[] {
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
        return {
          ...c,
          startTime: Math.round((clippedStart - batchStart) * 1000) / 1000,
          duration: Math.max(0.25, Math.round((clippedEnd - clippedStart) * 1000) / 1000),
          trimStart: Math.round((c.trimStart + extraTrim) * 1000) / 1000,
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
  }>
> {
  const {
    project,
    assetUrlMap,
    resolution,
    fps,
    container,
    maxChapterSeconds = 600,
    signal,
    onChapterProgress,
  } = params;
  const chapters = computeProjectChapters(project, maxChapterSeconds);
  const results: Array<{
    chapterIndex: number;
    label: string;
    blob: Blob;
    mimeType: string;
    extension: string;
    engineUsed: string;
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
}): Promise<{ blob: Blob; mimeType: string; extension: string; engineUsed: 'remotion-web-renderer' | 'canvas-mediarecorder-fallback' }> {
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
      console.warn('Remotion Web Renderer fallback triggered:', err);
    }
  }

  // Fallback local renderer using Canvas 2D + MediaRecorder (WebM)
  return renderViaCanvasFallback({
    project,
    assetUrlMap,
    width,
    height,
    fps,
    durationInFrames,
    signal,
    onProgress,
  });
}

async function renderViaCanvasFallback(params: {
  project: Project;
  assetUrlMap: Record<string, string>;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  signal: AbortSignal;
  onProgress: (state: ExportProgressState) => void;
}): Promise<{ blob: Blob; mimeType: string; extension: string; engineUsed: 'canvas-mediarecorder-fallback' }> {
  const { project, assetUrlMap, width, height, fps, durationInFrames, signal, onProgress } = params;

  if (typeof MediaRecorder === 'undefined') {
    throw new Error('This browser does not support WebCodecs or MediaRecorder video encoding. Please use a recent version of Chrome, Edge, or Firefox.');
  }

  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
      ? 'video/webm;codecs=vp8'
      : 'video/webm';

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas context for export.');

  // Preload images used by clips
  const loadedImages = new Map<string, HTMLImageElement>();
  for (const clip of project.clips) {
    if (clip.type === 'image') {
      const src = (clip.assetId ? assetUrlMap[clip.assetId] : undefined) || clip.inlineSourceUrl;
      if (src && !loadedImages.has(src)) {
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
      }
    }
  }

  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_500_000 });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    recorder.onerror = () => reject(new Error('MediaRecorder encoding failed.'));
  });

  recorder.start(250);
  const sx = width / project.settings.width;
  const sy = height / project.settings.height;
  const startWall = performance.now();

  for (let f = 0; f < durationInFrames; f++) {
    if (signal.aborted) {
      recorder.stop();
      throw new Error('Export cancelled by user.');
    }
    const t = f / fps;
    const scene = getSceneAtTime(project.scenes, t);
    const transition = scene
      ? evaluateSceneTransition(scene.transitionIn, Math.max(0, t - scene.startTime))
      : { opacity: 1, translateXPercent: 0, scale: 1, blackOverlayOpacity: 0 };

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

    const activeClips = project.clips
      .filter((c) => c.type !== 'audio' && t >= c.startTime && t < c.startTime + c.duration);

    for (const clip of activeClips) {
      const ev = evaluateClipAtTime(clip, t);
      ctx.save();
      ctx.globalAlpha = ev.opacity * transition.opacity;
      ctx.translate(ev.x * sx, ev.y * sy);
      ctx.rotate((ev.rotation * Math.PI) / 180);
      ctx.scale(ev.scale, ev.scale);

      const bw = ev.width * sx;
      const bh = ev.height * sy;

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
        } else {
          if (sk.fill && sk.fill !== 'transparent') {
            ctx.fillStyle = sk.fill;
            ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
          }
          if (sk.strokeWidth > 0 || sk.kind === 'sketch-box' || sk.kind === 'sketch-table' || sk.kind === 'stamp') {
            ctx.strokeStyle = sk.stroke || '#0F172A';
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
        const lines = txt.split('\n');
        const lh = ts.fontSize * sy * ts.lineHeight;
        const startY = -((lines.length - 1) * lh) / 2;
        lines.forEach((line, idx) => {
          const tx = ts.textAlign === 'left' ? -bw / 2 : ts.textAlign === 'right' ? bw / 2 : 0;
          ctx.fillText(line, tx, startY + idx * lh, bw);
        });
      }
      ctx.restore();
    }

    if (transition.blackOverlayOpacity > 0.01) {
      ctx.fillStyle = `rgba(0,0,0,${transition.blackOverlayOpacity})`;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.restore();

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

    // Pace to keep MediaRecorder timestamps accurate
    await new Promise((r) => setTimeout(r, Math.max(8, Math.round(1000 / fps / 2))));
  }

  recorder.stop();
  const blob = await stopPromise;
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
  };
}
