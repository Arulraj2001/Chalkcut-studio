import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Crop,
  Diamond,
  ImagePlus,
  Layers,
  Mic,
  Play,
  RefreshCw,
  Scissors,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  AVAILABLE_FONTS,
  DEFAULT_CAPTION_SETTINGS,
  type CaptionStyle,
  type Clip,
  type EasingType,
  type KeyframeProperty,
  type McqQuestionItem,
  type McqThemeId,
  type MediaAnimationPreset,
  type PaperTheme,
  type Project,
  type SlideLayoutKind,
  type TextAnimationPreset,
  type TransitionType,
} from '../../types/project';
import { EDUCATIONAL_ILLUSTRATIONS } from '../../data/templates';
import { createId, framesToSeconds, roundTime } from '../../engine/timelineMath';
import {
  CURATED_VOICE_MODELS,
  getVoicesForLanguage,
  previewVoiceSample,
  resolveVoiceModel,
  stopBrowserSpeech,
} from '../../engine/piperTtsEngine';
import { buildTimedCaptionsForProject, exportCaptionsToSrt } from '../../engine/captionEngine';
import { MCQ_THEME_LIST } from '../../engine/mcqThemeRegistry';
import {
  countMatchingClipsForBulk,
  inferClipSemanticRole,
  type BulkPropertyCategory,
  type BulkTargetScope,
} from '../../engine/bulkStyleEngine';
import { useEditorStore } from '../../store/useEditorStore';

interface PropertiesInspectorProps {
  project: Project;
}

const SCENE_BG_SWATCHES = ['#FFFFFF', '#F8FAFC', '#EFF6FF', '#F0FDF4', '#FEFCE8', '#FEF2F2', '#0F172A'];

const TEXT_ANIMATIONS: Array<{ value: TextAnimationPreset; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'fade-in', label: 'Fade In' },
  { value: 'fade-out', label: 'Fade Out' },
  { value: 'typewriter', label: 'Typewriter' },
  { value: 'slide-in', label: 'Slide In' },
  { value: 'zoom-in', label: 'Zoom In' },
  { value: 'pop-up', label: 'Pop Up' },
  { value: 'word-reveal', label: 'Word-by-Word Reveal' },
];

const MEDIA_ANIMATIONS: Array<{ value: MediaAnimationPreset; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'draw-on', label: 'Sketch Draw-On' },
  { value: 'highlight-wipe', label: 'Highlighter Wipe' },
  { value: 'fade', label: 'Fade' },
  { value: 'zoom', label: 'Zoom' },
  { value: 'pan', label: 'Pan' },
  { value: 'slide', label: 'Slide' },
  { value: 'ken-burns', label: 'Ken Burns' },
];

const LAYOUT_OPTIONS: Array<{ value: SlideLayoutKind; label: string }> = [
  { value: 'title', label: 'Title Cover' },
  { value: 'definition', label: 'Definition Card' },
  { value: 'explanation', label: 'Illustrated Study' },
  { value: 'steps-flow', label: 'Steps Flow' },
  { value: 'formula-board', label: 'Formula Board' },
  { value: 'chart-insight', label: 'Chart & Insight' },
  { value: 'diagram-focal', label: 'Diagram Focal' },
  { value: 'timeline-track', label: 'Timeline Track' },
  { value: 'sentence-breakdown', label: 'Grammar Sentence' },
  { value: 'before-after', label: 'Before / After' },
  { value: 'grid-puzzle', label: 'Grid & Puzzle' },
  { value: 'worked-example', label: 'Worked Example' },
  { value: 'qa-card', label: 'Q&A Flashcard' },
  { value: 'two-column-sketch', label: '2-Column Sketch' },
  { value: 'mind-map', label: 'Mind-Map Flow' },
  { value: 'sketch-table', label: 'Sketchy Table' },
  { value: 'quiz-circle', label: 'MCQ Circle' },
  { value: 'summary', label: 'Multi-Card Recap' },
  { value: 'sticky-recap', label: 'Sticky Recap' },
  { value: 'outro-cta', label: 'Outro CTA (Like · Sub)' },
];

const EASING_OPTIONS: Array<{ value: EasingType; label: string }> = [
  { value: 'linear', label: 'Linear' },
  { value: 'ease-in', label: 'Ease In' },
  { value: 'ease-out', label: 'Ease Out' },
  { value: 'ease-in-out', label: 'Ease In Out' },
  { value: 'smooth', label: 'Smooth' },
];

const TRANSITION_OPTIONS: Array<{ value: TransitionType; label: string }> = [
  { value: 'none', label: 'None (Cut)' },
  { value: 'crossfade', label: 'Crossfade' },
  { value: 'fade-black', label: 'Fade to Black' },
  { value: 'slide', label: 'Slide' },
  { value: 'push', label: 'Push' },
  { value: 'zoom', label: 'Zoom' },
  { value: 'wipe', label: 'Wipe' },
];

