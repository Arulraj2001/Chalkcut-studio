import React, { useMemo } from 'react';
import {
  AbsoluteFill,
  Freeze,
  Img,
  Sequence,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { Audio, Video } from '@remotion/media';
import type { Clip, Project, Scene, TrackRole } from '../types/project';
import {
  evaluateAudioVolumeAtTime,
  evaluateClipAtTime,
  evaluateSceneTransition,
  getSceneAtTime,
  secondsToFrames,
} from '../engine/timelineMath';
import { buildTimedCaptionsForProject, getActiveCaptionAtTime } from '../engine/captionEngine';
import {
  NotebookBackdrop,
  PhotoFrameDecorations,
  SketchShapeRenderer,
} from './SketchbookLayers';

export interface EducationalCompositionProps extends Record<string, unknown> {
  project: Project;
  assetUrlMap: Record<string, string>;
}

const VISUAL_TRACK_Z_ORDER: Record<TrackRole, number> = {
  V1: 10,
  V2: 20,
  V3: 30,
  V4: 40,
  A1: 0,
  A2: 0,
  A3: 0,
};

function buildCssFilter(clip: Clip): string {
  const { blur, brightness, contrast, saturation, grayscale, shadow, shadowColor, shadowBlur } = clip.effects;
  const parts: string[] = [];
  if (blur > 0) parts.push(`blur(${blur}px)`);
  if (brightness !== 100) parts.push(`brightness(${brightness}%)`);
  if (contrast !== 100) parts.push(`contrast(${contrast}%)`);
  if (saturation !== 100) parts.push(`saturate(${saturation}%)`);
  if (grayscale > 0) parts.push(`grayscale(${grayscale}%)`);
  if (shadow) parts.push(`drop-shadow(0px 10px ${shadowBlur}px ${shadowColor})`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

const SKETCH_KINDS = new Set([
  'sketch-box',
  'sketch-circle',
  'sketch-arrow',
  'sketch-underline',
  'highlighter',
  'sticky-note',
  'sketch-table',
  'stamp',
  'concept-card',
  'badge-pill',
  'formula-card',
  'callout-banner',
  'keycap',
  'timeline-axis',
  'before-after-card',
  'cta-pill',
  'countdown-ring',
  'countdown-bar',
  'mcq-option-card',
  'scoreboard-card',
]);

function renderShapeSvg(clip: Clip, drawProgress?: number, currentTime?: number) {
  const shape = clip.shapeStyle;
  if (!shape) return null;
  if (SKETCH_KINDS.has(shape.kind)) {
    return <SketchShapeRenderer clip={clip} drawProgress={drawProgress} currentTime={currentTime} />;
  }
  const { kind, fill, stroke, strokeWidth, borderRadius } = shape;

  if (kind === 'circle') {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          borderRadius: '9999px',
          backgroundColor: fill,
          border: strokeWidth > 0 ? `${strokeWidth}px solid ${stroke}` : 'none',
          boxSizing: 'border-box',
        }}
      />
    );
  }

  if (kind === 'divider') {
    return (
      <div
        style={{
          width: '100%',
          height: Math.max(4, strokeWidth || 6),
          backgroundColor: fill,
          borderRadius: 999,
          marginTop: 'auto',
          marginBottom: 'auto',
        }}
      />
    );
  }

  if (kind === 'arrow') {
    return (
      <svg viewBox="0 0 200 60" preserveAspectRatio="none" style={{ width: '100%', height: '100%' }}>
        <line x1="8" y1="30" x2="164" y2="30" stroke={fill} strokeWidth="10" strokeLinecap="round" />
        <polygon points="154,10 194,30 154,50" fill={fill} />
      </svg>
    );
  }

  if (kind === 'callout') {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: fill,
          border: strokeWidth > 0 ? `${strokeWidth}px solid ${stroke}` : '2px solid #cbd5e1',
          borderRadius: borderRadius || 24,
          boxSizing: 'border-box',
          position: 'relative',
        }}
      />
    );
  }

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        backgroundColor: fill,
        border: strokeWidth > 0 ? `${strokeWidth}px solid ${stroke}` : 'none',
        borderRadius: kind === 'rounded-rect' ? (borderRadius || 20) : 0,
        boxSizing: 'border-box',
      }}
    />
  );
}

