import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Lock,
  Magnet,
  Mic,
  Scissors,
  Shapes,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { Clip, Project, Track, TrackRole } from '../../types/project';
import {
  computeSnapTime,
  framesToSeconds,
  getProjectDuration,
  MIN_CLIP_DURATION,
  roundTime,
} from '../../engine/timelineMath';
import { useEditorStore } from '../../store/useEditorStore';
import { UnifiedPreviewPlayer } from '../preview/UnifiedPreviewPlayer';
import { PropertiesInspector } from '../inspector/PropertiesInspector';
import { MediaLibraryPanel } from '../media/MediaLibraryPanel';
import { AudioAndTtsPanel } from '../audio/AudioAndTtsPanel';

interface AdvancedTimelineEditorProps {
  project: Project;
}

type ClipDragState =
  | {
      kind: 'move';
      clipId: string;
      startClientX: number;
      origStartTime: number;
      origTrackId: TrackRole;
    }
  | {
      kind: 'trim-left';
      clipId: string;
      startClientX: number;
      origStartTime: number;
      origDuration: number;
      origTrimStart: number;
    }
  | {
      kind: 'trim-right';
      clipId: string;
      startClientX: number;
      origDuration: number;
    };

const CLIP_COLORS: Record<Clip['type'], string> = {
  video: 'bg-indigo-100 border-indigo-400 text-indigo-950',
  image: 'bg-sky-100 border-sky-400 text-sky-950',
  text: 'bg-blue-100 border-blue-500 text-blue-950',
  shape: 'bg-violet-100 border-violet-400 text-violet-950',
  overlay: 'bg-amber-100 border-amber-400 text-amber-950',
  audio: 'bg-emerald-100 border-emerald-500 text-emerald-950',
};

const TRACK_HEADER_WIDTH = 148;
const SUB_LANE_HEIGHT = 30;
const TRACK_PADDING_Y = 6;

const WAVEFORM_BARS = 36;
const waveformCache = new Map<string, number[]>();

async function extractAudioWaveformPeaks(src: string): Promise<number[] | null> {
  if (waveformCache.has(src)) return waveformCache.get(src)!;
  if (typeof AudioContext === 'undefined') return null;
  try {
    const resp = await fetch(src);
    const buf = await resp.arrayBuffer();
    const ctx = new AudioContext();
    try {
      const decoded = await ctx.decodeAudioData(buf);
      const ch = decoded.getChannelData(0);
      const step = Math.max(1, Math.floor(ch.length / WAVEFORM_BARS));
      const peaks: number[] = [];
      let maxAmp = 0.001;
      for (let i = 0; i < WAVEFORM_BARS; i++) {
        const start = i * step;
        const end = Math.min(ch.length, start + step);
        let peak = 0;
        for (let j = start; j < end; j++) {
          const abs = Math.abs(ch[j]);
          if (abs > peak) peak = abs;
        }
        peaks.push(peak);
        if (peak > maxAmp) maxAmp = peak;
      }
      const norm = peaks.map((p) => Math.max(0.12, Math.min(1, p / maxAmp)));
      waveformCache.set(src, norm);
      return norm;
    } finally {
      await ctx.close().catch(() => undefined);
    }
  } catch {
    return null;
  }
}

function assignClipLanes(clips: Clip[]): { laneById: Map<string, number>; laneCount: number } {
  const sorted = [...clips].sort((a, b) => a.startTime - b.startTime || b.duration - a.duration);
  const laneEnds: number[] = [];
  const laneById = new Map<string, number>();

  for (const clip of sorted) {
    let assigned = -1;
    for (let i = 0; i < laneEnds.length; i++) {
      if (clip.startTime >= laneEnds[i] - 0.01) {
        assigned = i;
        laneEnds[i] = clip.startTime + clip.duration;
        break;
      }
    }
    if (assigned === -1) {
      assigned = laneEnds.length;
      laneEnds.push(clip.startTime + clip.duration);
    }
    laneById.set(clip.id, assigned);
  }

  return { laneById, laneCount: Math.max(1, laneEnds.length) };
}