export const PropertiesInspector: React.FC<PropertiesInspectorProps> = ({ project }) => {
  const activeSceneId = useEditorStore((s) => s.activeSceneId);
  const selectedClipIds = useEditorStore((s) => s.selectedClipIds);
  const currentFrame = useEditorStore((s) => s.currentFrame);
  const assets = useEditorStore((s) => s.assets);
  const assetUrlMap = useEditorStore((s) => s.assetUrlMap);
  const updateProjectSettings = useEditorStore((s) => s.updateProjectSettings);
  const updateScene = useEditorStore((s) => s.updateScene);
  const relayoutScene = useEditorStore((s) => s.relayoutScene);
  const regenerateSceneNarration = useEditorStore((s) => s.regenerateSceneNarration);
  const rebuildMcqScene = useEditorStore((s) => s.rebuildMcqScene);
  const applyClipPropertiesToAll = useEditorStore((s) => s.applyClipPropertiesToAll);
  const applySceneStyleToAll = useEditorStore((s) => s.applySceneStyleToAll);
  const applyMcqSettingsToAll = useEditorStore((s) => s.applyMcqSettingsToAll);
  const pushToast = useEditorStore((s) => s.pushToast);
  const updateClip = useEditorStore((s) => s.updateClip);
  const batchUpdateSelectedClips = useEditorStore((s) => s.batchUpdateSelectedClips);
  const replaceClipAsset = useEditorStore((s) => s.replaceClipAsset);
  const replaceClipInlineImage = useEditorStore((s) => s.replaceClipInlineImage);
  const importMediaFiles = useEditorStore((s) => s.importMediaFiles);
  const replaceFileRef = useRef<HTMLInputElement>(null);
  const moveOrResizeClip = useEditorStore((s) => s.moveOrResizeClip);
  const splitSelectedClipAtPlayhead = useEditorStore((s) => s.splitSelectedClipAtPlayhead);
  const duplicateSelectedClips = useEditorStore((s) => s.duplicateSelectedClips);
  const deleteSelectedClips = useEditorStore((s) => s.deleteSelectedClips);
  const upsertKeyframe = useEditorStore((s) => s.upsertKeyframe);
  const removeKeyframe = useEditorStore((s) => s.removeKeyframe);
  const seekToSeconds = useEditorStore((s) => s.seekToSeconds);

  const [tab, setTab] = useState<'style' | 'motion' | 'effects' | 'audio'>('style');
  const [kfProperty, setKfProperty] = useState<KeyframeProperty>('opacity');
  const [kfEasing, setKfEasing] = useState<EasingType>('ease-in-out');
  const [sceneVoiceId, setSceneVoiceId] = useState<string>(CURATED_VOICE_MODELS[0].id);
  const [sceneSpeed, setSceneSpeed] = useState<number>(1.0);
  const [regenBusy, setRegenBusy] = useState(false);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [scenePreviewHint, setScenePreviewHint] = useState<string | null>(null);
  const [sceneNeuralLoading, setSceneNeuralLoading] = useState(false);
  const [mcqDraft, setMcqDraft] = useState<McqQuestionItem | null>(null);
  const [mcqThemeDraft, setMcqThemeDraft] = useState<McqThemeId>('competitive-exam');
  const [mcqBusy, setMcqBusy] = useState(false);
  const [bulkScope, setBulkScope] = useState<BulkTargetScope>('matching-role');
  const [includeCorrectOptionStates, setIncludeCorrectOptionStates] = useState(false);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);

  const selectedClip: Clip | undefined =
    selectedClipIds.length > 0
      ? project.clips.find((c) => c.id === selectedClipIds[0])
      : undefined;

  const activeScene =
    project.scenes.find((s) => s.id === activeSceneId) ?? project.scenes[0];

  const activeSceneAudioClip = activeScene
    ? project.clips.find(
        (c) =>
          c.type === 'audio' &&
          c.trackId === 'A1' &&
          (c.sceneId === activeScene.id || c.id === activeScene.narrationClipId),
      )
    : undefined;

  const projectVoiceId =
    activeSceneAudioClip?.ttsMeta?.voiceId ??
    project.clips.find((c) => c.type === 'audio' && c.trackId === 'A1' && c.ttsMeta?.voiceId)?.ttsMeta?.voiceId;
  const activeSceneSpeed = activeSceneAudioClip?.ttsMeta?.speakingSpeed;

  useEffect(() => {
    if (projectVoiceId) {
      setSceneVoiceId(resolveVoiceModel(projectVoiceId).id);
    }
    if (typeof activeSceneSpeed === 'number' && Number.isFinite(activeSceneSpeed)) {
      setSceneSpeed(activeSceneSpeed);
    }
    setScenePreviewHint(null);
  }, [activeScene?.id, projectVoiceId, activeSceneSpeed]);

  useEffect(() => {
    setMcqDraft(activeScene?.mcqMeta ? { ...activeScene.mcqMeta, options: [...activeScene.mcqMeta.options], stages: { ...activeScene.mcqMeta.stages } } : null);
    setMcqThemeDraft(activeScene?.mcqThemeId ?? project.mcqConfig?.themeId ?? 'competitive-exam');
  }, [activeScene?.id, activeScene?.mcqMeta, activeScene?.mcqThemeId, project.mcqConfig?.themeId]);

  useEffect(() => {
    audioPreviewRef.current?.pause();
    audioPreviewRef.current = null;
    stopBrowserSpeech();
    setPreviewPlaying(false);
    return () => {
      audioPreviewRef.current?.pause();
      stopBrowserSpeech();
    };
  }, [activeSceneId]);

  const currentSec = framesToSeconds(currentFrame, project.settings.fps);
  const otherSceneCount = Math.max(0, project.scenes.length - 1);
  const mcqSceneCount = project.scenes.filter((s) => Boolean(s.mcqMeta)).length;

  const effectiveBulkScope: BulkTargetScope =
    bulkScope === 'all-text' && selectedClip?.type !== 'text'
      ? 'matching-role'
      : bulkScope === 'all-shapes' &&
          selectedClip?.type !== 'shape' &&
          selectedClip?.type !== 'overlay'
        ? 'matching-role'
        : bulkScope;

  const selectedRoleInfo = selectedClip ? inferClipSemanticRole(selectedClip) : null;
  const bulkMatchCount = selectedClip
    ? countMatchingClipsForBulk(project, selectedClip, effectiveBulkScope)
    : 0;

  const handleApplySceneBulk = (
    fields: Array<'paperTheme' | 'backgroundColor' | 'transitionIn' | 'mcqThemeId'>,
    label: string,
  ) => {
    if (!activeScene) return;
    const count = applySceneStyleToAll({ sourceSceneId: activeScene.id, fields });
    if (count === 0) {
      pushToast('info', 'Add more slides to sync scene styles across the deck.');
    } else {
      pushToast('success', `Applied ${label} across all ${count} slide${count === 1 ? '' : 's'} (Ctrl+Z to undo).`);
    }
  };

  const handleApplyClipBulk = (
    categories: BulkPropertyCategory[],
    actionLabel: string,
    overrideScope?: BulkTargetScope,
  ) => {
    if (!selectedClip) return;
    const scope = overrideScope ?? effectiveBulkScope;
    const updated = applyClipPropertiesToAll({
      sourceClipId: selectedClip.id,
      scope,
      categories,
      includeCorrectOptionStates,
    });
    if (updated === 0) {
      pushToast(
        'info',
        `No other matching ${selectedRoleInfo?.label ?? 'elements'} found across slides.`,
      );
    } else {
      pushToast(
        'success',
        `Applied ${actionLabel} to ${updated} matching element${updated === 1 ? '' : 's'} (Ctrl+Z to undo).`,
      );
    }
  };

  // --- Scene Properties Inspector (when no clip selected) ---
  if (!selectedClip) {
    if (!activeScene) {
      return <div className="p-4 text-xs text-slate-500">Select a scene or element to inspect.</div>;
    }

    return (
      <div className="flex h-full flex-col overflow-y-auto p-4 space-y-5">
        <div className="border-b border-slate-200 pb-3">
          <h3 className="text-sm font-bold text-slate-900">Scene Properties</h3>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            Scene {activeScene.order + 1} · Starts at {activeScene.startTime.toFixed(1)}s
          </p>
        </div>

        <div>
          <label htmlFor="scene-title-input" className="block text-xs font-semibold text-slate-700">
            Scene Name
          </label>
          <input
            id="scene-title-input"
            type="text"
            value={activeScene.title}
            onChange={(e) => updateScene(activeScene.id, { title: e.target.value })}
            className="mt-1.5 w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
          />
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="scene-duration-slider" className="text-xs font-semibold text-slate-700">
              Scene Duration
            </label>
            <div className="flex items-center gap-1">
              <input
                type="number"
                aria-label="Scene duration in seconds"
                min={1}
                max={300}
                step={0.5}
                value={activeScene.duration}
                onChange={(e) =>
                  updateScene(activeScene.id, { duration: Math.max(1, Number(e.target.value) || 1) })
                }
                className="w-16 rounded border border-slate-200 px-1.5 py-0.5 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums"
              />
              <span className="text-xs text-slate-500">s</span>
            </div>
          </div>
          <input
            id="scene-duration-slider"
            type="range"
            min={1}
            max={Math.max(60, Math.ceil(activeScene.duration))}
            step={0.5}
            value={activeScene.duration}
            onChange={(e) => updateScene(activeScene.id, { duration: Number(e.target.value) })}
            className="mt-2 w-full accent-blue-600"
          />
        </div>

        <div>
          <span className="block text-xs font-semibold text-slate-700">Scene Background</span>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {SCENE_BG_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => updateScene(activeScene.id, { backgroundColor: hex })}
                aria-label={`Scene background ${hex}`}
                className={`h-8 w-8 rounded-lg border ${
                  activeScene.backgroundColor.toLowerCase() === hex.toLowerCase()
                    ? 'border-blue-600 ring-2 ring-blue-600/30'
                    : 'border-slate-300'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
            <input
              type="color"
              aria-label="Custom scene background color"
              value={activeScene.backgroundColor}
              onChange={(e) => updateScene(activeScene.id, { backgroundColor: e.target.value })}
              className="h-8 w-9 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
            />
          </div>
          {otherSceneCount > 0 && (
            <button
              type="button"
              onClick={() => handleApplySceneBulk(['backgroundColor'], 'Background Color')}
              className="w-full min-h-[30px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
            >
              <Layers className="h-3 w-3" />
              <span>Apply Background to All {project.scenes.length} Slides</span>
            </button>
          )}
        </div>

        <div className="space-y-3 border-t border-slate-200 pt-4">
          <h4 className="text-xs font-bold text-slate-900">Scene Transition In</h4>
          <div>
            <label htmlFor="scene-transition-type" className="block text-xs font-medium text-slate-600">
              Transition Style
            </label>
            <select
              id="scene-transition-type"
              value={activeScene.transitionIn.type}
              onChange={(e) =>
                updateScene(activeScene.id, {
                  transitionIn: {
                    type: e.target.value as TransitionType,
                    duration: e.target.value === 'none' ? 0 : Math.max(0.4, activeScene.transitionIn.duration || 0.5),
                  },
                })
              }
              className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900"
            >
              {TRANSITION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {activeScene.transitionIn.type !== 'none' && (
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="scene-transition-dur" className="text-xs font-medium text-slate-600">
                  Transition Duration
                </label>
                <span className="font-mono text-xs tabular-nums text-slate-800">
                  {activeScene.transitionIn.duration.toFixed(2)}s
                </span>
              </div>
              <input
                id="scene-transition-dur"
                type="range"
                min={0.2}
                max={2}
                step={0.1}
                value={activeScene.transitionIn.duration}
                onChange={(e) =>
                  updateScene(activeScene.id, {
                    transitionIn: {
                      ...activeScene.transitionIn,
                      duration: Number(e.target.value),
                    },
                  })
                }
                className="mt-1.5 w-full accent-blue-600"
              />
            </div>
          )}
        </div>

        <div className="space-y-3 border-t border-slate-200 pt-4">
          <h4 className="text-xs font-bold text-slate-900">Notebook Style &amp; Layout</h4>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="scene-paper-theme" className="block text-[11px] font-medium text-slate-600">
                Paper Theme
              </label>
              <select
                id="scene-paper-theme"
                value={activeScene.paperTheme ?? 'clean'}
                onChange={(e) => updateScene(activeScene.id, { paperTheme: e.target.value as PaperTheme })}
                className="mt-1 w-full min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 text-xs"
              >
                <option value="clean">Clean Solid</option>
                <option value="spiral-dotgrid">Spiral Dot-Grid</option>
                <option value="spiral-lined">Spiral Lined</option>
                <option value="study-spread">Study Spread</option>
              </select>
            </div>
            {otherSceneCount > 0 && (
              <div className="grid grid-cols-1 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => handleApplySceneBulk(['paperTheme'], 'Paper Theme')}
                  className="w-full min-h-[30px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Layers className="h-3 w-3 text-blue-600" />
                  <span>Apply Paper Theme to All {project.scenes.length} Slides</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleApplySceneBulk(
                      ['backgroundColor', 'paperTheme', 'transitionIn'],
                      'Scene BG, Paper & Transition',
                    )
                  }
                  className="w-full min-h-[32px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                >
                  <Layers className="h-3 w-3" />
                  <span>Apply BG + Paper + Transition to All Slides</span>
                </button>
              </div>
            )}
            <div>
              <label htmlFor="scene-layout-kind" className="block text-[11px] font-medium text-slate-600">
                Slide Layout
              </label>
              <select
                id="scene-layout-kind"
                value={activeScene.layoutKind ?? 'explanation'}
                onChange={(e) => relayoutScene(activeScene.id, e.target.value as SlideLayoutKind)}
                className="mt-1 w-full min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 text-xs"
              >
                {LAYOUT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="scene-margin-note" className="block text-[11px] font-medium text-slate-600">
              Notebook Left Margin Note
            </label>
            <input
              id="scene-margin-note"
              type="text"
              value={activeScene.marginNote ?? ''}
              onChange={(e) => updateScene(activeScene.id, { marginNote: e.target.value })}
              placeholder="e.g. EXIM = Export-Import"
              className="mt-1 w-full min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
            />
          </div>
        </div>

        <div className="border-t border-slate-200 pt-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <label htmlFor="scene-notes-area" className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <Mic className="h-3.5 w-3.5 text-blue-600" />
              <span>Slide Voice-Over Script</span>
            </label>
            {(() => {
              const attachedAudio = project.clips.find(
                (c) =>
                  c.type === 'audio' &&
                  c.trackId === 'A1' &&
                  (c.sceneId === activeScene.id || c.id === activeScene.narrationClipId),
              );
              const audioUrl = attachedAudio?.assetId ? assetUrlMap[attachedAudio.assetId] : undefined;
              return (
                <button
                  type="button"
                  onClick={() => {
                    if (previewPlaying) {
                      audioPreviewRef.current?.pause();
                      stopBrowserSpeech();
                      setPreviewPlaying(false);
                      return;
                    }
                    const text = activeScene.narrationScript ?? activeScene.notes ?? '';
                    if (audioUrl) {
                      const audio = new Audio(audioUrl);
                      audioPreviewRef.current = audio;
                      setPreviewPlaying(true);
                      audio.onended = () => setPreviewPlaying(false);
                      void audio.play();
                    } else if (text.trim()) {
                      setPreviewPlaying(true);
                      void previewVoiceSample({
                        voiceId: sceneVoiceId,
                        customText: text,
                        speed: sceneSpeed,
                        onEnded: () => setPreviewPlaying(false),
                      }).then((res) => {
                        if (res.source === 'missing-os-voice') {
                          setScenePreviewHint(
                            `No matching ${res.missingGender === 'male' ? 'Male' : 'Female'} OS preview voice installed.`,
                          );
                        } else {
                          setScenePreviewHint(null);
                        }
                      });
                    }
                  }}
                  className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {previewPlaying ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  <span>{previewPlaying ? 'Stop' : audioUrl ? 'Play WAV' : 'Quick Preview'}</span>
                </button>
              );
            })()}
          </div>

          <textarea
            id="scene-notes-area"
            rows={4}
            value={activeScene.narrationScript ?? activeScene.notes ?? ''}
            onChange={(e) =>
              updateScene(activeScene.id, {
                narrationScript: e.target.value,
                notes: e.target.value,
              })
            }
            placeholder="Write or edit the teacher voice-over script for this slide..."
            className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />

          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Slide voice model"
                value={sceneVoiceId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSceneVoiceId(nextId);
                  setScenePreviewHint(null);
                  setPreviewPlaying(true);
                  void previewVoiceSample({
                    voiceId: nextId,
                    speed: sceneSpeed,
                    onEnded: () => setPreviewPlaying(false),
                  }).then((res) => {
                    if (res.source === 'missing-os-voice') {
                      setScenePreviewHint(
                        `No matching ${res.missingGender === 'male' ? 'Male' : 'Female'} OS preview voice installed.`,
                      );
                    }
                  });
                }}
                className="flex-1 min-h-[34px] rounded-md border border-slate-200 bg-white px-2 text-[11px]"
              >
                {(
                  [
                    ['en', 'English (Male & Female)'],
                    ['hi', 'Hindi · हिन्दी'],
                    ['ta', 'Tamil · தமிழ்'],
                  ] as const
                ).map(([grp, grpLabel]) => (
                  <optgroup key={grp} label={grpLabel}>
                    {getVoicesForLanguage(grp).map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <button
                type="button"
                aria-label="Preview slide voice"
                title="Preview voice sample"
                onClick={() => {
                  if (previewPlaying) {
                    stopBrowserSpeech();
                    setPreviewPlaying(false);
                    return;
                  }
                  setPreviewPlaying(true);
                  setScenePreviewHint(null);
                  void previewVoiceSample({
                    voiceId: sceneVoiceId,
                    speed: sceneSpeed,
                    onEnded: () => setPreviewPlaying(false),
                  }).then((res) => {
                    if (res.source === 'missing-os-voice') {
                      setScenePreviewHint(
                        `No matching ${res.missingGender === 'male' ? 'Male' : 'Female'} OS preview voice installed.`,
                      );
                    }
                  });
                }}
                className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-blue-600 hover:bg-blue-50"
              >
                {previewPlaying ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              </button>
            </div>
            <div className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px]">
              <span className="text-slate-600">Speed</span>
              <input
                type="range"
                min={0.8}
                max={1.3}
                step={0.05}
                value={sceneSpeed}
                onChange={(e) => setSceneSpeed(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
              <span className="font-mono tabular-nums text-slate-800">{sceneSpeed.toFixed(1)}x</span>
            </div>
            {scenePreviewHint && (
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-amber-700 leading-snug">
                <span>{scenePreviewHint}</span>
                <button
                  type="button"
                  disabled={sceneNeuralLoading}
                  onClick={() => {
                    setSceneNeuralLoading(true);
                    setPreviewPlaying(true);
                    void previewVoiceSample({
                      voiceId: sceneVoiceId,
                      speed: sceneSpeed,
                      allowDownload: true,
                      onProgress: (ev) => setScenePreviewHint(ev.message),
                      onEnded: () => setPreviewPlaying(false),
                    })
                      .then(() => setScenePreviewHint(null))
                      .catch((err) => {
                        setPreviewPlaying(false);
                        setScenePreviewHint(err instanceof Error ? err.message : 'Unable to load neural sample.');
                      })
                      .finally(() => setSceneNeuralLoading(false));
                  }}
                  className="font-semibold underline text-blue-700 hover:text-blue-900 disabled:opacity-50"
                >
                  {sceneNeuralLoading ? 'Loading neural voice...' : 'Load & Play Neural Voice'}
                </button>
              </div>
            )}
            {activeSceneAudioClip?.ttsMeta?.voiceId &&
              resolveVoiceModel(activeSceneAudioClip.ttsMeta.voiceId).id !== resolveVoiceModel(sceneVoiceId).id && (
                <p className="text-[10px] text-amber-700 leading-snug">
                  Slide WAV currently uses {resolveVoiceModel(activeSceneAudioClip.ttsMeta.voiceId).label}. Click Regenerate Slide Voice-Over below to switch it.
                </p>
              )}
          </div>

          <button
            type="button"
            disabled={regenBusy}
            onClick={async () => {
              const script = (activeScene.narrationScript ?? activeScene.notes ?? '').trim();
              if (!script) {
                pushToast('info', 'Enter a narration script for this slide first.');
                return;
              }
              setRegenBusy(true);
              try {
                let storedKey: string | undefined;
                try {
                  storedKey = localStorage.getItem('chalkcut_optional_gemini_key') ?? undefined;
                } catch {
                  storedKey = undefined;
                }
                const res = await regenerateSceneNarration({
                  sceneId: activeScene.id,
                  text: script,
                  voiceId: sceneVoiceId,
                  speakingSpeed: sceneSpeed,
                  cloudApiKey: storedKey,
                });
                if (res.warning) {
                  pushToast('info', res.warning);
                } else {
                  pushToast('success', `Synced slide audio (${res.duration.toFixed(1)}s) to Track A1.`);
                }
              } catch (err) {
                pushToast('error', err instanceof Error ? err.message : 'Failed to regenerate narration.');
              } finally {
                setRegenBusy(false);
              }
            }}
            className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-blue-600 transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${regenBusy ? 'animate-spin' : ''}`} />
            <span>{regenBusy ? 'Generating & Syncing...' : 'Regenerate Slide Voice-Over'}</span>
          </button>

          {/* Synced Subtitles / Captions Controls */}
          {(() => {
            const cap = project.settings.captions ?? DEFAULT_CAPTION_SETTINGS;
            const updateCap = (patch: Partial<typeof cap>) =>
              updateProjectSettings({ captions: { ...cap, ...patch } });
            return (
              <div className="border-t border-slate-200 pt-3 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cap.enabled}
                      onChange={(e) => updateCap({ enabled: e.target.checked })}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>Synced Video Captions</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const cues = buildTimedCaptionsForProject(project);
                      if (cues.length === 0) {
                        pushToast('info', 'Add narration script text to slides first.');
                        return;
                      }
                      const srt = exportCaptionsToSrt(cues);
                      const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `${project.name.replace(/[^a-z0-9_-]+/gi, '_') || 'captions'}.srt`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="rounded border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Export .SRT
                  </button>
                </div>
                {cap.enabled && (
                  <div className="grid grid-cols-3 gap-1.5">
                    <select
                      aria-label="Caption style"
                      value={cap.style}
                      onChange={(e) => updateCap({ style: e.target.value as CaptionStyle })}
                      className="min-h-[32px] rounded border border-slate-200 bg-white px-1.5 text-[11px]"
                    >
                      <option value="pill">Dark Pill</option>
                      <option value="subtitle-bar">Bar</option>
                      <option value="highlight">Note</option>
                    </select>
                    <select
                      aria-label="Caption position"
                      value={cap.position}
                      onChange={(e) => updateCap({ position: e.target.value as 'bottom' | 'top' })}
                      className="min-h-[32px] rounded border border-slate-200 bg-white px-1.5 text-[11px]"
                    >
                      <option value="bottom">Bottom</option>
                      <option value="top">Top</option>
                    </select>
                    <select
                      aria-label="Caption size"
                      value={cap.fontSize}
                      onChange={(e) => updateCap({ fontSize: e.target.value as 'sm' | 'md' | 'lg' })}
                      className="min-h-[32px] rounded border border-slate-200 bg-white px-1.5 text-[11px]"
                    >
                      <option value="sm">Small</option>
                      <option value="md">Medium</option>
                      <option value="lg">Large</option>
                    </select>
                  </div>
                )}
              </div>
            );
          })()}

          {mcqDraft && (
            <div className="border-t border-slate-200 pt-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-900">MCQ Quiz Slide Settings</h4>
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                  {mcqDraft.answerStatus === 'verified' ? 'Verified Key' : 'Verify Answer'}
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600">Question Stem</label>
                <textarea
                  rows={2}
                  value={mcqDraft.question}
                  onChange={(e) => setMcqDraft({ ...mcqDraft, question: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-200 p-2 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] font-medium text-slate-600">Options &amp; Correct Answer</label>
                {mcqDraft.options.map((opt, oIdx) => {
                  const isCorrect = mcqDraft.correctOptionIndex === oIdx;
                  const letter = String.fromCharCode(65 + oIdx);
                  return (
                    <div key={oIdx} className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setMcqDraft({ ...mcqDraft, correctOptionIndex: oIdx, answerStatus: 'verified' })
                        }
                        className={`h-6 w-6 shrink-0 rounded text-[11px] font-bold ${
                          isCorrect
                            ? 'bg-emerald-600 text-white'
                            : 'border border-slate-300 bg-white text-slate-700'
                        }`}
                        title={`Set Option ${letter} as Correct`}
                      >
                        {letter}
                      </button>
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) => {
                          const next = [...mcqDraft.options];
                          next[oIdx] = e.target.value;
                          setMcqDraft({ ...mcqDraft, options: next });
                        }}
                        className="flex-1 rounded border border-slate-200 px-2 py-1 text-[11px]"
                      />
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block text-[11px] text-slate-600">
                  <span>Timer (sec)</span>
                  <input
                    type="number"
                    aria-label="MCQ Timer Seconds"
                    min={3}
                    max={180}
                    value={mcqDraft.timerSeconds}
                    onChange={(e) =>
                      setMcqDraft({ ...mcqDraft, timerSeconds: Math.max(3, Number(e.target.value) || 10) })
                    }
                    className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 font-mono text-xs"
                  />
                </label>
                <label className="block text-[11px] text-slate-600">
                  <span>MCQ Theme</span>
                  <select
                    aria-label="MCQ Slide Theme"
                    value={mcqThemeDraft}
                    onChange={(e) => setMcqThemeDraft(e.target.value as McqThemeId)}
                    className="mt-0.5 w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-[11px]"
                  >
                    {MCQ_THEME_LIST.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-1 text-[11px] text-slate-700">
                {(
                  [
                    ['intro', 'Intro'],
                    ['countdown', 'Timer'],
                    ['answerReveal', 'Answer Reveal'],
                    ['explanation', 'Explanation'],
                  ] as const
                ).map(([k, lbl]) => (
                  <label key={k} className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={mcqDraft.stages[k]}
                      onChange={(e) =>
                        setMcqDraft({ ...mcqDraft, stages: { ...mcqDraft.stages, [k]: e.target.checked } })
                      }
                    />
                    <span>{lbl}</span>
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={mcqBusy}
                  onClick={() => {
                    setMcqBusy(true);
                    void rebuildMcqScene({
                      sceneId: activeScene.id,
                      updatedMeta: mcqDraft,
                      themeId: mcqThemeDraft,
                      regenerateAudio: false,
                      voiceId: sceneVoiceId,
                      speakingSpeed: sceneSpeed,
                    }).finally(() => setMcqBusy(false));
                  }}
                  className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Apply Layout &amp; Timer
                </button>
                <button
                  type="button"
                  disabled={mcqBusy}
                  onClick={() => {
                    setMcqBusy(true);
                    void rebuildMcqScene({
                      sceneId: activeScene.id,
                      updatedMeta: mcqDraft,
                      themeId: mcqThemeDraft,
                      regenerateAudio: true,
                      voiceId: sceneVoiceId,
                      speakingSpeed: sceneSpeed,
                    }).finally(() => setMcqBusy(false));
                  }}
                  className="min-h-[34px] rounded-lg bg-amber-600 px-2 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  {mcqBusy ? 'Updating...' : 'Apply & Re-Voice'}
                </button>
              </div>

              {mcqSceneCount > 1 && (
                <div className="rounded-lg border border-amber-200 bg-white/90 p-2 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wide text-amber-800">
                    <span className="inline-flex items-center gap-1">
                      <Layers className="h-3 w-3" />
                      Apply to All {mcqSceneCount} MCQ Slides
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={mcqBusy}
                      onClick={() => {
                        const updated = applyMcqSettingsToAll({ themeId: mcqThemeDraft });
                        pushToast(
                          updated > 0 ? 'success' : 'info',
                          updated > 0
                            ? `Applied "${mcqThemeDraft}" MCQ colors to ${updated} MCQ slides (Ctrl+Z to undo).`
                            : 'No MCQ slides updated.',
                        );
                      }}
                      className="min-h-[30px] rounded-md border border-amber-200 bg-amber-50 px-2 text-[10px] font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      Theme Colors Only
                    </button>
                    <button
                      type="button"
                      disabled={mcqBusy}
                      onClick={() => {
                        const updated = applyMcqSettingsToAll({
                          timerSeconds: mcqDraft.timerSeconds,
                          stages: mcqDraft.stages,
                        });
                        pushToast(
                          updated > 0 ? 'success' : 'info',
                          updated > 0
                            ? `Updated timer (${mcqDraft.timerSeconds}s) & stages on ${updated} MCQ slides.`
                            : 'No MCQ slides updated.',
                        );
                      }}
                      className="min-h-[30px] rounded-md border border-amber-200 bg-amber-50 px-2 text-[10px] font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      Timer &amp; Stages Only
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={mcqBusy}
                    onClick={() => {
                      const updated = applyMcqSettingsToAll({
                        themeId: mcqThemeDraft,
                        timerSeconds: mcqDraft.timerSeconds,
                        stages: mcqDraft.stages,
                      });
                      pushToast(
                        updated > 0 ? 'success' : 'info',
                        updated > 0
                          ? `Synced theme, ${mcqDraft.timerSeconds}s timer & stages to all ${updated} MCQ slides (Ctrl+Z to undo).`
                          : 'No MCQ slides updated.',
                      );
                    }}
                    className="w-full min-h-[30px] rounded-md bg-amber-700 px-2 text-[11px] font-semibold text-white hover:bg-amber-800"
                  >
                    Sync Theme + Timer + Stages to All {mcqSceneCount} MCQs
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // --- Clip Inspector ---
  const localTime = Math.max(0, roundTime(currentSec - selectedClip.startTime));
  const isAudioClip = selectedClip.type === 'audio';
  const effectiveTab = isAudioClip ? 'audio' : tab;

  const getCurrentValueForProp = (prop: KeyframeProperty): number => {
    switch (prop) {
      case 'x':
        return selectedClip.transform.x;
      case 'y':
        return selectedClip.transform.y;
      case 'scale':
        return selectedClip.transform.scale;
      case 'rotation':
        return selectedClip.transform.rotation;
      case 'opacity':
        return selectedClip.transform.opacity;
      case 'volume':
        return selectedClip.audio.volume;
    }
  };

  return (
    <div className="flex h-full flex-col">
      {/* Header + Quick Actions */}
      <div className="border-b border-slate-200 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-bold text-slate-900">{selectedClip.name}</h3>
            <p className="text-[11px] text-slate-500 tabular-nums">
              Track {selectedClip.trackId} · {selectedClip.startTime.toFixed(2)}s –{' '}
              {(selectedClip.startTime + selectedClip.duration).toFixed(2)}s
              {selectedClipIds.length > 1 ? ` (${selectedClipIds.length} selected)` : ''}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={splitSelectedClipAtPlayhead}
              aria-label="Split clip at playhead"
              title="Split at playhead (S)"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <Scissors className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={duplicateSelectedClips}
              aria-label="Duplicate selected clip"
              title="Duplicate clip"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <Copy className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={deleteSelectedClips}
              aria-label="Delete selected clip"
              title="Delete clip (Del)"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-red-50 hover:text-red-600"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Sub-tabs */}
        {!isAudioClip && (
          <div className="mt-3 grid grid-cols-4 gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                ['style', 'Style'],
                ['motion', 'Motion'],
                ['effects', 'Effects'],
                ['audio', 'Audio'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`min-h-[32px] rounded-md text-xs font-semibold transition-colors ${
                  effectiveTab === k
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {selectedClipIds.length > 1 && (
          <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-2.5 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-bold text-blue-950">
              <span>Batch Actions ({selectedClipIds.length} clips selected)</span>
            </div>
            <div className="flex items-center gap-2 text-[11px]">
              <label className="text-blue-900 shrink-0">Opacity</label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={selectedClip.transform.opacity}
                onChange={(e) => batchUpdateSelectedClips({ opacity: Number(e.target.value) })}
                className="w-full accent-blue-600"
              />
            </div>
          </div>
        )}

        {/* Timing Inputs (always helpful) */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] font-medium text-slate-600">Start (s)</label>
            <input
              type="number"
              step={0.1}
              min={0}
              value={selectedClip.startTime}
              onChange={(e) =>
                moveOrResizeClip(selectedClip.id, { startTime: Math.max(0, Number(e.target.value)) })
              }
              className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 px-2 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600">Duration (s)</label>
            <input
              type="number"
              step={0.1}
              min={0.25}
              value={selectedClip.duration}
              onChange={(e) =>
                moveOrResizeClip(selectedClip.id, { duration: Math.max(0.25, Number(e.target.value)) })
              }
              className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 px-2 text-xs font-mono tabular-nums"
            />
          </div>
        </div>

        {/* STYLE TAB */}
        {effectiveTab === 'style' && (
          <>
            {selectedClip.type === 'text' && selectedClip.textStyle && (
              <div className="space-y-3 border-t border-slate-200 pt-3">
                <div>
                  <label htmlFor="clip-text-content" className="block text-xs font-semibold text-slate-700">
                    Text Content
                  </label>
                  <textarea
                    id="clip-text-content"
                    rows={3}
                    value={selectedClip.textStyle.text}
                    onChange={(e) =>
                      updateClip(selectedClip.id, {
                        textStyle: { ...selectedClip.textStyle!, text: e.target.value },
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="clip-font-family" className="block text-[11px] font-medium text-slate-600">
                    Font Family (EN / தமிழ் / हिन्दी)
                  </label>
                  <select
                    id="clip-font-family"
                    value={selectedClip.textStyle.fontFamily}
                    onChange={(e) =>
                      updateClip(selectedClip.id, {
                        textStyle: { ...selectedClip.textStyle!, fontFamily: e.target.value },
                      })
                    }
                    className="mt-1 w-full min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                  >
                    {AVAILABLE_FONTS.map((f) => (
                      <option key={f.label} value={f.value}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">Font Size</label>
                    <input
                      type="number"
                      min={14}
                      max={200}
                      value={selectedClip.textStyle.fontSize}
                      onChange={(e) =>
                        updateClip(selectedClip.id, {
                          textStyle: { ...selectedClip.textStyle!, fontSize: Math.max(14, Number(e.target.value)) },
                        })
                      }
                      className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 px-2 text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">Weight</label>
                    <select
                      value={selectedClip.textStyle.fontWeight}
                      onChange={(e) =>
                        updateClip(selectedClip.id, {
                          textStyle: {
                            ...selectedClip.textStyle!,
                            fontWeight: Number(e.target.value) as 400 | 500 | 600 | 700 | 800,
                          },
                        })
                      }
                      className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 bg-white px-2 text-xs"
                    >
                      <option value={400}>Regular</option>
                      <option value={500}>Medium</option>
                      <option value={600}>SemiBold</option>
                      <option value={700}>Bold</option>
                      <option value={800}>ExtraBold</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">Text Color</label>
                    <div className="mt-1 flex items-center gap-2">
                      <input
                        type="color"
                        value={selectedClip.textStyle.color}
                        onChange={(e) =>
                          updateClip(selectedClip.id, {
                            textStyle: { ...selectedClip.textStyle!, color: e.target.value },
                          })
                        }
                        className="h-9 w-10 cursor-pointer rounded border border-slate-300 p-0.5"
                      />
                      <span className="font-mono text-[11px] text-slate-600">
                        {selectedClip.textStyle.color}
                      </span>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">Highlight Box</label>
                    <div className="mt-1 flex items-center gap-1.5">
                      <input
                        type="color"
                        value={
                          selectedClip.textStyle.backgroundColor === 'transparent'
                            ? '#EFF6FF'
                            : selectedClip.textStyle.backgroundColor
                        }
                        onChange={(e) =>
                          updateClip(selectedClip.id, {
                            textStyle: { ...selectedClip.textStyle!, backgroundColor: e.target.value },
                          })
                        }
                        className="h-9 w-10 cursor-pointer rounded border border-slate-300 p-0.5"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateClip(selectedClip.id, {
                            textStyle: { ...selectedClip.textStyle!, backgroundColor: 'transparent' },
                          })
                        }
                        className="min-h-[34px] rounded border border-slate-200 px-2 text-[11px] text-slate-600 hover:bg-slate-50"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <span className="block text-[11px] font-medium text-slate-600">Alignment</span>
                  <div className="mt-1 grid grid-cols-3 gap-1">
                    {(['left', 'center', 'right'] as const).map((align) => (
                      <button
                        key={align}
                        type="button"
                        onClick={() =>
                          updateClip(selectedClip.id, {
                            textStyle: { ...selectedClip.textStyle!, textAlign: align },
                          })
                        }
                        className={`min-h-[36px] rounded-md border text-xs font-medium capitalize ${
                          selectedClip.textStyle?.textAlign === align
                            ? 'border-blue-600 bg-blue-50 text-blue-700'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {align}
                      </button>
                    ))}
                  </div>
                </div>
                {otherSceneCount > 0 && (
                  <button
                    type="button"
                    onClick={() => handleApplyClipBulk(['typography'], 'Font & Text Style')}
                    className="w-full min-h-[32px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/80 px-2.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>
                      Apply Font &amp; Text Style to All{' '}
                      {effectiveBulkScope === 'all-text'
                        ? 'Text Clips'
                        : `${selectedRoleInfo?.label ?? 'Matching Clips'}`}{' '}
                      ({bulkMatchCount})
                    </span>
                  </button>
                )}
              </div>
            )}

            {(selectedClip.type === 'shape' || selectedClip.type === 'overlay') && selectedClip.shapeStyle && (
              <div className="space-y-3 border-t border-slate-200 pt-3">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">Fill Color</label>
                    <div className="mt-1 flex items-center gap-1.5">
                      <input
                        type="color"
                        aria-label="Shape fill color"
                        value={/^#[0-9a-f]{6}$/i.test(selectedClip.shapeStyle.fill) ? selectedClip.shapeStyle.fill : '#DBEAFE'}
                        onChange={(e) =>
                          updateClip(selectedClip.id, {
                            shapeStyle: { ...selectedClip.shapeStyle!, fill: e.target.value },
                          })
                        }
                        className="h-9 w-10 cursor-pointer rounded border border-slate-300 p-0.5"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateClip(selectedClip.id, {
                            shapeStyle: { ...selectedClip.shapeStyle!, fill: 'transparent' },
                          })
                        }
                        className={`min-h-[34px] rounded border px-2 text-[11px] ${
                          selectedClip.shapeStyle.fill === 'transparent'
                            ? 'border-blue-600 bg-blue-50 text-blue-700 font-semibold'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        None
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">Border Color</label>
                    <input
                      type="color"
                      aria-label="Shape border color"
                      value={/^#[0-9a-f]{6}$/i.test(selectedClip.shapeStyle.stroke) ? selectedClip.shapeStyle.stroke : '#0F172A'}
                      onChange={(e) =>
                        updateClip(selectedClip.id, {
                          shapeStyle: { ...selectedClip.shapeStyle!, stroke: e.target.value },
                        })
                      }
                      className="mt-1 h-9 w-full cursor-pointer rounded border border-slate-300 p-0.5"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">Border Width</label>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      value={selectedClip.shapeStyle.strokeWidth}
                      onChange={(e) =>
                        updateClip(selectedClip.id, {
                          shapeStyle: { ...selectedClip.shapeStyle!, strokeWidth: Number(e.target.value) },
                        })
                      }
                      className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 px-2 text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">Corner Radius</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={selectedClip.shapeStyle.borderRadius}
                      onChange={(e) =>
                        updateClip(selectedClip.id, {
                          shapeStyle: { ...selectedClip.shapeStyle!, borderRadius: Number(e.target.value) },
                        })
                      }
                      className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 px-2 text-xs font-mono tabular-nums"
                    />
                  </div>
                </div>

                {selectedClip.shapeStyle.kind === 'stamp' && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">Stamp Label</label>
                    <input
                      type="text"
                      value={selectedClip.shapeStyle.sketchMeta?.stampText ?? 'KEY FACT!'}
                      onChange={(e) =>
                        updateClip(selectedClip.id, {
                          shapeStyle: {
                            ...selectedClip.shapeStyle!,
                            sketchMeta: {
                              seed: selectedClip.shapeStyle!.sketchMeta?.seed ?? 42,
                              ...selectedClip.shapeStyle!.sketchMeta,
                              stampText: e.target.value,
                            },
                          },
                        })
                      }
                      className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 px-2.5 text-xs"
                    />
                  </div>
                )}

                {selectedClip.shapeStyle.kind === 'sketch-arrow' && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">Arrow Direction</label>
                    <select
                      value={selectedClip.shapeStyle.sketchMeta?.arrowDirection ?? 'right'}
                      onChange={(e) =>
                        updateClip(selectedClip.id, {
                          shapeStyle: {
                            ...selectedClip.shapeStyle!,
                            sketchMeta: {
                              seed: selectedClip.shapeStyle!.sketchMeta?.seed ?? 42,
                              ...selectedClip.shapeStyle!.sketchMeta,
                              arrowDirection: e.target.value as
                                | 'right'
                                | 'left'
                                | 'down'
                                | 'up'
                                | 'curved-down'
                                | 'curved-right',
                            },
                          },
                        })
                      }
                      className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 bg-white px-2 text-xs"
                    >
                      <option value="right">Straight Right</option>
                      <option value="left">Straight Left</option>
                      <option value="down">Straight Down</option>
                      <option value="curved-right">Curved Right</option>
                      <option value="curved-down">Curved Down</option>
                    </select>
                  </div>
                )}

                {(selectedClip.shapeStyle.kind === 'badge-pill' ||
                  selectedClip.shapeStyle.kind === 'keycap' ||
                  selectedClip.shapeStyle.kind === 'cta-pill') && (
                  <div className="space-y-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">Pill / CTA / Keycap Text</label>
                      <input
                        type="text"
                        value={selectedClip.shapeStyle.sketchMeta?.badgeText ?? ''}
                        onChange={(e) =>
                          updateClip(selectedClip.id, {
                            shapeStyle: {
                              ...selectedClip.shapeStyle!,
                              sketchMeta: {
                                seed: selectedClip.shapeStyle!.sketchMeta?.seed ?? 42,
                                ...selectedClip.shapeStyle!.sketchMeta,
                                badgeText: e.target.value,
                              },
                            },
                          })
                        }
                        className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 px-2.5 text-xs"
                      />
                    </div>
                    {selectedClip.shapeStyle.kind === 'cta-pill' && (
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600">CTA Icon Preset</label>
                        <select
                          value={selectedClip.shapeStyle.sketchMeta?.ctaKind ?? 'subscribe'}
                          onChange={(e) =>
                            updateClip(selectedClip.id, {
                              shapeStyle: {
                                ...selectedClip.shapeStyle!,
                                sketchMeta: {
                                  seed: selectedClip.shapeStyle!.sketchMeta?.seed ?? 42,
                                  ...selectedClip.shapeStyle!.sketchMeta,
                                  ctaKind: e.target.value as 'welcome' | 'like' | 'subscribe' | 'comment' | 'share',
                                },
                              },
                            })
                          }
                          className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 bg-white px-2 text-xs"
                        >
                          <option value="welcome">Welcome Greeting</option>
                          <option value="like">Like (Thumbs Up)</option>
                          <option value="subscribe">Subscribe + Bell</option>
                          <option value="comment">Comment Bubble</option>
                          <option value="share">Share</option>
                        </select>
                      </div>
                    )}
                  </div>
                )}

                {(selectedClip.shapeStyle.kind === 'concept-card' ||
                  selectedClip.shapeStyle.kind === 'callout-banner' ||
                  selectedClip.shapeStyle.kind === 'before-after-card') && (
                  <div className="space-y-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">Card Header Tag</label>
                      <input
                        type="text"
                        value={selectedClip.shapeStyle.sketchMeta?.cardTitle ?? ''}
                        onChange={(e) =>
                          updateClip(selectedClip.id, {
                            shapeStyle: {
                              ...selectedClip.shapeStyle!,
                              sketchMeta: {
                                seed: selectedClip.shapeStyle!.sketchMeta?.seed ?? 42,
                                ...selectedClip.shapeStyle!.sketchMeta,
                                cardTitle: e.target.value,
                              },
                            },
                          })
                        }
                        className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 px-2.5 text-xs"
                      />
                    </div>
                    {selectedClip.shapeStyle.kind !== 'concept-card' && (
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600">Callout Tone</label>
                        <select
                          value={selectedClip.shapeStyle.sketchMeta?.cardVariant ?? 'default'}
                          onChange={(e) =>
                            updateClip(selectedClip.id, {
                              shapeStyle: {
                                ...selectedClip.shapeStyle!,
                                sketchMeta: {
                                  seed: selectedClip.shapeStyle!.sketchMeta?.seed ?? 42,
                                  ...selectedClip.shapeStyle!.sketchMeta,
                                  cardVariant: e.target.value as
                                    | 'default'
                                    | 'warning'
                                    | 'incorrect'
                                    | 'correct'
                                    | 'shortcut',
                                },
                              },
                            })
                          }
                          className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 bg-white px-2 text-xs"
                        >
                          <option value="default">Neutral / Info</option>
                          <option value="correct">Correct / Green</option>
                          <option value="incorrect">Incorrect / Red</option>
                          <option value="warning">Warning / Trap</option>
                          <option value="shortcut">Shortcut / Amber</option>
                        </select>
                      </div>
                    )}
                  </div>
                )}
                {otherSceneCount > 0 && (
                  <button
                    type="button"
                    onClick={() => handleApplyClipBulk(['boxStyle'], 'Box Style & Colors')}
                    className="w-full min-h-[32px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/80 px-2.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>
                      Apply Box Style to All{' '}
                      {effectiveBulkScope === 'all-shapes'
                        ? 'Boxes'
                        : `${selectedRoleInfo?.label ?? 'Matching Clips'}`}{' '}
                      ({bulkMatchCount})
                    </span>
                  </button>
                )}
              </div>
            )}

            {(selectedClip.type === 'image' || selectedClip.type === 'video') && (
              <div className="space-y-3 border-t border-slate-200 pt-3">
                {selectedClip.type === 'image' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-slate-900">Replace Image / Diagram</h4>
                      <button
                        type="button"
                        onClick={() => replaceFileRef.current?.click()}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        <span>Upload New</span>
                      </button>
                      <input
                        ref={replaceFileRef}
                        type="file"
                        accept="image/*,.svg"
                        onChange={async (e) => {
                          const files = e.target.files;
                          if (files && files.length > 0) {
                            const uploaded = await importMediaFiles(files);
                            if (uploaded[0]) {
                              replaceClipAsset(selectedClip.id, uploaded[0]);
                            }
                          }
                          e.target.value = '';
                        }}
                        className="hidden"
                        aria-label="Upload replacement image file"
                      />
                    </div>

                    <select
                      aria-label="Replace from library or built-in illustrations"
                      value=""
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        if (val.startsWith('asset:')) {
                          const target = assets.find((a) => a.id === val.slice(6));
                          if (target) replaceClipAsset(selectedClip.id, target);
                        } else if (val.startsWith('ill:')) {
                          const ill = EDUCATIONAL_ILLUSTRATIONS.find((i) => i.id === val.slice(4));
                          if (ill) replaceClipInlineImage(selectedClip.id, ill.name, ill.dataUrl);
                        }
                      }}
                      className="w-full min-h-[36px] rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
                    >
                      <option value="">Choose from Library / Illustrations...</option>
                      {assets
                        .filter((a) => a.type === 'image' || a.type === 'illustration')
                        .map((a) => (
                          <option key={a.id} value={`asset:${a.id}`}>
                            Library: {a.name}
                          </option>
                        ))}
                      {EDUCATIONAL_ILLUSTRATIONS.map((ill) => (
                        <option key={ill.id} value={`ill:${ill.id}`}>
                          Illustration: {ill.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <Crop className="h-3.5 w-3.5 text-blue-600" />
                      <span>Crop Edges (%)</span>
                    </h4>
                    {(selectedClip.transform.crop.top > 0 ||
                      selectedClip.transform.crop.right > 0 ||
                      selectedClip.transform.crop.bottom > 0 ||
                      selectedClip.transform.crop.left > 0) && (
                      <button
                        type="button"
                        onClick={() =>
                          updateClip(selectedClip.id, {
                            transform: {
                              ...selectedClip.transform,
                              crop: { top: 0, right: 0, bottom: 0, left: 0 },
                            },
                          })
                        }
                        className="text-[11px] font-medium text-blue-600 hover:text-blue-800"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(['top', 'bottom', 'left', 'right'] as const).map((edge) => (
                      <div key={edge}>
                        <label className="block text-[11px] font-medium capitalize text-slate-600">
                          {edge} ({selectedClip.transform.crop[edge]}%)
                        </label>
                        <input
                          type="range"
                          aria-label={`Crop ${edge}`}
                          min={0}
                          max={45}
                          step={1}
                          value={selectedClip.transform.crop[edge]}
                          onChange={(e) =>
                            updateClip(selectedClip.id, {
                              transform: {
                                ...selectedClip.transform,
                                crop: {
                                  ...selectedClip.transform.crop,
                                  [edge]: Number(e.target.value),
                                },
                              },
                            })
                          }
                          className="mt-1 w-full accent-blue-600"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Transform Box */}
            <div className="space-y-3 border-t border-slate-200 pt-3">
              <h4 className="text-xs font-bold text-slate-900">Transform &amp; Opacity</h4>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">Pos X (px)</label>
                  <input
                    type="number"
                    value={Math.round(selectedClip.transform.x)}
                    onChange={(e) =>
                      updateClip(selectedClip.id, {
                        transform: { ...selectedClip.transform, x: Number(e.target.value) },
                      })
                    }
                    className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 px-2 text-xs font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">Pos Y (px)</label>
                  <input
                    type="number"
                    value={Math.round(selectedClip.transform.y)}
                    onChange={(e) =>
                      updateClip(selectedClip.id, {
                        transform: { ...selectedClip.transform, y: Number(e.target.value) },
                      })
                    }
                    className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 px-2 text-xs font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">Scale</label>
                  <input
                    type="number"
                    step={0.05}
                    min={0.1}
                    max={4}
                    value={selectedClip.transform.scale}
                    onChange={(e) =>
                      updateClip(selectedClip.id, {
                        transform: { ...selectedClip.transform, scale: Math.max(0.1, Number(e.target.value)) },
                      })
                    }
                    className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 px-2 text-xs font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600">Rotation (°)</label>
                  <input
                    type="number"
                    min={-360}
                    max={360}
                    value={Math.round(selectedClip.transform.rotation)}
                    onChange={(e) =>
                      updateClip(selectedClip.id, {
                        transform: { ...selectedClip.transform, rotation: Number(e.target.value) },
                      })
                    }
                    className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 px-2 text-xs font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <label className="font-medium text-slate-600">Opacity</label>
                  <span className="font-mono tabular-nums text-slate-900">
                    {Math.round(selectedClip.transform.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={selectedClip.transform.opacity}
                  onChange={(e) =>
                    updateClip(selectedClip.id, {
                      transform: { ...selectedClip.transform, opacity: Number(e.target.value) },
                    })
                  }
                  className="mt-1 w-full accent-blue-600"
                />
              </div>
            </div>

            {project.scenes.length > 1 && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                    <span className="text-xs font-bold text-indigo-950">Apply to All Slides</span>
                  </div>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-700 border border-indigo-200">
                    {bulkMatchCount} matching
                  </span>
                </div>

                <div className="text-[11px] text-slate-600 flex items-center justify-between">
                  <span>Detected role:</span>
                  <span className="font-semibold text-slate-900">{selectedRoleInfo?.label}</span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBulkScope('matching-role')}
                    className={`rounded-md px-2 py-1 text-[10px] font-semibold border transition-colors ${
                      effectiveBulkScope === 'matching-role'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    Same Role ({selectedRoleInfo?.label})
                  </button>
                  {selectedClip.type === 'text' && (
                    <button
                      type="button"
                      onClick={() => setBulkScope('all-text')}
                      className={`rounded-md px-2 py-1 text-[10px] font-semibold border transition-colors ${
                        effectiveBulkScope === 'all-text'
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      All Text Across Deck
                    </button>
                  )}
                  {(selectedClip.type === 'shape' || selectedClip.type === 'overlay') && (
                    <button
                      type="button"
                      onClick={() => setBulkScope('all-shapes')}
                      className={`rounded-md px-2 py-1 text-[10px] font-semibold border transition-colors ${
                        effectiveBulkScope === 'all-shapes'
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      All Boxes Across Deck
                    </button>
                  )}
                </div>

                {selectedRoleInfo?.role === 'mcq-option-card' && (
                  <label className="flex items-start gap-2 rounded-lg border border-indigo-200/70 bg-white/80 p-2 text-[11px] text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeCorrectOptionStates}
                      onChange={(e) => setIncludeCorrectOptionStates(e.target.checked)}
                      className="mt-0.5 h-3.5 w-3.5 accent-indigo-600"
                    />
                    <span>
                      Also overwrite <strong>Correct Answer (Green)</strong> highlight cards
                    </span>
                  </label>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  {selectedClip.type === 'text' && (
                    <button
                      type="button"
                      disabled={bulkMatchCount === 0}
                      onClick={() => handleApplyClipBulk(['typography'], 'Font & Text Style')}
                      className="min-h-[30px] rounded-md border border-indigo-200 bg-white px-2 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100/70 disabled:opacity-40"
                    >
                      Sync Font &amp; Color
                    </button>
                  )}
                  {(selectedClip.type === 'shape' || selectedClip.type === 'overlay') && (
                    <button
                      type="button"
                      disabled={bulkMatchCount === 0}
                      onClick={() => handleApplyClipBulk(['boxStyle'], 'Box Style & Colors')}
                      className="min-h-[30px] rounded-md border border-indigo-200 bg-white px-2 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100/70 disabled:opacity-40"
                    >
                      Sync Box Style
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={bulkMatchCount === 0}
                    onClick={() => handleApplyClipBulk(['boxSize'], 'Width & Height')}
                    className="min-h-[30px] rounded-md border border-indigo-200 bg-white px-2 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100/70 disabled:opacity-40"
                  >
                    Sync Size (W/H)
                  </button>
                  <button
                    type="button"
                    disabled={bulkMatchCount === 0}
                    onClick={() => handleApplyClipBulk(['position'], 'Position & Opacity')}
                    className="min-h-[30px] rounded-md border border-indigo-200 bg-white px-2 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100/70 disabled:opacity-40"
                  >
                    Sync Position
                  </button>
                  <button
                    type="button"
                    disabled={bulkMatchCount === 0}
                    onClick={() => handleApplyClipBulk(['effects', 'animation'], 'Effects & Motion')}
                    className="min-h-[30px] rounded-md border border-indigo-200 bg-white px-2 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100/70 disabled:opacity-40"
                  >
                    Sync Effects &amp; Motion
                  </button>
                </div>

                <button
                  type="button"
                  disabled={bulkMatchCount === 0}
                  onClick={() =>
                    handleApplyClipBulk(
                      [
                        ...(selectedClip.type === 'text' ? (['typography'] as const) : []),
                        ...(selectedClip.type === 'shape' || selectedClip.type === 'overlay'
                          ? (['boxStyle'] as const)
                          : []),
                        'boxSize',
                        'position',
                        'effects',
                        'animation',
                      ],
                      'All Styling, Size & Motion',
                    )
                  }
                  className="w-full min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>
                    Apply All Styling &amp; Size to {bulkMatchCount} Matching{' '}
                    {bulkMatchCount === 1 ? 'Slide' : 'Slides'}
                  </span>
                </button>
              </div>
            )}
          </>
        )}

        {/* MOTION & KEYFRAMES TAB */}
        {effectiveTab === 'motion' && (
          <div className="space-y-4 border-t border-slate-200 pt-3">
            <div className="space-y-2.5">
              <h4 className="text-xs font-bold text-slate-900">Animation Preset</h4>
              <select
                aria-label="Animation preset"
                value={selectedClip.animation.preset}
                onChange={(e) =>
                  updateClip(selectedClip.id, {
                    animation: {
                      ...selectedClip.animation,
                      preset: e.target.value as TextAnimationPreset | MediaAnimationPreset,
                    },
                  })
                }
                className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
              >
                {(selectedClip.type === 'text' ? TEXT_ANIMATIONS : MEDIA_ANIMATIONS).map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <label className="text-slate-600">Animation Duration</label>
                  <span className="font-mono tabular-nums text-slate-900">
                    {selectedClip.animation.duration.toFixed(2)}s
                  </span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={3}
                  step={0.05}
                  value={selectedClip.animation.duration}
                  onChange={(e) =>
                    updateClip(selectedClip.id, {
                      animation: { ...selectedClip.animation, duration: Number(e.target.value) },
                    })
                  }
                  className="mt-1 w-full accent-blue-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600">Easing Curve</label>
                <select
                  value={selectedClip.animation.easing}
                  onChange={(e) =>
                    updateClip(selectedClip.id, {
                      animation: { ...selectedClip.animation, easing: e.target.value as EasingType },
                    })
                  }
                  className="mt-1 w-full min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                >
                  {EASING_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {project.scenes.length > 1 && (
                <button
                  type="button"
                  disabled={bulkMatchCount === 0}
                  onClick={() => handleApplyClipBulk(['animation'], 'Animation & Easing')}
                  className="w-full min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-40"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>
                    Apply Motion to All {selectedRoleInfo?.label ?? 'Matching Clips'} ({bulkMatchCount})
                  </span>
                </button>
              )}
            </div>

            {/* Keyframes Editor */}
            <div className="space-y-2.5 border-t border-slate-200 pt-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-900">Keyframes</h4>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  Clip time: {localTime.toFixed(2)}s
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Keyframe property"
                  value={kfProperty}
                  onChange={(e) => setKfProperty(e.target.value as KeyframeProperty)}
                  className="min-h-[36px] rounded-md border border-slate-200 bg-white px-2 text-xs"
                >
                  <option value="x">Position X</option>
                  <option value="y">Position Y</option>
                  <option value="scale">Scale</option>
                  <option value="rotation">Rotation</option>
                  <option value="opacity">Opacity</option>
                  {selectedClip.type === 'video' && <option value="volume">Volume</option>}
                </select>
                <select
                  aria-label="Keyframe easing"
                  value={kfEasing}
                  onChange={(e) => setKfEasing(e.target.value as EasingType)}
                  className="min-h-[36px] rounded-md border border-slate-200 bg-white px-2 text-xs"
                >
                  {EASING_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() =>
                  upsertKeyframe(selectedClip.id, {
                    id: createId('kf'),
                    time: Math.min(selectedClip.duration, Math.max(0, localTime)),
                    property: kfProperty,
                    value: getCurrentValueForProp(kfProperty),
                    easing: kfEasing,
                  })
                }
                className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-700 hover:bg-blue-100"
              >
                <Diamond className="h-3.5 w-3.5" />
                <span>Add Keyframe at {localTime.toFixed(2)}s</span>
              </button>

              {selectedClip.keyframes.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  Move the playhead, adjust a property, and add a keyframe to animate smoothly over time.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {selectedClip.keyframes.map((kf) => (
                    <div
                      key={kf.id}
                      className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px]"
                    >
                      <button
                        type="button"
                        onClick={() => seekToSeconds(selectedClip.startTime + kf.time)}
                        className="text-left font-mono tabular-nums text-slate-800 hover:text-blue-600"
                      >
                        {kf.property} = {Number(kf.value.toFixed(2))} @ {kf.time.toFixed(2)}s
                      </button>
                      <button
                        type="button"
                        onClick={() => removeKeyframe(selectedClip.id, kf.id)}
                        aria-label={`Remove keyframe ${kf.property} at ${kf.time}s`}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* VISUAL EFFECTS TAB */}
        {effectiveTab === 'effects' && (
          <div className="space-y-3 border-t border-slate-200 pt-3">
            {(
              [
                ['blur', 'Blur (px)', 0, 20, 0.5, 'px'],
                ['brightness', 'Brightness', 20, 200, 5, '%'],
                ['contrast', 'Contrast', 20, 200, 5, '%'],
                ['saturation', 'Saturation', 0, 200, 5, '%'],
                ['grayscale', 'Grayscale', 0, 100, 5, '%'],
              ] as const
            ).map(([key, label, min, max, step, unit]) => (
              <div key={key}>
                <div className="flex items-center justify-between text-xs">
                  <label className="text-slate-600">{label}</label>
                  <span className="font-mono tabular-nums text-slate-900">
                    {selectedClip.effects[key]}
                    {unit}
                  </span>
                </div>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={selectedClip.effects[key]}
                  onChange={(e) =>
                    updateClip(selectedClip.id, {
                      effects: { ...selectedClip.effects, [key]: Number(e.target.value) },
                    })
                  }
                  className="mt-1 w-full accent-blue-600"
                />
              </div>
            ))}

            <label className="flex items-center justify-between rounded-lg border border-slate-200 p-2.5 text-xs font-medium text-slate-700 cursor-pointer">
              <span>Drop Shadow</span>
              <input
                type="checkbox"
                checked={selectedClip.effects.shadow}
                onChange={(e) =>
                  updateClip(selectedClip.id, {
                    effects: { ...selectedClip.effects, shadow: e.target.checked },
                  })
                }
                className="h-4 w-4 accent-blue-600"
              />
            </label>

            {(selectedClip.type === 'image' || selectedClip.type === 'video') && (
              <div>
                <label className="block text-[11px] font-medium text-slate-600">
                  Notebook Photo Decoration
                </label>
                <select
                  value={selectedClip.effects.frameDecoration ?? 'none'}
                  onChange={(e) =>
                    updateClip(selectedClip.id, {
                      effects: {
                        ...selectedClip.effects,
                        frameDecoration: e.target.value as 'none' | 'taped' | 'paperclip' | 'sketch-border',
                      },
                    })
                  }
                  className="mt-1 w-full min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                >
                  <option value="none">None</option>
                  <option value="taped">Masking Tape Corners</option>
                  <option value="paperclip">Silver Paperclip</option>
                  <option value="sketch-border">Sketchy Ink Border</option>
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() =>
                updateClip(selectedClip.id, {
                  effects: {
                    blur: 0,
                    brightness: 100,
                    contrast: 100,
                    saturation: 100,
                    grayscale: 0,
                    shadow: false,
                    shadowColor: 'rgba(15, 23, 42, 0.28)',
                    shadowBlur: 24,
                  },
                })
              }
              className="w-full min-h-[36px] rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Reset Effects
            </button>

            {project.scenes.length > 1 && (
              <button
                type="button"
                disabled={bulkMatchCount === 0}
                onClick={() => handleApplyClipBulk(['effects'], 'Visual Effects')}
                className="w-full min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-40"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>
                  Apply Effects to All {selectedRoleInfo?.label ?? 'Matching Clips'} ({bulkMatchCount})
                </span>
              </button>
            )}
          </div>
        )}

        {/* AUDIO TAB */}
        {effectiveTab === 'audio' && (
          <div className="space-y-3.5 border-t border-slate-200 pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900">Audio Mixing</span>
              <button
                type="button"
                onClick={() =>
                  updateClip(selectedClip.id, {
                    audio: { ...selectedClip.audio, muted: !selectedClip.audio.muted },
                  })
                }
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium ${
                  selectedClip.audio.muted
                    ? 'border-red-200 bg-red-50 text-red-700'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                {selectedClip.audio.muted ? (
                  <>
                    <VolumeX className="h-3.5 w-3.5" />
                    <span>Muted</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>Active</span>
                  </>
                )}
              </button>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <label className="text-slate-600">Volume</label>
                <span className="font-mono tabular-nums text-slate-900">
                  {Math.round(selectedClip.audio.volume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                value={selectedClip.audio.volume}
                onChange={(e) =>
                  updateClip(selectedClip.id, {
                    audio: { ...selectedClip.audio, volume: Number(e.target.value) },
                  })
                }
                className="mt-1 w-full accent-blue-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-600">Fade In (s)</label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  step={0.2}
                  value={selectedClip.audio.fadeIn}
                  onChange={(e) =>
                    updateClip(selectedClip.id, {
                      audio: { ...selectedClip.audio, fadeIn: Math.max(0, Number(e.target.value)) },
                    })
                  }
                  className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 px-2 text-xs font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600">Fade Out (s)</label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  step={0.2}
                  value={selectedClip.audio.fadeOut}
                  onChange={(e) =>
                    updateClip(selectedClip.id, {
                      audio: { ...selectedClip.audio, fadeOut: Math.max(0, Number(e.target.value)) },
                    })
                  }
                  className="mt-1 w-full min-h-[36px] rounded-md border border-slate-200 px-2 text-xs font-mono tabular-nums"
                />
              </div>
            </div>

            <label className="flex items-center justify-between rounded-lg border border-slate-200 p-2.5 text-xs font-medium text-slate-700 cursor-pointer">
              <span>Loop Background Audio</span>
              <input
                type="checkbox"
                checked={selectedClip.audio.loop}
                onChange={(e) =>
                  updateClip(selectedClip.id, {
                    audio: { ...selectedClip.audio, loop: e.target.checked },
                  })
                }
                className="h-4 w-4 accent-blue-600"
              />
            </label>

            {selectedClip.type === 'audio' && (
              <div className="space-y-2 border-t border-slate-200 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900">Volume Keyframes</span>
                  <button
                    type="button"
                    onClick={() =>
                      upsertKeyframe(selectedClip.id, {
                        id: createId('kf'),
                        time: Math.min(selectedClip.duration, Math.max(0, localTime)),
                        property: 'volume',
                        value: selectedClip.audio.volume,
                        easing: 'ease-in-out',
                      })
                    }
                    className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    <Diamond className="h-3 w-3" />
                    <span>+ Vol @ {localTime.toFixed(1)}s</span>
                  </button>
                </div>
                {selectedClip.keyframes
                  .filter((k) => k.property === 'volume')
                  .map((kf) => (
                    <div
                      key={kf.id}
                      className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px]"
                    >
                      <button
                        type="button"
                        onClick={() => seekToSeconds(selectedClip.startTime + kf.time)}
                        className="font-mono tabular-nums text-slate-800 hover:text-blue-600"
                      >
                        vol {Math.round(kf.value * 100)}% @ {kf.time.toFixed(2)}s
                      </button>
                      <button
                        type="button"
                        onClick={() => removeKeyframe(selectedClip.id, kf.id)}
                        aria-label={`Remove volume keyframe at ${kf.time}s`}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
              </div>
            )}

            {selectedClip.ttsMeta && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                <p className="font-semibold text-slate-800">Narration Metadata</p>
                <p className="mt-1 text-slate-600 line-clamp-3">&ldquo;{selectedClip.ttsMeta.text}&rdquo;</p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Voice: {selectedClip.ttsMeta.voiceId} ({selectedClip.ttsMeta.engine})
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