const VisualClipLayer: React.FC<{
  clip: Clip;
  currentTime: number;
  fps: number;
  assetUrl?: string;
  trackMuted?: boolean;
  suppressAudio?: boolean;
}> = React.memo(({ clip, currentTime, fps, assetUrl, trackMuted = false, suppressAudio = false }) => {
  const evaluated = evaluateClipAtTime(clip, currentTime);
  const { crop } = clip.transform;
  const cropClipPath =
    crop.top > 0 || crop.right > 0 || crop.bottom > 0 || crop.left > 0
      ? `inset(${crop.top}% ${crop.right}% ${crop.bottom}% ${crop.left}%)`
      : undefined;

  const filter = buildCssFilter(clip);
  const src = assetUrl || clip.inlineSourceUrl;
  const isSketch = clip.shapeStyle ? SKETCH_KINDS.has(clip.shapeStyle.kind) : false;
  const hasFrameDecor = Boolean(clip.effects.frameDecoration && clip.effects.frameDecoration !== 'none');

  const style: React.CSSProperties = {
    position: 'absolute',
    left: evaluated.x - evaluated.width / 2,
    top: evaluated.y - evaluated.height / 2,
    width: evaluated.width,
    height: evaluated.height,
    transform: `rotate(${evaluated.rotation}deg) scale(${evaluated.scale})`,
    transformOrigin: 'center center',
    opacity: evaluated.opacity,
    filter,
    clipPath: cropClipPath,
    zIndex: VISUAL_TRACK_Z_ORDER[clip.trackId] ?? 15,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxSizing: 'border-box',
    overflow: clip.type === 'text' || isSketch || hasFrameDecor ? 'visible' : 'hidden',
  };

  const innerWipeStyle: React.CSSProperties | undefined = evaluated.clipPath
    ? {
        width: '100%',
        height: '100%',
        clipPath: evaluated.clipPath,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
      }
    : undefined;

  const wrapContent = (node: React.ReactNode) =>
    innerWipeStyle ? <div style={innerWipeStyle}>{node}</div> : node;

  if (clip.type === 'text' && clip.textStyle) {
    const ts = clip.textStyle;
    let displayText = ts.text;
    if (typeof evaluated.visibleTextChars === 'number') {
      displayText = ts.text.slice(0, evaluated.visibleTextChars);
    } else if (typeof evaluated.visibleWordCount === 'number') {
      displayText = ts.text.split(/\s+/).slice(0, evaluated.visibleWordCount).join(' ');
    }

    return (
      <div style={style}>
        {wrapContent(
          <div
            style={{
              width: '100%',
              fontFamily: ts.fontFamily,
              fontSize: ts.fontSize,
              fontWeight: ts.fontWeight,
              color: ts.color,
              backgroundColor: ts.backgroundColor === 'transparent' ? 'transparent' : ts.backgroundColor,
              padding: ts.backgroundColor === 'transparent' ? 0 : `${ts.backgroundPadding}px ${ts.backgroundPadding * 1.4}px`,
              borderRadius: ts.borderRadius,
              textAlign: ts.textAlign,
              lineHeight: ts.lineHeight,
              letterSpacing: `${ts.letterSpacing}px`,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {displayText}
          </div>,
        )}
      </div>
    );
  }

  if (clip.type === 'shape' || clip.type === 'overlay') {
    return <div style={style}>{wrapContent(renderShapeSvg(clip, evaluated.drawProgress, currentTime))}</div>;
  }

  if (clip.type === 'image') {
    if (!src) {
      return (
        <div
          style={{
            ...style,
            backgroundColor: '#e2e8f0',
            borderRadius: 16,
            color: '#475569',
            fontSize: 28,
            fontFamily: '"DM Sans", sans-serif',
            fontWeight: 600,
          }}
        >
          Missing media: {clip.name}
        </div>
      );
    }
    return (
      <div style={style}>
        {wrapContent(
          <>
            <Img
              src={src}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'contain',
              }}
            />
            <PhotoFrameDecorations decoration={clip.effects.frameDecoration} />
          </>,
        )}
      </div>
    );
  }

  if (clip.type === 'video') {
    if (!src) {
      return (
        <div
          style={{
            ...style,
            backgroundColor: '#0f172a',
            color: '#cbd5e1',
            fontSize: 28,
            fontFamily: '"DM Sans", sans-serif',
            borderRadius: 12,
          }}
        >
          Video unavailable: {clip.name}
        </div>
      );
    }
    const trimBefore = secondsToFrames(clip.trimStart, fps);
    return (
      <div style={style}>
        {wrapContent(
          <>
            <Video
              src={src}
              trimBefore={trimBefore}
              objectFit="cover"
              loopVolumeCurveBehavior="extend"
              volume={(localFrame) =>
                evaluateAudioVolumeAtTime(clip, clip.startTime + localFrame / fps)
              }
              muted={Boolean(clip.audio.muted || trackMuted || suppressAudio)}
              style={{
                width: '100%',
                height: '100%',
              }}
            />
            <PhotoFrameDecorations decoration={clip.effects.frameDecoration} />
          </>,
        )}
      </div>
    );
  }

  return null;
});