export const AdvancedTimelineEditor: React.FC<AdvancedTimelineEditorProps> = ({ project }) => {
  const assets = useEditorStore((s) => s.assets);
  const assetUrlMap = useEditorStore((s) => s.assetUrlMap);
  const currentFrame = useEditorStore((s) => s.currentFrame);
  const selectedClipIds = useEditorStore((s) => s.selectedClipIds);
  const timelineZoom = useEditorStore((s) => s.timelineZoom);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);

  const setSelectedClipIds = useEditorStore((s) => s.setSelectedClipIds);
  const toggleClipSelection = useEditorStore((s) => s.toggleClipSelection);
  const seekToSeconds = useEditorStore((s) => s.seekToSeconds);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const setTimelineZoom = useEditorStore((s) => s.setTimelineZoom);
  const setSnapEnabled = useEditorStore((s) => s.setSnapEnabled);
  const moveOrResizeClip = useEditorStore((s) => s.moveOrResizeClip);
  const pushHistorySnapshot = useEditorStore((s) => s.pushHistorySnapshot);
  const splitSelectedClipAtPlayhead = useEditorStore((s) => s.splitSelectedClipAtPlayhead);
  const duplicateSelectedClips = useEditorStore((s) => s.duplicateSelectedClips);
  const deleteSelectedClips = useEditorStore((s) => s.deleteSelectedClips);
  const toggleTrackMute = useEditorStore((s) => s.toggleTrackMute);
  const toggleTrackLock = useEditorStore((s) => s.toggleTrackLock);
  const toggleTrackVisibility = useEditorStore((s) => s.toggleTrackVisibility);
  const addAssetAsClip = useEditorStore((s) => s.addAssetAsClip);
  const addTextToActiveScene = useEditorStore((s) => s.addTextToActiveScene);
  const addShapeToActiveScene = useEditorStore((s) => s.addShapeToActiveScene);

  const [leftTab, setLeftTab] = useState<'media' | 'elements' | 'audio'>('media');
  const [mobileDockTab, setMobileDockTab] = useState<'timeline' | 'library' | 'inspector'>('timeline');
  const [waveformMap, setWaveformMap] = useState<Record<string, number[]>>({});
  const [dragState, setDragState] = useState<ClipDragState | null>(null);
  const [scrubbing, setScrubbing] = useState(false);

  useEffect(() => {
    let active = true;
    const audioSources = project.clips
      .filter((c) => c.type === 'audio')
      .map((c) => (c.assetId ? assetUrlMap[c.assetId] : undefined) || c.inlineSourceUrl)
      .filter((u): u is string => Boolean(u));

    for (const src of audioSources) {
      if (waveformCache.has(src)) {
        const cached = waveformCache.get(src)!;
        setWaveformMap((prev) => (prev[src] ? prev : { ...prev, [src]: cached }));
        continue;
      }
      void extractAudioWaveformPeaks(src).then((peaks) => {
        if (active && peaks) {
          setWaveformMap((prev) => (prev[src] ? prev : { ...prev, [src]: peaks }));
        }
      });
    }
    return () => {
      active = false;
    };
  }, [project.clips, assetUrlMap]);

  const tracksScrollRef = useRef<HTMLDivElement>(null);
  const preDragProjectRef = useRef<Project | null>(null);
  const didDragMoveRef = useRef(false);

  const fps = project.settings.fps || 30;
  const totalDuration = Math.max(10, getProjectDuration(project) + 4);
  const timelineWidthPx = Math.ceil(totalDuration * timelineZoom);
  const playheadSec = framesToSeconds(currentFrame, fps);
  const playheadPx = playheadSec * timelineZoom;

  const snapTargets = useMemo(() => {
    const targets = new Set<number>([0, playheadSec]);
    for (const s of project.scenes) {
      targets.add(s.startTime);
      targets.add(roundTime(s.startTime + s.duration));
    }
    for (const c of project.clips) {
      if (dragState && c.id === dragState.clipId) continue;
      targets.add(c.startTime);
      targets.add(roundTime(c.startTime + c.duration));
    }
    return Array.from(targets);
  }, [project.scenes, project.clips, playheadSec, dragState]);

  const snapThresholdSec = 10 / timelineZoom; // ~10px magnetic snap

  // Handle clip drag / trim pointer events
  useEffect(() => {
    if (!dragState) return;

    const onMove = (e: PointerEvent) => {
      const dxSec = (e.clientX - dragState.startClientX) / timelineZoom;
      const clip = project.clips.find((c) => c.id === dragState.clipId);
      if (!clip) return;
      didDragMoveRef.current = true;

      if (dragState.kind === 'move') {
        let nextStart = Math.max(0, dragState.origStartTime + dxSec);
        if (snapEnabled) {
          nextStart = computeSnapTime(nextStart, snapTargets, snapThresholdSec);
        }
        // Check vertical track reassignment
        const trackEl = document
          .elementsFromPoint(e.clientX, e.clientY)
          .find((el) => el.getAttribute('data-track-id'));
        const hoveredTrackId = trackEl?.getAttribute('data-track-id') as TrackRole | undefined;
        let nextTrackId = clip.trackId;
        if (hoveredTrackId) {
          const targetTrack = project.tracks.find((t) => t.id === hoveredTrackId);
          const isAudio = clip.type === 'audio';
          if (targetTrack && !targetTrack.locked && ((isAudio && targetTrack.kind === 'audio') || (!isAudio && targetTrack.kind === 'video'))) {
            nextTrackId = hoveredTrackId;
          }
        }
        moveOrResizeClip(clip.id, { startTime: roundTime(nextStart), trackId: nextTrackId }, false);
      } else if (dragState.kind === 'trim-right') {
        let nextEnd = dragState.origDuration + dxSec + clip.startTime;
        if (snapEnabled) {
          nextEnd = computeSnapTime(nextEnd, snapTargets, snapThresholdSec);
        }
        const nextDur = Math.max(MIN_CLIP_DURATION, roundTime(nextEnd - clip.startTime));
        moveOrResizeClip(clip.id, { duration: nextDur }, false);
      } else if (dragState.kind === 'trim-left') {
        const maxShift = dragState.origDuration - MIN_CLIP_DURATION;
        const clampedShift = Math.max(-dragState.origStartTime, Math.min(maxShift, dxSec));
        let nextStart = roundTime(dragState.origStartTime + clampedShift);
        if (snapEnabled) {
          nextStart = computeSnapTime(nextStart, snapTargets, snapThresholdSec);
        }
        const actualShift = nextStart - dragState.origStartTime;
        const nextDur = Math.max(MIN_CLIP_DURATION, roundTime(dragState.origDuration - actualShift));
        const nextTrim = Math.max(0, roundTime(dragState.origTrimStart + actualShift));
        moveOrResizeClip(clip.id, { startTime: nextStart, duration: nextDur, trimStart: nextTrim }, false);
      }
    };

    const onUp = () => {
      if (didDragMoveRef.current && preDragProjectRef.current) {
        pushHistorySnapshot(preDragProjectRef.current);
      }
      preDragProjectRef.current = null;
      didDragMoveRef.current = false;
      setDragState(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragState, moveOrResizeClip, project.clips, project.tracks, pushHistorySnapshot, snapEnabled, snapTargets, snapThresholdSec, timelineZoom]);

  // Ruler scrubbing
  const seekFromClientX = (clientX: number) => {
    const scroller = tracksScrollRef.current;
    if (!scroller) return;
    const rect = scroller.getBoundingClientRect();
    const xInside = clientX - rect.left + scroller.scrollLeft - TRACK_HEADER_WIDTH;
    const sec = Math.max(0, xInside / timelineZoom);
    setIsPlaying(false);
    seekToSeconds(sec);
  };

  useEffect(() => {
    if (!scrubbing) return;
    const onMove = (e: PointerEvent) => seekFromClientX(e.clientX);
    const onUp = () => setScrubbing(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  });

  const handleTrackDrop = (e: React.DragEvent, track: Track) => {
    e.preventDefault();
    if (track.locked) return;
    const assetId = e.dataTransfer.getData('application/x-chalkcut-asset');
    if (!assetId) return;
    const asset = assets.find((a) => a.id === assetId);
    if (!asset) return;

    const isAudioAsset = asset.type === 'audio';
    if ((isAudioAsset && track.kind !== 'audio') || (!isAudioAsset && track.kind !== 'video')) {
      return;
    }

    const scroller = tracksScrollRef.current;
    let dropSec = playheadSec;
    if (scroller) {
      const rect = scroller.getBoundingClientRect();
      const x = e.clientX - rect.left + scroller.scrollLeft - TRACK_HEADER_WIDTH;
      dropSec = Math.max(0, roundTime(x / timelineZoom));
      if (snapEnabled) {
        dropSec = computeSnapTime(dropSec, snapTargets, snapThresholdSec);
      }
    }
    addAssetAsClip(asset, { trackId: track.id, startTime: dropSec });
  };

  // Ruler ticks
  const tickStep = timelineZoom >= 120 ? 1 : timelineZoom >= 60 ? 2 : 5;
  const ticks: number[] = [];
  for (let s = 0; s <= Math.ceil(totalDuration); s += tickStep) {
    ticks.push(s);
  }

  return (
    <div className="flex flex-1 flex-col min-h-0 overflow-hidden bg-white">
      {/* Top Workspace Split: Left Media/Audio — Center Remotion Preview — Right Inspector */}
      <div className="flex flex-1 min-h-0 overflow-hidden border-b border-slate-200">
        {/* Left Panel */}
        <aside className="hidden md:flex w-[270px] shrink-0 flex-col border-r border-slate-200 bg-white overflow-hidden">
          <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50/70">
            {(
              [
                ['media', 'Media', ImageIcon],
                ['elements', 'Elements', Shapes],
                ['audio', 'Audio', Mic],
              ] as const
            ).map(([k, label, Icon]) => (
              <button
                key={k}
                type="button"
                onClick={() => setLeftTab(k)}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 border-b-2 text-xs font-semibold ${
                  leftTab === k
                    ? 'border-blue-600 bg-white text-blue-700'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-3">
            {leftTab === 'media' && <MediaLibraryPanel />}
            {leftTab === 'elements' && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700">Quick Insert at Playhead</p>
                <button
                  type="button"
                  onClick={() => addTextToActiveScene('Overlay Caption', playheadSec)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-left text-xs font-semibold text-slate-800 hover:border-blue-500"
                >
                  + Add Text Clip (V3)
                </button>
                <button
                  type="button"
                  onClick={() => addShapeToActiveScene('callout', '#FEF3C7', playheadSec)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-left text-xs font-semibold text-slate-800 hover:border-blue-500"
                >
                  + Add Callout Shape (V2)
                </button>
                <button
                  type="button"
                  onClick={() => addShapeToActiveScene('arrow', '#2563EB', playheadSec)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-left text-xs font-semibold text-slate-800 hover:border-blue-500"
                >
                  + Add Pointer Arrow (V2)
                </button>
                <div className="pt-2 border-t border-slate-200 space-y-1.5">
                  <p className="text-[11px] font-semibold text-slate-600">Welcome &amp; YouTube CTAs (V4)</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        addShapeToActiveScene('cta-pill', '#EEF2FF', playheadSec, {
                          ctaKind: 'welcome',
                          label: 'WELCOME LEARNERS!',
                        })
                      }
                      className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-indigo-800 hover:border-indigo-500"
                    >
                      + Welcome
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        addShapeToActiveScene('cta-pill', '#EFF6FF', playheadSec, {
                          ctaKind: 'like',
                          label: 'LIKE THIS LESSON',
                        })
                      }
                      className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-blue-700 hover:border-blue-500"
                    >
                      + Like
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        addShapeToActiveScene('cta-pill', '#DC2626', playheadSec, {
                          ctaKind: 'subscribe',
                          label: 'SUBSCRIBE',
                        })
                      }
                      className="min-h-[36px] rounded-lg border border-red-200 bg-red-50 px-2 text-xs font-semibold text-red-700 hover:border-red-500"
                    >
                      + Subscribe
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        addShapeToActiveScene('cta-pill', '#FFFBEB', playheadSec, {
                          ctaKind: 'comment',
                          label: 'COMMENT BELOW',
                        })
                      }
                      className="min-h-[36px] rounded-lg border border-amber-200 bg-amber-50 px-2 text-xs font-semibold text-amber-800 hover:border-amber-500"
                    >
                      + Comment
                    </button>
                  </div>
                </div>
              </div>
            )}
            {leftTab === 'audio' && <AudioAndTtsPanel />}
          </div>
        </aside>

        {/* Center Preview */}
        <section className="flex-1 min-w-0 overflow-hidden">
          <UnifiedPreviewPlayer project={project} compact />
        </section>

        {/* Right Inspector */}
        <aside className="hidden lg:block w-[300px] shrink-0 border-l border-slate-200 bg-white overflow-hidden">
          <PropertiesInspector project={project} />
        </aside>
      </div>

      {/* Mobile / Tablet Panel Switcher (<1024px) */}
      <div className="flex lg:hidden items-center gap-1 border-b border-slate-200 bg-slate-100 px-3 py-1.5">
        {(
          [
            ['timeline', 'Timeline'],
            ['library', 'Media & Audio'],
            ['inspector', 'Properties'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setMobileDockTab(k)}
            className={`min-h-[32px] flex-1 rounded-md px-2 text-xs font-semibold transition-colors ${
              mobileDockTab === k ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Bottom Multitrack Timeline Dock (or Mobile/Tablet Panel Drawer) */}
      <section
        aria-label="Multitrack timeline editor"
        data-testid="multitrack-timeline"
        className="flex h-[320px] sm:h-[355px] shrink-0 flex-col bg-slate-50"
      >
        {mobileDockTab !== 'timeline' && (
          <div className="lg:hidden flex-1 overflow-y-auto bg-white p-3">
            {mobileDockTab === 'inspector' ? (
              <PropertiesInspector project={project} />
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50 rounded-t-lg">
                  {(
                    [
                      ['media', 'Media'],
                      ['elements', 'Elements'],
                      ['audio', 'Audio'],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setLeftTab(k)}
                      className={`min-h-[36px] text-xs font-semibold border-b-2 ${
                        leftTab === k ? 'border-blue-600 text-blue-700 bg-white' : 'border-transparent text-slate-600'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {leftTab === 'media' && <MediaLibraryPanel />}
                {leftTab === 'audio' && <AudioAndTtsPanel />}
                {leftTab === 'elements' && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => addTextToActiveScene('Overlay Caption', playheadSec)}
                      className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-left text-xs font-semibold text-slate-800"
                    >
                      + Add Text Clip (V3)
                    </button>
                    <button
                      type="button"
                      onClick={() => addShapeToActiveScene('callout', '#FEF3C7', playheadSec)}
                      className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-left text-xs font-semibold text-slate-800"
                    >
                      + Add Callout Shape (V2)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        addShapeToActiveScene('cta-pill', '#DC2626', playheadSec, {
                          ctaKind: 'subscribe',
                          label: 'SUBSCRIBE',
                        })
                      }
                      className="w-full min-h-[40px] rounded-lg border border-red-200 bg-red-50 px-3 text-left text-xs font-semibold text-red-700"
                    >
                      + Add Subscribe + Bell CTA (V4)
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        <div className={`${mobileDockTab !== 'timeline' ? 'hidden lg:flex' : 'flex'} flex-1 min-h-0 flex-col`}>
        {/* Timeline Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-1.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={splitSelectedClipAtPlayhead}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Scissors className="h-3.5 w-3.5 text-blue-600" />
              <span>Split</span>
            </button>
            <button
              type="button"
              onClick={duplicateSelectedClips}
              disabled={selectedClipIds.length === 0}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Duplicate</span>
            </button>
            <button
              type="button"
              onClick={deleteSelectedClips}
              disabled={selectedClipIds.length === 0}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete</span>
            </button>

            <span className="mx-1 h-4 w-px bg-slate-200" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setSnapEnabled(!snapEnabled)}
              aria-pressed={snapEnabled}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition-colors ${
                snapEnabled
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              <Magnet className="h-3.5 w-3.5" />
              <span>Snap {snapEnabled ? 'On' : 'Off'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden sm:inline text-[11px] text-slate-500">
              Drag media from library onto tracks · Shift+Click to multi-select
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setTimelineZoom(timelineZoom - 20)}
                aria-label="Zoom out timeline"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <input
                type="range"
                min={30}
                max={240}
                step={10}
                value={timelineZoom}
                onChange={(e) => setTimelineZoom(Number(e.target.value))}
                aria-label="Timeline zoom level"
                className="w-20 accent-blue-600"
              />
              <button
                type="button"
                onClick={() => setTimelineZoom(timelineZoom + 20)}
                aria-label="Zoom in timeline"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Multitrack Grid */}
        <div ref={tracksScrollRef} className="relative flex-1 overflow-auto">
          <div style={{ width: TRACK_HEADER_WIDTH + timelineWidthPx + 40 }} className="relative min-h-full">
            {/* Sticky Time Ruler + Scene Markers */}
            <div className="sticky top-0 z-20 flex h-9 border-b border-slate-200 bg-slate-100">
              <div
                style={{ width: TRACK_HEADER_WIDTH }}
                className="sticky left-0 z-30 flex shrink-0 items-center justify-between border-r border-slate-200 bg-slate-100 px-3 text-[11px] font-bold text-slate-600"
              >
                <span>Tracks</span>
                <span className="font-mono tabular-nums text-slate-500">{fps} fps</span>
              </div>

              <div
                onPointerDown={(e) => {
                  setScrubbing(true);
                  seekFromClientX(e.clientX);
                }}
                className="relative flex-1 cursor-ew-resize select-none"
              >
                {/* Scene spans on ruler */}
                {project.scenes.map((scene, idx) => (
                  <div
                    key={scene.id}
                    style={{
                      left: scene.startTime * timelineZoom,
                      width: scene.duration * timelineZoom,
                    }}
                    className={`absolute top-0 bottom-0 border-r border-slate-300 px-1.5 pt-0.5 text-[10px] font-semibold truncate ${
                      idx % 2 === 0 ? 'bg-blue-50/50 text-blue-800' : 'bg-slate-200/40 text-slate-700'
                    }`}
                  >
                    S{idx + 1}: {scene.title}
                  </div>
                ))}

                {/* Time ticks */}
                {ticks.map((sec) => (
                  <div
                    key={sec}
                    style={{ left: sec * timelineZoom }}
                    className="pointer-events-none absolute bottom-0 flex flex-col items-start"
                  >
                    <span className="pl-1 font-mono text-[10px] text-slate-500 tabular-nums">
                      {sec}s
                    </span>
                    <div className="h-2 w-px bg-slate-400" />
                  </div>
                ))}
              </div>
            </div>

            {/* Track Rows */}
            <div
              className="relative"
              onPointerDown={(e) => {
                if (e.target === e.currentTarget) setSelectedClipIds([]);
              }}
            >
              {project.tracks.map((track) => {
                const trackClips = project.clips.filter((c) => c.trackId === track.id);
                const { laneById, laneCount } = assignClipLanes(trackClips);
                const rowHeight = Math.max(42, laneCount * SUB_LANE_HEIGHT + TRACK_PADDING_Y * 2);
                return (
                  <div
                    key={track.id}
                    style={{ height: rowHeight }}
                    className="flex border-b border-slate-200 bg-white"
                  >
                    {/* Sticky Track Header */}
                    <div
                      style={{ width: TRACK_HEADER_WIDTH }}
                      className="sticky left-0 z-20 flex shrink-0 items-center justify-between border-r border-slate-200 bg-slate-50 px-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 leading-none">{track.label}</p>
                        <p className="mt-0.5 truncate text-[10px] text-slate-500">{track.subtitle}</p>
                      </div>
                      <div className="flex items-center gap-0.5">
                        {track.kind === 'video' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleTrackVisibility(track.id)}
                              aria-label={`${track.hidden ? 'Show' : 'Hide'} track ${track.id}`}
                              className={`inline-flex h-7 w-7 items-center justify-center rounded hover:bg-slate-200 ${
                                track.hidden ? 'text-slate-400' : 'text-slate-700'
                              }`}
                            >
                              {track.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            </button>
                            {track.id === 'V1' && (
                              <button
                                type="button"
                                onClick={() => toggleTrackMute(track.id)}
                                aria-label={`${track.muted ? 'Unmute' : 'Mute'} track ${track.id}`}
                                className={`inline-flex h-7 w-7 items-center justify-center rounded hover:bg-slate-200 ${
                                  track.muted ? 'text-red-600' : 'text-slate-500'
                                }`}
                              >
                                {track.muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                              </button>
                            )}
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => toggleTrackMute(track.id)}
                            aria-label={`${track.muted ? 'Unmute' : 'Mute'} track ${track.id}`}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded hover:bg-slate-200 ${
                              track.muted ? 'text-red-600' : 'text-slate-700'
                            }`}
                          >
                            {track.muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleTrackLock(track.id)}
                          aria-label={`${track.locked ? 'Unlock' : 'Lock'} track ${track.id}`}
                          className={`inline-flex h-7 w-7 items-center justify-center rounded hover:bg-slate-200 ${
                            track.locked ? 'text-amber-600' : 'text-slate-400'
                          }`}
                        >
                          {track.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>

                    {/* Track Lane */}
                    <div
                      data-track-id={track.id}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => handleTrackDrop(e, track)}
                      className={`relative flex-1 ${track.locked ? 'bg-slate-100/70' : 'bg-white'}`}
                    >
                      {/* Scene vertical guide lines */}
                      {project.scenes.map((scene) => (
                        <div
                          key={scene.id}
                          style={{ left: scene.startTime * timelineZoom }}
                          className="pointer-events-none absolute top-0 bottom-0 w-px bg-slate-200/80"
                        />
                      ))}

                      {/* Clips */}
                      {trackClips.map((clip) => {
                        const isSelected = selectedClipIds.includes(clip.id);
                        const left = clip.startTime * timelineZoom;
                        const width = Math.max(28, clip.duration * timelineZoom);
                        const laneIndex = laneById.get(clip.id) ?? 0;
                        const top = TRACK_PADDING_Y + laneIndex * SUB_LANE_HEIGHT;
                        const height = SUB_LANE_HEIGHT - 4;

                        const audioSrc =
                          clip.type === 'audio'
                            ? (clip.assetId ? assetUrlMap[clip.assetId] : undefined) || clip.inlineSourceUrl
                            : undefined;
                        const wf = audioSrc ? waveformMap[audioSrc] : undefined;
                        return (
                          <div
                            key={clip.id}
                            role="button"
                            tabIndex={0}
                            aria-label={`Clip ${clip.name} on ${track.id}`}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedClipIds([clip.id]);
                              }
                            }}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              toggleClipSelection(clip.id, e.shiftKey);
                              if (track.locked) return;
                              preDragProjectRef.current = project;
                              didDragMoveRef.current = false;
                              setDragState({
                                kind: 'move',
                                clipId: clip.id,
                                startClientX: e.clientX,
                                origStartTime: clip.startTime,
                                origTrackId: clip.trackId,
                              });
                            }}
                            style={{ left, width, top, height }}
                            className={`absolute flex items-center overflow-hidden rounded-md border px-2 text-[11px] font-semibold select-none ${
                              CLIP_COLORS[clip.type]
                            } ${
                              isSelected ? 'ring-2 ring-blue-600 z-10 shadow-xs' : 'hover:brightness-95'
                            } ${track.locked ? 'cursor-not-allowed opacity-70' : 'cursor-grab active:cursor-grabbing'}`}
                          >
                            {/* Audio Waveform Visualization */}
                            {wf && (
                              <svg
                                viewBox={`0 0 ${WAVEFORM_BARS} 20`}
                                preserveAspectRatio="none"
                                className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
                                aria-hidden="true"
                              >
                                {wf.map((amp, wIdx) => {
                                  const bh = Math.max(2, amp * 18);
                                  return (
                                    <rect
                                      key={wIdx}
                                      x={wIdx + 0.15}
                                      y={(20 - bh) / 2}
                                      width={0.68}
                                      height={bh}
                                      fill="#047857"
                                    />
                                  );
                                })}
                              </svg>
                            )}

                            {/* Keyframe Diamond Markers */}
                            {clip.keyframes.map((kf) => {
                              const pct =
                                clip.duration > 0
                                  ? Math.max(2, Math.min(98, (kf.time / clip.duration) * 100))
                                  : 0;
                              return (
                                <span
                                  key={kf.id}
                                  title={`${kf.property} keyframe @ ${kf.time.toFixed(2)}s`}
                                  style={{ left: `${pct}%` }}
                                  className="pointer-events-none absolute bottom-0.5 h-1.5 w-1.5 -translate-x-1/2 rotate-45 bg-amber-500 ring-1 ring-amber-900/50"
                                />
                              );
                            })}

                            {/* Left Trim Handle */}
                            {!track.locked && (
                              <div
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  setSelectedClipIds([clip.id]);
                                  preDragProjectRef.current = project;
                                  didDragMoveRef.current = false;
                                  setDragState({
                                    kind: 'trim-left',
                                    clipId: clip.id,
                                    startClientX: e.clientX,
                                    origStartTime: clip.startTime,
                                    origDuration: clip.duration,
                                    origTrimStart: clip.trimStart,
                                  });
                                }}
                                className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-blue-600/35"
                              />
                            )}

                            <span className="truncate pointer-events-none">
                              {clip.name}
                            </span>
                            <span className="ml-auto pl-1.5 font-mono text-[10px] opacity-70 tabular-nums pointer-events-none">
                              {clip.duration.toFixed(1)}s
                            </span>

                            {/* Right Trim Handle */}
                            {!track.locked && (
                              <div
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  setSelectedClipIds([clip.id]);
                                  preDragProjectRef.current = project;
                                  didDragMoveRef.current = false;
                                  setDragState({
                                    kind: 'trim-right',
                                    clipId: clip.id,
                                    startClientX: e.clientX,
                                    origDuration: clip.duration,
                                  });
                                }}
                                className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-blue-600/35"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* Vertical Playhead Needle */}
              <div
                style={{ left: TRACK_HEADER_WIDTH + playheadPx }}
                className="pointer-events-none absolute top-0 bottom-0 z-30 w-0.5 bg-red-600"
              >
                <div className=" -ml-[5px] -mt-1.5 h-3 w-3 rotate-45 rounded-[2px] bg-red-600" />
              </div>
            </div>
          </div>
        </div>
        </div>
      </section>
    </div>
  );
};
