import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCw,
  SkipBack,
} from 'lucide-react';
import type { Clip, Project } from '../../types/project';
import {
  evaluateClipAtTime,
  evaluateSceneTransition,
  formatTimecode,
  framesToSeconds,
  getProjectDuration,
  getSceneAtTime,
  secondsToFrames,
} from '../../engine/timelineMath';
import {
  EducationalVideoComposition,
  type EducationalCompositionProps,
} from '../../remotion/EducationalVideoComposition';
import { useEditorStore } from '../../store/useEditorStore';

interface UnifiedPreviewPlayerProps {
  project: Project;
  compact?: boolean;
}

type DragAction =
  | {
      kind: 'move';
      clipId: string;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
    }
  | {
      kind: 'resize';
      clipId: string;
      startClientX: number;
      startClientY: number;
      origW: number;
      origH: number;
    }
  | {
      kind: 'rotate';
      clipId: string;
      centerScreenX: number;
      centerScreenY: number;
      startAngle: number;
      origRotation: number;
    };

export const UnifiedPreviewPlayer: React.FC<UnifiedPreviewPlayerProps> = ({
  project,
}) => {
  const playerRef = useRef<PlayerRef>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const assetUrlMap = useEditorStore((s) => s.assetUrlMap);
  const currentFrame = useEditorStore((s) => s.currentFrame);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const selectedClipIds = useEditorStore((s) => s.selectedClipIds);
  const setCurrentFrame = useEditorStore((s) => s.setCurrentFrame);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const toggleClipSelection = useEditorStore((s) => s.toggleClipSelection);
  const setSelectedClipIds = useEditorStore((s) => s.setSelectedClipIds);
  const updateClip = useEditorStore((s) => s.updateClip);
  const pushHistorySnapshot = useEditorStore((s) => s.pushHistorySnapshot);

  const [dragAction, setDragAction] = useState<DragAction | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({ width: 640, height: 360 });
  const suppressSeekSyncRef = useRef(false);
  const preDragProjectRef = useRef<Project | null>(null);
  const didDragMoveRef = useRef(false);

  // Measure available wrapper space and fit exact composition aspect ratio with zero letterboxing gap
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const recompute = () => {
      const rect = el.getBoundingClientRect();
      const availW = Math.max(200, rect.width - 8);
      const availH = Math.max(160, rect.height - 8);
      const ratio = project.settings.width / project.settings.height;
      let w = availW;
      let h = w / ratio;
      if (h > availH) {
        h = availH;
        w = h * ratio;
      }
      setStageSize({ width: Math.floor(w), height: Math.floor(h) });
    };
    recompute();
    const ro = new ResizeObserver(recompute);
    ro.observe(el);
    return () => ro.disconnect();
  }, [project.settings.width, project.settings.height]);

  const fps = project.settings.fps || 30;
  const totalDurationSec = getProjectDuration(project);
  const durationInFrames = Math.max(1, secondsToFrames(totalDurationSec, fps));
  const clampedFrame = Math.min(currentFrame, durationInFrames - 1);
  const currentSeconds = framesToSeconds(clampedFrame, fps);

  const inputProps = useMemo<EducationalCompositionProps>(
    () => ({ project, assetUrlMap }),
    [project, assetUrlMap],
  );

  // Sync Remotion Player events -> Zustand
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;

    const onFrameUpdate = (e: { detail: { frame: number } }) => {
      suppressSeekSyncRef.current = true;
      setCurrentFrame(e.detail.frame);
      requestAnimationFrame(() => {
        suppressSeekSyncRef.current = false;
      });
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onEnded = () => setIsPlaying(false);

    player.addEventListener('frameupdate', onFrameUpdate);
    player.addEventListener('play', onPlay);
    player.addEventListener('pause', onPause);
    player.addEventListener('ended', onEnded);

    return () => {
      player.removeEventListener('frameupdate', onFrameUpdate);
      player.removeEventListener('play', onPlay);
      player.removeEventListener('pause', onPause);
      player.removeEventListener('ended', onEnded);
    };
  }, [setCurrentFrame, setIsPlaying]);

  // Sync Zustand currentFrame -> Remotion Player
  useEffect(() => {
    const player = playerRef.current;
    if (!player || suppressSeekSyncRef.current) return;
    const playerFrame = player.getCurrentFrame();
    if (Math.abs(playerFrame - clampedFrame) >= 1) {
      player.seekTo(clampedFrame);
    }
  }, [clampedFrame]);

  // Sync Zustand isPlaying -> Remotion Player
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    if (isPlaying && !player.isPlaying()) {
      player.play();
    } else if (!isPlaying && player.isPlaying()) {
      player.pause();
    }
  }, [isPlaying]);

  // Interactive canvas pointer drag (move / resize / rotate)
  useEffect(() => {
    if (!dragAction) return;

    const handlePointerMove = (e: PointerEvent) => {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const scaleX = project.settings.width / rect.width;
      const scaleY = project.settings.height / rect.height;
      const clip = project.clips.find((c) => c.id === dragAction.clipId);
      if (!clip) return;
      didDragMoveRef.current = true;

      if (dragAction.kind === 'move') {
        const dx = (e.clientX - dragAction.startClientX) * scaleX;
        const dy = (e.clientY - dragAction.startClientY) * scaleY;
        updateClip(
          clip.id,
          {
            transform: {
              ...clip.transform,
              x: Math.round(dragAction.origX + dx),
              y: Math.round(dragAction.origY + dy),
            },
          },
          false,
        );
      } else if (dragAction.kind === 'resize') {
        const dx = (e.clientX - dragAction.startClientX) * scaleX * 2;
        const dy = (e.clientY - dragAction.startClientY) * scaleY * 2;
        updateClip(
          clip.id,
          {
            transform: {
              ...clip.transform,
              width: Math.max(60, Math.round(dragAction.origW + dx)),
              height: Math.max(40, Math.round(dragAction.origH + dy)),
            },
          },
          false,
        );
      } else if (dragAction.kind === 'rotate') {
        const angle =
          (Math.atan2(e.clientY - dragAction.centerScreenY, e.clientX - dragAction.centerScreenX) *
            180) /
          Math.PI;
        const delta = angle - dragAction.startAngle;
        updateClip(
          clip.id,
          {
            transform: {
              ...clip.transform,
              rotation: Math.round(dragAction.origRotation + delta),
            },
          },
          false,
        );
      }
    };

    const handlePointerUp = () => {
      if (didDragMoveRef.current && preDragProjectRef.current) {
        pushHistorySnapshot(preDragProjectRef.current);
      }
      preDragProjectRef.current = null;
      didDragMoveRef.current = false;
      setDragAction(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [dragAction, project.clips, project.settings.height, project.settings.width, pushHistorySnapshot, updateClip]);

  const activeVisualClips = useMemo(() => {
    const hiddenTracks = new Set(project.tracks.filter((t) => t.hidden).map((t) => t.id));
    return project.clips.filter(
      (c) =>
        c.type !== 'audio' &&
        !hiddenTracks.has(c.trackId) &&
        currentSeconds >= c.startTime &&
        currentSeconds < c.startTime + c.duration,
    );
  }, [project.clips, project.tracks, currentSeconds]);

  const activeScene = useMemo(
    () => getSceneAtTime(project.scenes, currentSeconds),
    [project.scenes, currentSeconds],
  );
  const transition = useMemo(
    () =>
      activeScene
        ? evaluateSceneTransition(
            activeScene.transitionIn,
            Math.max(0, currentSeconds - activeScene.startTime),
          )
        : {
            opacity: 1,
            translateXPercent: 0,
            scale: 1,
            blackOverlayOpacity: 0,
            outgoingTranslateXPercent: 0,
            outgoingOpacity: 0,
          },
    [activeScene, currentSeconds],
  );

  const startMove = (e: React.PointerEvent, clip: Clip) => {
    e.stopPropagation();
    const track = project.tracks.find((t) => t.id === clip.trackId);
    toggleClipSelection(clip.id, e.shiftKey);
    if (track?.locked) return;
    preDragProjectRef.current = project;
    didDragMoveRef.current = false;
    setDragAction({
      kind: 'move',
      clipId: clip.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: clip.transform.x,
      origY: clip.transform.y,
    });
  };

  return (
    <div className="flex h-full flex-col items-center justify-between bg-slate-100/80 p-3 sm:p-4 select-none">
      {/* Centered Responsive Stage */}
      <div ref={wrapperRef} className="flex w-full flex-1 items-center justify-center min-h-0 overflow-hidden">
        <div
          ref={stageRef}
          data-testid="video-preview-stage"
          className="relative overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm shrink-0"
          style={{
            width: stageSize.width,
            height: stageSize.height,
          }}
          onPointerDown={() => setSelectedClipIds([])}
        >
          <Player
            ref={playerRef}
            component={EducationalVideoComposition}
            inputProps={inputProps}
            durationInFrames={durationInFrames}
            initialFrame={clampedFrame}
            fps={fps}
            compositionWidth={project.settings.width}
            compositionHeight={project.settings.height}
            style={{ width: '100%', height: '100%' }}
            controls={false}
            clickToPlay={false}
            acknowledgeRemotionLicense
          />

          {/* Interactive Bounding-Box Overlay when Paused */}
          {!isPlaying && (
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                transform: `translateX(${transition.translateXPercent}%) scale(${transition.scale})`,
                transformOrigin: 'center center',
              }}
            >
              {activeVisualClips.map((clip) => {
                const ev = evaluateClipAtTime(clip, currentSeconds);
                const isSelected = selectedClipIds.includes(clip.id);
                const leftPct = ((ev.x - ev.width / 2) / project.settings.width) * 100;
                const topPct = ((ev.y - ev.height / 2) / project.settings.height) * 100;
                const widthPct = (ev.width / project.settings.width) * 100;
                const heightPct = (ev.height / project.settings.height) * 100;

                return (
                  <div
                    key={clip.id}
                    onPointerDown={(e) => startMove(e, clip)}
                    role="button"
                    tabIndex={0}
                    aria-label={`Select ${clip.name} on canvas`}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedClipIds([clip.id]);
                      }
                    }}
                    className={`pointer-events-auto absolute cursor-move transition-shadow ${
                      isSelected
                        ? 'ring-2 ring-blue-600 bg-blue-500/5'
                        : 'hover:ring-1 hover:ring-blue-400/70'
                    }`}
                    style={{
                      left: `${leftPct}%`,
                      top: `${topPct}%`,
                      width: `${widthPct}%`,
                      height: `${heightPct}%`,
                      transform: `rotate(${ev.rotation}deg) scale(${ev.scale})`,
                      transformOrigin: 'center center',
                    }}
                  >
                    {isSelected && (
                      <>
                        {/* Resize corner handle */}
                        <button
                          type="button"
                          aria-label={`Resize ${clip.name}`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            preDragProjectRef.current = project;
                            didDragMoveRef.current = false;
                            setDragAction({
                              kind: 'resize',
                              clipId: clip.id,
                              startClientX: e.clientX,
                              startClientY: e.clientY,
                              origW: clip.transform.width,
                              origH: clip.transform.height,
                            });
                          }}
                          className="absolute -bottom-2 -right-2 h-4 w-4 rounded-sm border-2 border-blue-600 bg-white cursor-nwse-resize shadow"
                        />

                        {/* Rotate top handle */}
                        <button
                          type="button"
                          aria-label={`Rotate ${clip.name}`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            const parentRect = e.currentTarget.parentElement?.getBoundingClientRect();
                            if (!parentRect) return;
                            const cx = parentRect.left + parentRect.width / 2;
                            const cy = parentRect.top + parentRect.height / 2;
                            const startAngle =
                              (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
                            preDragProjectRef.current = project;
                            didDragMoveRef.current = false;
                            setDragAction({
                              kind: 'rotate',
                              clipId: clip.id,
                              centerScreenX: cx,
                              centerScreenY: cy,
                              startAngle,
                              origRotation: clip.transform.rotation,
                            });
                          }}
                          className="absolute -top-7 left-1/2 -translate-x-1/2 inline-flex h-6 w-6 items-center justify-center rounded-full border border-blue-600 bg-white text-blue-600 shadow cursor-grab"
                        >
                          <RotateCw className="h-3 w-3" />
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Unified Transport Controls */}
      <div className="mt-3 flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setCurrentFrame(0);
            }}
            aria-label="Jump to start"
            title="Jump to start"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            <SkipBack className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setCurrentFrame(Math.max(0, clampedFrame - 1));
            }}
            aria-label="Previous frame"
            title="Step back 1 frame (,)"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setIsPlaying(!isPlaying)}
            aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
            title="Play / Pause (Space)"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-blue-600 text-white hover:bg-blue-700"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setCurrentFrame(Math.min(durationInFrames - 1, clampedFrame + 1));
            }}
            aria-label="Next frame"
            title="Step forward 1 frame (.)"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-1 items-center gap-3 min-w-[160px]">
          <input
            type="range"
            min={0}
            max={Math.max(0, durationInFrames - 1)}
            value={clampedFrame}
            onChange={(e) => {
              setIsPlaying(false);
              setCurrentFrame(Number(e.target.value));
            }}
            aria-label="Preview timeline scrub"
            className="h-2 w-full cursor-pointer accent-blue-600"
          />
        </div>

        <div className="font-mono text-xs font-medium text-slate-700 tabular-nums whitespace-nowrap">
          <span>{formatTimecode(currentSeconds, fps)}</span>
          <span className="mx-1 text-slate-400">/</span>
          <span className="text-slate-500">{formatTimecode(totalDurationSec, fps)}</span>
        </div>
      </div>
    </div>
  );
};