VisualClipLayer.displayName = 'VisualClipLayer';

const SceneBackdrop: React.FC<{
  scene: Scene | undefined;
  defaultBg: string;
  width: number;
  height: number;
}> = ({ scene, defaultBg, width, height }) => {
  return <NotebookBackdrop scene={scene} defaultBg={defaultBg} width={width} height={height} />;
};

export const EducationalVideoComposition: React.FC<EducationalCompositionProps> = ({
  project,
  assetUrlMap,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const currentTime = frame / fps;

  const trackMap = useMemo(() => {
    const map = new Map<TrackRole, (typeof project.tracks)[number]>();
    for (const t of project.tracks) {
      map.set(t.id, t);
    }
    return map;
  }, [project.tracks]);

  const activeScene = useMemo(
    () => getSceneAtTime(project.scenes, currentTime),
    [project.scenes, currentTime],
  );

  const activeSceneIndex = activeScene
    ? project.scenes.findIndex((s) => s.id === activeScene.id)
    : -1;
  const previousScene = activeSceneIndex > 0 ? project.scenes[activeSceneIndex - 1] : undefined;

  const sceneLocalTime = activeScene ? Math.max(0, currentTime - activeScene.startTime) : 0;
  const transition = activeScene
    ? evaluateSceneTransition(activeScene.transitionIn, sceneLocalTime)
    : {
        opacity: 1,
        translateXPercent: 0,
        scale: 1,
        blackOverlayOpacity: 0,
        outgoingTranslateXPercent: 0,
        outgoingOpacity: 0,
      };

  const visibleVisualClips = useMemo(() => {
    return project.clips
      .filter((clip) => {
        if (clip.type === 'audio') return false;
        const track = trackMap.get(clip.trackId);
        if (track?.hidden) return false;
        return currentTime >= clip.startTime && currentTime < clip.startTime + clip.duration;
      })
      .sort((a, b) => (VISUAL_TRACK_Z_ORDER[a.trackId] ?? 15) - (VISUAL_TRACK_Z_ORDER[b.trackId] ?? 15));
  }, [project.clips, trackMap, currentTime]);

  const audioClips = useMemo(() => {
    return project.clips.filter((clip) => {
      if (clip.type !== 'audio') return false;
      const track = trackMap.get(clip.trackId);
      if (track?.muted || clip.audio.muted) return false;
      const url = (clip.assetId ? assetUrlMap[clip.assetId] : undefined) || clip.inlineSourceUrl;
      return Boolean(url);
    });
  }, [project.clips, trackMap, assetUrlMap]);

  const captionSettings = project.settings.captions;
  const captionCues = useMemo(
    () => (captionSettings?.enabled ? buildTimedCaptionsForProject(project) : []),
    [project, captionSettings?.enabled],
  );
  const activeCaption = captionSettings?.enabled
    ? getActiveCaptionAtTime(captionCues, currentTime)
    : null;

  const showPreviousUnderlay =
    Boolean(previousScene) &&
    activeScene !== undefined &&
    activeScene.transitionIn.type !== 'none' &&
    sceneLocalTime < activeScene.transitionIn.duration &&
    transition.outgoingOpacity > 0.01;

  const previousFreezeTime = useMemo(() => {
    if (!previousScene) return 0;
    const end = previousScene.startTime + previousScene.duration;
    return Math.max(previousScene.startTime, end - Math.max(0.01, 1 / fps));
  }, [previousScene, fps]);

  const previousVisualClips = useMemo(() => {
    if (!showPreviousUnderlay || !previousScene) return [];
    return project.clips
      .filter((clip) => {
        if (clip.type === 'audio') return false;
        const track = trackMap.get(clip.trackId);
        if (track?.hidden) return false;
        return previousFreezeTime >= clip.startTime && previousFreezeTime < clip.startTime + clip.duration;
      })
      .sort((a, b) => (VISUAL_TRACK_Z_ORDER[a.trackId] ?? 15) - (VISUAL_TRACK_Z_ORDER[b.trackId] ?? 15));
  }, [showPreviousUnderlay, previousScene, project.clips, trackMap, previousFreezeTime]);

  return (
    <AbsoluteFill style={{ backgroundColor: project.settings.backgroundColor || '#ffffff', overflow: 'hidden' }}>
      {showPreviousUnderlay && previousScene && (
        <AbsoluteFill
          style={{
            opacity: transition.outgoingOpacity,
            transform: `translateX(${transition.outgoingTranslateXPercent}%)`,
          }}
        >
          <SceneBackdrop
            scene={previousScene}
            defaultBg={project.settings.backgroundColor}
            width={width}
            height={height}
          />
          <Freeze frame={Math.max(0, secondsToFrames(previousFreezeTime, fps))}>
            {previousVisualClips.map((clip) => {
              const url = clip.assetId ? assetUrlMap[clip.assetId] : undefined;
              const startFrame = secondsToFrames(clip.startTime, fps);
              const durationFrames = Math.max(1, secondsToFrames(clip.duration, fps));
              if (clip.type === 'video') {
                return (
                  <Sequence key={`prev-${clip.id}`} from={startFrame} durationInFrames={durationFrames} layout="none">
                    <VisualClipLayer
                      clip={clip}
                      currentTime={previousFreezeTime}
                      fps={fps}
                      assetUrl={url}
                      suppressAudio
                    />
                  </Sequence>
                );
              }
              return (
                <VisualClipLayer
                  key={`prev-${clip.id}`}
                  clip={clip}
                  currentTime={previousFreezeTime}
                  fps={fps}
                  assetUrl={url}
                  suppressAudio
                />
              );
            })}
          </Freeze>
        </AbsoluteFill>
      )}

      <AbsoluteFill
        style={{
          opacity: transition.opacity,
          transform: `translateX(${transition.translateXPercent}%) scale(${transition.scale})`,
          clipPath: transition.clipPath,
        }}
      >
        <SceneBackdrop
          scene={activeScene}
          defaultBg={project.settings.backgroundColor}
          width={width}
          height={height}
        />

        {visibleVisualClips.map((clip) => {
          const url = clip.assetId ? assetUrlMap[clip.assetId] : undefined;
          const trackMuted = Boolean(trackMap.get(clip.trackId)?.muted);
          const startFrame = secondsToFrames(clip.startTime, fps);
          const durationFrames = Math.max(1, secondsToFrames(clip.duration, fps));
          if (clip.type === 'video') {
            return (
              <Sequence key={clip.id} from={startFrame} durationInFrames={durationFrames} layout="none">
                <VisualClipLayer
                  clip={clip}
                  currentTime={currentTime}
                  fps={fps}
                  assetUrl={url}
                  trackMuted={trackMuted}
                />
              </Sequence>
            );
          }
          return (
            <VisualClipLayer
              key={clip.id}
              clip={clip}
              currentTime={currentTime}
              fps={fps}
              assetUrl={url}
              trackMuted={trackMuted}
            />
          );
        })}
      </AbsoluteFill>

      {transition.blackOverlayOpacity > 0.005 && (
        <AbsoluteFill
          style={{
            backgroundColor: '#000000',
            opacity: transition.blackOverlayOpacity,
            pointerEvents: 'none',
          }}
        />
      )}

      {activeCaption && captionSettings?.enabled && (() => {
        const isTop = captionSettings.position === 'top';
        const sizeScale =
          captionSettings.fontSize === 'sm' ? 0.85 : captionSettings.fontSize === 'lg' ? 1.2 : 1;
        const capFontSize = Math.max(18, Math.round(Math.min(width, height) * 0.03 * sizeScale));
        const isHighlight = captionSettings.style === 'highlight';
        const isBar = captionSettings.style === 'subtitle-bar';
        return (
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              ...(isTop ? { top: isBar ? 0 : '3.5%' } : { bottom: isBar ? 0 : '3.8%' }),
              display: 'flex',
              justifyContent: 'center',
              paddingLeft: isBar ? 0 : '6%',
              paddingRight: isBar ? 0 : '6%',
              zIndex: 80,
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                width: isBar ? '100%' : 'auto',
                maxWidth: isBar ? '100%' : '82%',
                textAlign: 'center',
                padding: isBar ? '12px 32px' : '10px 22px',
                borderRadius: isBar ? 0 : 14,
                backgroundColor: isHighlight
                  ? '#FEF08A'
                  : isBar
                    ? 'rgba(15, 23, 42, 0.88)'
                    : 'rgba(15, 23, 42, 0.82)',
                border: isHighlight ? '2px solid #CA8A04' : 'none',
                boxShadow: '0 6px 20px rgba(15, 23, 42, 0.25)',
                color: isHighlight ? '#0F172A' : '#FFFFFF',
                fontFamily: '"Noto Sans Tamil", "Noto Sans Devanagari", "DM Sans", sans-serif',
                fontSize: capFontSize,
                fontWeight: isHighlight ? 700 : 600,
                lineHeight: 1.32,
              }}
            >
              {activeCaption.text}
            </div>
          </div>
        );
      })()}

      {audioClips.map((clip) => {
        const src = (clip.assetId ? assetUrlMap[clip.assetId] : undefined) || clip.inlineSourceUrl;
        if (!src) return null;
        const fromFrame = secondsToFrames(clip.startTime, fps);
        const durationFrames = Math.max(1, secondsToFrames(clip.duration, fps));
        const trimBefore = secondsToFrames(clip.trimStart, fps);
        return (
          <Sequence key={clip.id} from={fromFrame} durationInFrames={durationFrames}>
            <Audio
              src={src}
              trimBefore={trimBefore}
              loop={clip.audio.loop}
              loopVolumeCurveBehavior="extend"
              volume={(localFrame) =>
                evaluateAudioVolumeAtTime(clip, clip.startTime + localFrame / fps)
              }
            />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
