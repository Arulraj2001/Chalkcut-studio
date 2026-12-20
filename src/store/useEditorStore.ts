import { create } from 'zustand';
import {
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_VISUAL_EFFECTS,
  type AspectRatio,
  type Clip,
  type EditorMode,
  type Keyframe,
  type McqDeckConfig,
  type McqQuestionItem,
  type McqThemeId,
  type MediaAsset,
  type Project,
  type ProjectSettings,
  type Scene,
  type ShapeKind,
  type SlideAnnotationStroke,
  type SlideLayoutKind,
  type TrackRole,
  type TransitionType,
  type TtsMetadata,
  type TtsTimedSegment,
} from '../types/project';
import {
  applyStaggeredTimingToClips,
  buildProjectFromDeckPlan,
  relayoutSceneClips,
} from '../engine/notebookLayoutBuilder';
import {
  buildBaseMcqProjectShell,
  buildMcqQuestionSceneAndClips,
  buildMcqScoreSummarySceneAndClips,
  synthesizeMcqSceneAudioBundle,
  type SynthesizedMcqSceneAudio,
} from '../engine/mcqSceneBuilder';
import { synthesizeCountdownWav } from '../engine/audioSynth';
import {
  applySceneStyleToAllScenes,
  applyStyleToMatchingClips,
  type BulkPropertyCategory,
  type BulkTargetScope,
  type SceneBulkField,
} from '../engine/bulkStyleEngine';
import { generatePiperNarration } from '../engine/piperTtsEngine';
import type { ContentLanguage, GeneratedDeckPlan } from '../engine/textToSlidesEngine';
import {
  createId,
  framesToSeconds,
  getProjectDuration,
  getSceneAtTime,
  MIN_CLIP_DURATION,
  MIN_SCENE_DURATION,
  recalculateSceneTimings,
  roundTime,
  secondsToFrames,
  splitClipAtTime,
} from '../engine/timelineMath';
import {
  buildSceneFromTemplate,
  createEmptyProject,
  makeIllustrationClip,
  makeShapeClip,
  makeTextClip,
  PROJECT_TEMPLATES,
  type SceneTemplateKind,
} from '../data/templates';
import {
  deleteMediaAssetRecord,
  deleteProjectRecord,
  exportProjectToPortableBundle,
  importLocalFileAsAsset,
  importProjectFromPortableFile,
  listMediaAssets,
  listProjects,
  resolveAssetUrl,
  revokeAssetUrl,
  saveGeneratedAudioBlobAsAsset,
  saveGeneratedImageBlobAsAsset,
  saveMediaAsset,
  saveProject,
} from '../storage/localStorageManager';

export interface ToastNotice {
  id: string;
  kind: 'info' | 'success' | 'error';
  message: string;
}

const MAX_HISTORY = 40;
const ACTIVE_PROJECT_SESSION_KEY = 'chalkcut_last_open_project_id';

let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingAutosaveProject: Project | null = null;

export function flushPendingAutosave(): void {
  if (autosaveTimer && pendingAutosaveProject) {
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
    const toSave = pendingAutosaveProject;
    pendingAutosaveProject = null;
    void saveProject(toSave);
  }
}

interface EditorState {
  isHydrated: boolean;
  storageError: string | null;
  projects: Project[];
  assets: MediaAsset[];
  assetUrlMap: Record<string, string>;

  // Active workspace state
  activeProjectId: string | null;
  editorMode: EditorMode;
  activeSceneId: string | null;
  selectedClipIds: string[];
  currentFrame: number;
  isPlaying: boolean;
  timelineZoom: number; // pixels per second (30..240)
  snapEnabled: boolean;
  autosaveStatus: 'saved' | 'saving' | 'error';

  // Undo / Redo stacks for active project
  past: Project[];
  future: Project[];

  // UI feedback
  toasts: ToastNotice[];

  // Lifecycle
  hydrate: () => Promise<void>;
  pushToast: (kind: ToastNotice['kind'], message: string) => void;
  dismissToast: (id: string) => void;

  // Project management
  createProject: (params: {
    name: string;
    aspectRatio: AspectRatio;
    fps: number;
    backgroundColor: string;
    resolutionScale?: '1080p' | '720p';
    templateId?: string;
  }) => Promise<Project>;
  openProject: (projectId: string) => void;
  closeProject: () => void;
  renameProject: (projectId: string, name: string) => Promise<void>;
  duplicateProject: (projectId: string) => Promise<void>;
  deleteProject: (projectId: string) => Promise<void>;
  updateProjectSettings: (partial: Partial<ProjectSettings> & { name?: string; description?: string }) => void;
  exportProjectBackup: (projectId: string) => Promise<void>;
  importProjectBackup: (file: File) => Promise<void>;

  // Mode & Playback
  setEditorMode: (mode: EditorMode) => void;
  setActiveSceneId: (sceneId: string) => void;
  setSelectedClipIds: (ids: string[]) => void;
  toggleClipSelection: (clipId: string, additive: boolean) => void;
  setCurrentFrame: (frame: number) => void;
  seekToSeconds: (seconds: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setTimelineZoom: (zoom: number) => void;
  setSnapEnabled: (enabled: boolean) => void;

  // Undo / Redo
  undo: () => void;
  redo: () => void;
  pushHistorySnapshot: (beforeProject: Project) => void;

  // Scene mutations (shared model)
  addSceneFromTemplate: (kind: SceneTemplateKind) => void;
  insertBlankSceneAt: (insertIndex: number, theme?: 'white' | 'chalkboard' | 'dot-grid' | 'ruled' | 'graph', durationSec?: number) => void;
  updateSceneAnnotations: (sceneId: string, annotations: SlideAnnotationStroke[]) => void;
  duplicateScene: (sceneId: string) => void;
  deleteScene: (sceneId: string) => void;
  reorderScene: (sceneId: string, direction: -1 | 1) => void;
  updateScene: (sceneId: string, patch: Partial<Scene>) => void;
  relayoutScene: (sceneId: string, targetLayout: SlideLayoutKind) => void;
  createProjectFromTextDeck: (params: {
    plan: GeneratedDeckPlan;
    aspectRatio: AspectRatio;
    fps: number;
    language: ContentLanguage;
    interSlidePauseSec: number;
    captions?: Project['settings']['captions'];
    narrations: Array<{
      sceneIndex: number;
      blob: Blob;
      duration: number;
      engine: TtsMetadata['engine'];
      voiceId: string;
      speakingSpeed: number;
      text: string;
      segments?: TtsTimedSegment[];
    }>;
  }) => Promise<Project>;
  createProjectFromSyncedDeck: (params: {
    name: string;
    aspectRatio: AspectRatio;
    fps: number;
    transitionType: TransitionType;
    transitionDuration: number;
    captionsEnabled: boolean;
    slides: Array<{
      title: string;
      text: string;
      notes?: string;
      blob: Blob;
      width: number;
      height: number;
      startSec: number;
      durationSec: number;
      annotations?: SlideAnnotationStroke[];
    }>;
    audioBlob: Blob;
    audioDurationSec: number;
    transcriptSegments?: TtsTimedSegment[];
    audioName?: string;
  }) => Promise<Project>;
  regenerateSceneNarration: (params: {
    sceneId: string;
    text: string;
    voiceId: string;
    speakingSpeed: number;
    cloudApiKey?: string;
  }) => Promise<{ warning?: string; duration: number }>;
  createProjectFromMcqDeck: (params: {
    name: string;
    items: McqQuestionItem[];
    mcqConfig: McqDeckConfig;
    aspectRatio: AspectRatio;
    fps: number;
    language: ContentLanguage;
    voiceId: string;
    speakingSpeed: number;
    sceneAudios: SynthesizedMcqSceneAudio[];
    summaryNarration?: { blob: Blob; duration: number; voiceId: string; segments?: TtsTimedSegment[] };
  }) => Promise<Project>;
  rebuildMcqScene: (params: {
    sceneId: string;
    updatedMeta: McqQuestionItem;
    themeId?: McqThemeId;
    timerStyle?: 'ring' | 'bar';
    regenerateAudio?: boolean;
    voiceId?: string;
    speakingSpeed?: number;
  }) => Promise<void>;

  // Clip mutations (shared model)
  addTextToActiveScene: (presetText?: string, startTimeOverride?: number) => void;
  addShapeToActiveScene: (
    kind: ShapeKind,
    fill?: string,
    startTimeOverride?: number,
    ctaOptions?: { ctaKind: 'welcome' | 'like' | 'subscribe' | 'comment' | 'share'; label?: string },
  ) => void;
  addIllustrationToActiveScene: (name: string, dataUrl: string) => void;
  addAssetAsClip: (asset: MediaAsset, options?: { trackId?: TrackRole; startTime?: number; sceneId?: string }) => void;
  updateClip: (clipId: string, patch: Partial<Clip>, recordHistory?: boolean) => void;
  moveOrResizeClip: (
    clipId: string,
    patch: { startTime?: number; duration?: number; trackId?: TrackRole; trimStart?: number },
    recordHistory?: boolean,
  ) => void;
  splitSelectedClipAtPlayhead: () => void;
  duplicateSelectedClips: () => void;
  deleteSelectedClips: () => void;
  batchUpdateSelectedClips: (patch: { opacity?: number; duration?: number; muted?: boolean }) => void;
  applyClipPropertiesToAll: (params: {
    sourceClipId: string;
    scope: BulkTargetScope;
    categories: BulkPropertyCategory[];
    includeCorrectOptionStates?: boolean;
  }) => number;
  applySceneStyleToAll: (params: {
    sourceSceneId: string;
    fields: SceneBulkField[];
  }) => number;
  applyMcqSettingsToAll: (params: {
    timerSeconds?: number;
    themeId?: McqThemeId;
    stages?: McqQuestionItem['stages'];
  }) => number;
  replaceClipAsset: (clipId: string, asset: MediaAsset) => void;
  replaceClipInlineImage: (clipId: string, name: string, dataUrl: string) => void;
  upsertKeyframe: (clipId: string, kf: Keyframe) => void;
  removeKeyframe: (clipId: string, kfId: string) => void;

  // Track controls
  toggleTrackMute: (trackId: TrackRole) => void;
  toggleTrackLock: (trackId: TrackRole) => void;
  toggleTrackVisibility: (trackId: TrackRole) => void;

  // Media Library
  importMediaFiles: (files: FileList | File[]) => Promise<MediaAsset[]>;
  renameAsset: (assetId: string, name: string) => Promise<void>;
  getAssetUsageCount: (assetId: string) => number;
  deleteAsset: (assetId: string, detachClips?: boolean) => Promise<void>;
  saveGeneratedAudioAsset: (
    blob: Blob,
    name: string,
    category: 'narration' | 'music' | 'sfx',
    durationHint?: number,
  ) => Promise<MediaAsset>;
}

function getActiveProjectFromState(state: EditorState): Project | undefined {
  if (!state.activeProjectId) return undefined;
  return state.projects.find((p) => p.id === state.activeProjectId);
}

export const useEditorStore = create<EditorState>((set, get) => {
  const scheduleAutosave = (project: Project) => {
    set({ autosaveStatus: 'saving' });
    pendingAutosaveProject = project;
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(async () => {
      autosaveTimer = null;
      const target = pendingAutosaveProject ?? project;
      pendingAutosaveProject = null;
      try {
        await saveProject(target);
        set({ autosaveStatus: 'saved', storageError: null });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to autosave project locally.';
        set({ autosaveStatus: 'error', storageError: msg });
        get().pushToast('error', msg);
      }
    }, 350);
  };

  const commitProjectMutation = (mutator: (proj: Project) => Project, recordHistory = true) => {
    const state = get();
    const current = getActiveProjectFromState(state);
    if (!current) return;

    const updated = mutator(current);
    const stamped: Project = {
      ...updated,
      updatedAt: Date.now(),
    };

    const nextProjects = state.projects.map((p) => (p.id === stamped.id ? stamped : p));
    const nextPast = recordHistory
      ? [...state.past.slice(-(MAX_HISTORY - 1)), current]
      : state.past;

    set({
      projects: nextProjects,
      past: nextPast,
      future: recordHistory ? [] : state.future,
    });
    scheduleAutosave(stamped);
  };

  return {
    isHydrated: false,
    storageError: null,
    projects: [],
    assets: [],
    assetUrlMap: {},

    activeProjectId: null,
    editorMode: 'simple',
    activeSceneId: null,
    selectedClipIds: [],
    currentFrame: 0,
    isPlaying: false,
    timelineZoom: 80,
    snapEnabled: true,
    autosaveStatus: 'saved',

    past: [],
    future: [],
    toasts: [],

    pushToast: (kind, message) => {
      const id = createId('toast');
      set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, message }] }));
      setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }, 4500);
    },

    dismissToast: (id) => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    },

    hydrate: async () => {
      try {
        const [projects, assets] = await Promise.all([listProjects(), listMediaAssets()]);
        const urlMap: Record<string, string> = {};
        for (const asset of assets) {
          const url = await resolveAssetUrl(asset);
          if (url) urlMap[asset.id] = url;
        }

        let initialProjectId: string | null = null;
        let initialSceneId: string | null = null;

        // Check URL ?autostart=1 or crash/refresh recovery session key
        const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
        const lastOpened = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(ACTIVE_PROJECT_SESSION_KEY) : null;

        if (lastOpened && projects.some((p) => p.id === lastOpened)) {
          initialProjectId = lastOpened;
          initialSceneId = projects.find((p) => p.id === lastOpened)?.scenes[0]?.id ?? null;
        } else if (params?.get('autostart') === '1') {
          if (projects.length > 0) {
            initialProjectId = projects[0].id;
            initialSceneId = projects[0].scenes[0]?.id ?? null;
          } else {
            const starter = PROJECT_TEMPLATES[0].build('16:9');
            await saveProject(starter);
            projects.unshift(starter);
            initialProjectId = starter.id;
            initialSceneId = starter.scenes[0]?.id ?? null;
          }
        }

        set({
          isHydrated: true,
          projects,
          assets,
          assetUrlMap: urlMap,
          activeProjectId: initialProjectId,
          activeSceneId: initialSceneId,
          storageError: null,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load local IndexedDB storage.';
        set({ isHydrated: true, storageError: msg });
      }
    },

    createProject: async ({ name, aspectRatio, fps, backgroundColor, resolutionScale, templateId }) => {
      let project: Project;
      if (templateId) {
        const blueprint = PROJECT_TEMPLATES.find((t) => t.id === templateId);
        if (blueprint) {
          project = blueprint.build(aspectRatio);
          if (name.trim()) project.name = name.trim();
          project.settings.fps = fps || 30;
          project.settings.backgroundColor = backgroundColor || '#FFFFFF';
          if (resolutionScale === '720p') {
            project.settings.defaultExportResolution = '720p';
          }
        } else {
          project = createEmptyProject({ name, aspectRatio, fps, backgroundColor, resolutionScale });
        }
      } else {
        project = createEmptyProject({ name, aspectRatio, fps, backgroundColor, resolutionScale });
      }

      await saveProject(project);
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(ACTIVE_PROJECT_SESSION_KEY, project.id);
      }

      const firstScene = project.scenes[0];
      const settledSec = firstScene ? Math.min(1.1, firstScene.duration * 0.25) : 0;

      set((s) => ({
        projects: [project, ...s.projects],
        activeProjectId: project.id,
        activeSceneId: firstScene?.id ?? null,
        selectedClipIds: [],
        currentFrame: secondsToFrames(settledSec, project.settings.fps),
        isPlaying: false,
        past: [],
        future: [],
      }));
      get().pushToast('success', `Created "${project.name}" locally.`);
      return project;
    },

    openProject: (projectId) => {
      const project = get().projects.find((p) => p.id === projectId);
      if (!project) return;
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(ACTIVE_PROJECT_SESSION_KEY, projectId);
      }
      const firstScene = project.scenes[0];
      const settledSec = firstScene ? Math.min(1.1, firstScene.duration * 0.25) : 0;
      set({
        activeProjectId: projectId,
        activeSceneId: firstScene?.id ?? null,
        selectedClipIds: [],
        currentFrame: secondsToFrames(settledSec, project.settings.fps),
        isPlaying: false,
        past: [],
        future: [],
      });
    },

    closeProject: () => {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem(ACTIVE_PROJECT_SESSION_KEY);
      }
      set({
        activeProjectId: null,
        activeSceneId: null,
        selectedClipIds: [],
        currentFrame: 0,
        isPlaying: false,
        past: [],
        future: [],
      });
    },

    renameProject: async (projectId, name) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const target = get().projects.find((p) => p.id === projectId);
      if (!target) return;
      const updated = { ...target, name: trimmed, updatedAt: Date.now() };
      await saveProject(updated);
      set((s) => ({
        projects: s.projects.map((p) => (p.id === projectId ? updated : p)),
      }));
    },

    duplicateProject: async (projectId) => {
      const source = get().projects.find((p) => p.id === projectId);
      if (!source) return;
      const now = Date.now();
      const copy: Project = {
        ...JSON.parse(JSON.stringify(source)),
        id: createId('proj'),
        name: `${source.name} (Copy)`,
        createdAt: now,
        updatedAt: now,
      };
      await saveProject(copy);
      set((s) => ({ projects: [copy, ...s.projects] }));
      get().pushToast('success', `Duplicated "${source.name}".`);
    },

    deleteProject: async (projectId) => {
      const target = get().projects.find((p) => p.id === projectId);
      await deleteProjectRecord(projectId);
      set((s) => ({
        projects: s.projects.filter((p) => p.id !== projectId),
        activeProjectId: s.activeProjectId === projectId ? null : s.activeProjectId,
      }));
      if (target) {
        get().pushToast('info', `Deleted "${target.name}" from browser storage.`);
      }
    },

    updateProjectSettings: (partial) => {
      commitProjectMutation((proj) => {
        const nextWidth = partial.width ?? proj.settings.width;
        const nextHeight = partial.height ?? proj.settings.height;
        const sx = proj.settings.width > 0 ? nextWidth / proj.settings.width : 1;
        const sy = proj.settings.height > 0 ? nextHeight / proj.settings.height : 1;
        const dimsChanged = sx !== 1 || sy !== 1;
        const fontScale = Math.min(sx, sy);

        return {
          ...proj,
          name: partial.name !== undefined ? partial.name : proj.name,
          description: partial.description !== undefined ? partial.description : proj.description,
          settings: {
            ...proj.settings,
            ...(partial.width !== undefined ? { width: partial.width } : {}),
            ...(partial.height !== undefined ? { height: partial.height } : {}),
            ...(partial.fps !== undefined ? { fps: partial.fps } : {}),
            ...(partial.aspectRatio !== undefined ? { aspectRatio: partial.aspectRatio } : {}),
            ...(partial.backgroundColor !== undefined ? { backgroundColor: partial.backgroundColor } : {}),
            ...(partial.defaultExportResolution !== undefined ? { defaultExportResolution: partial.defaultExportResolution } : {}),
            ...(partial.defaultLanguage !== undefined ? { defaultLanguage: partial.defaultLanguage } : {}),
          },
          clips: dimsChanged
            ? proj.clips.map((c) => {
                if (c.type === 'audio') return c;
                return {
                  ...c,
                  transform: {
                    ...c.transform,
                    x: Math.round(c.transform.x * sx),
                    y: Math.round(c.transform.y * sy),
                    width: Math.max(40, Math.round(c.transform.width * sx)),
                    height: Math.max(24, Math.round(c.transform.height * sy)),
                  },
                  textStyle: c.textStyle
                    ? { ...c.textStyle, fontSize: Math.max(14, Math.round(c.textStyle.fontSize * fontScale)) }
                    : undefined,
                };
              })
            : proj.clips,
        };
      });
    },

    exportProjectBackup: async (projectId) => {
      const project = get().projects.find((p) => p.id === projectId);
      if (!project) return;
      const bundle = await exportProjectToPortableBundle(project, get().assets);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.chalkcut.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const omitted = bundle.assets.filter((e) => e.asset.storageBackend !== 'inline' && !e.dataUrl).length;
      if (omitted > 0) {
        get().pushToast(
          'info',
          `Exported "${project.name}" backup (${omitted} media file(s) >12 MB were omitted from JSON).`,
        );
      } else {
        get().pushToast('success', `Exported portable backup for "${project.name}".`);
      }
    },

    importProjectBackup: async (file) => {
      try {
        const { project, importedAssets } = await importProjectFromPortableFile(file);
        const nextUrlMap = { ...get().assetUrlMap };
        for (const asset of importedAssets) {
          const url = await resolveAssetUrl(asset);
          if (url) nextUrlMap[asset.id] = url;
        }
        set((s) => ({
          projects: [project, ...s.projects],
          assets: [...importedAssets, ...s.assets],
          assetUrlMap: nextUrlMap,
        }));
        get().pushToast('success', `Imported "${project.name}" locally.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to import project file.';
        get().pushToast('error', msg);
      }
    },

    setEditorMode: (mode) => {
      const state = get();
      const proj = getActiveProjectFromState(state);
      if (proj) {
        const currentSec = framesToSeconds(state.currentFrame, proj.settings.fps);
        const sceneAtPlayhead = getSceneAtTime(proj.scenes, currentSec);
        set({
          editorMode: mode,
          isPlaying: false,
          activeSceneId: sceneAtPlayhead?.id ?? state.activeSceneId ?? proj.scenes[0]?.id ?? null,
        });
      } else {
        set({ editorMode: mode, isPlaying: false });
      }
    },

    setActiveSceneId: (sceneId) => {
      const proj = getActiveProjectFromState(get());
      const scene = proj?.scenes.find((s) => s.id === sceneId);
      if (!scene || !proj) return;
      const settledOffset = Math.min(1.1, scene.duration * 0.25);
      set({
        activeSceneId: sceneId,
        currentFrame: secondsToFrames(scene.startTime + settledOffset, proj.settings.fps),
        selectedClipIds: [],
        isPlaying: false,
      });
    },

    setSelectedClipIds: (ids) => set({ selectedClipIds: ids }),

    toggleClipSelection: (clipId, additive) => {
      set((s) => {
        if (!additive) return { selectedClipIds: [clipId] };
        const exists = s.selectedClipIds.includes(clipId);
        return {
          selectedClipIds: exists
            ? s.selectedClipIds.filter((id) => id !== clipId)
            : [...s.selectedClipIds, clipId],
        };
      });
    },

    setCurrentFrame: (frame) => {
      const proj = getActiveProjectFromState(get());
      if (!proj) return;
      const maxFrame = Math.max(0, secondsToFrames(getProjectDuration(proj), proj.settings.fps) - 1);
      const clamped = Math.max(0, Math.min(maxFrame, Math.round(frame)));
      const scene = getSceneAtTime(proj.scenes, framesToSeconds(clamped, proj.settings.fps));
      set({
        currentFrame: clamped,
        activeSceneId: scene?.id ?? get().activeSceneId,
      });
    },

    seekToSeconds: (seconds) => {
      const proj = getActiveProjectFromState(get());
      if (!proj) return;
      get().setCurrentFrame(secondsToFrames(seconds, proj.settings.fps));
    },

    setIsPlaying: (playing) => set({ isPlaying: playing }),
    setTimelineZoom: (zoom) => set({ timelineZoom: Math.max(30, Math.min(240, zoom)) }),
    setSnapEnabled: (enabled) => set({ snapEnabled: enabled }),

    undo: () => {
      const state = get();
      const current = getActiveProjectFromState(state);
      if (!current || state.past.length === 0) return;
      const previous = state.past[state.past.length - 1];
      set({
        projects: state.projects.map((p) => (p.id === previous.id ? previous : p)),
        past: state.past.slice(0, -1),
        future: [current, ...state.future].slice(0, MAX_HISTORY),
        selectedClipIds: [],
      });
      scheduleAutosave(previous);
    },

    redo: () => {
      const state = get();
      const current = getActiveProjectFromState(state);
      if (!current || state.future.length === 0) return;
      const next = state.future[0];
      set({
        projects: state.projects.map((p) => (p.id === next.id ? next : p)),
        past: [...state.past, current].slice(-MAX_HISTORY),
        future: state.future.slice(1),
        selectedClipIds: [],
      });
      scheduleAutosave(next);
    },

    pushHistorySnapshot: (beforeProject) => {
      const state = get();
      const current = getActiveProjectFromState(state);
      if (!current || current.id !== beforeProject.id) return;
      if (current === beforeProject) return;
      set({
        past: [...state.past.slice(-(MAX_HISTORY - 1)), beforeProject],
        future: [],
      });
      scheduleAutosave(current);
    },

    addSceneFromTemplate: (kind) => {
      const proj = getActiveProjectFromState(get());
      if (!proj) return;
      const totalEnd = proj.scenes.reduce((sum, s) => sum + s.duration, 0);
      const { scene, clips } = buildSceneFromTemplate(
        kind,
        roundTime(totalEnd),
        proj.scenes.length,
        proj.settings.width,
        proj.settings.height,
      );
      commitProjectMutation((p) => ({
        ...p,
        scenes: recalculateSceneTimings([...p.scenes, scene]),
        clips: [...p.clips, ...clips],
      }));
      set({
        activeSceneId: scene.id,
        currentFrame: secondsToFrames(scene.startTime, proj.settings.fps),
        selectedClipIds: [],
      });
    },

    duplicateScene: (sceneId) => {
      const proj = getActiveProjectFromState(get());
      if (!proj) return;
      const idx = proj.scenes.findIndex((s) => s.id === sceneId);
      if (idx === -1) return;
      const original = proj.scenes[idx];
      const newSceneId = createId('scene');
      const copiedScene: Scene = {
        ...original,
        id: newSceneId,
        title: `${original.title} (Copy)`,
      };

      const nextScenesRaw = [...proj.scenes];
      nextScenesRaw.splice(idx + 1, 0, copiedScene);
      const nextScenes = recalculateSceneTimings(nextScenesRaw);
      const inserted = nextScenes[idx + 1];

      // Shift clips belonging to scenes after idx
      const oldStartById = new Map(proj.scenes.map((s) => [s.id, s.startTime]));
      const newStartById = new Map(nextScenes.map((s) => [s.id, s.startTime]));

      const shiftedClips = proj.clips.map((clip) => {
        if (clip.sceneId && oldStartById.has(clip.sceneId)) {
          const delta = (newStartById.get(clip.sceneId) ?? 0) - (oldStartById.get(clip.sceneId) ?? 0);
          return delta !== 0 ? { ...clip, startTime: roundTime(clip.startTime + delta) } : clip;
        }
        return clip;
      });

      const clonedClips: Clip[] = proj.clips
        .filter((c) => c.sceneId === sceneId)
        .map((c) => ({
          ...JSON.parse(JSON.stringify(c)),
          id: createId('clip'),
          sceneId: newSceneId,
          startTime: roundTime(inserted.startTime + (c.startTime - original.startTime)),
        }));

      const clonedAudio = clonedClips.find((c) => c.type === 'audio' && c.trackId === 'A1');
      const finalScenes = nextScenes.map((s) =>
        s.id === newSceneId
          ? { ...s, narrationClipId: clonedAudio ? clonedAudio.id : undefined }
          : s,
      );

      commitProjectMutation((p) => ({
        ...p,
        scenes: finalScenes,
        clips: [...shiftedClips, ...clonedClips],
      }));
      set({
        activeSceneId: newSceneId,
        currentFrame: secondsToFrames(inserted.startTime, proj.settings.fps),
      });
    },

    deleteScene: (sceneId) => {
      const proj = getActiveProjectFromState(get());
      if (!proj || proj.scenes.length <= 1) {
        get().pushToast('info', 'A project must contain at least one scene.');
        return;
      }
      const remainingRaw = proj.scenes.filter((s) => s.id !== sceneId);
      const nextScenes = recalculateSceneTimings(remainingRaw);
      const oldStartById = new Map(proj.scenes.map((s) => [s.id, s.startTime]));
      const newStartById = new Map(nextScenes.map((s) => [s.id, s.startTime]));

      const nextClips = proj.clips
        .filter((c) => c.sceneId !== sceneId)
        .map((c) => {
          if (c.sceneId && oldStartById.has(c.sceneId) && newStartById.has(c.sceneId)) {
            const delta = (newStartById.get(c.sceneId) ?? 0) - (oldStartById.get(c.sceneId) ?? 0);
            return delta !== 0 ? { ...c, startTime: roundTime(Math.max(0, c.startTime + delta)) } : c;
          }
          return c;
        });

      commitProjectMutation((p) => ({
        ...p,
        scenes: nextScenes,
        clips: nextClips,
      }));
      set({
        activeSceneId: nextScenes[0].id,
        currentFrame: 0,
        selectedClipIds: [],
      });
    },

    reorderScene: (sceneId, direction) => {
      const proj = getActiveProjectFromState(get());
      if (!proj) return;
      const idx = proj.scenes.findIndex((s) => s.id === sceneId);
      const targetIdx = idx + direction;
      if (idx === -1 || targetIdx < 0 || targetIdx >= proj.scenes.length) return;

      const arr = [...proj.scenes];
      const [moved] = arr.splice(idx, 1);
      arr.splice(targetIdx, 0, moved);
      const nextScenes = recalculateSceneTimings(arr);

      const oldStartById = new Map(proj.scenes.map((s) => [s.id, s.startTime]));
      const newStartById = new Map(nextScenes.map((s) => [s.id, s.startTime]));

      const nextClips = proj.clips.map((c) => {
        if (c.sceneId && oldStartById.has(c.sceneId) && newStartById.has(c.sceneId)) {
          const delta = (newStartById.get(c.sceneId) ?? 0) - (oldStartById.get(c.sceneId) ?? 0);
          return delta !== 0 ? { ...c, startTime: roundTime(Math.max(0, c.startTime + delta)) } : c;
        }
        return c;
      });

      commitProjectMutation((p) => ({
        ...p,
        scenes: nextScenes,
        clips: nextClips,
      }));
      const newSceneStart = newStartById.get(sceneId) ?? 0;
      set({ currentFrame: secondsToFrames(newSceneStart, proj.settings.fps) });
    },

    updateScene: (sceneId, patch) => {
      const proj = getActiveProjectFromState(get());
      if (!proj) return;
      const oldScene = proj.scenes.find((s) => s.id === sceneId);
      if (!oldScene) return;

      const updatedRaw = proj.scenes.map((s) =>
        s.id === sceneId
          ? {
              ...s,
              ...patch,
              duration: patch.duration !== undefined ? Math.max(MIN_SCENE_DURATION, roundTime(patch.duration)) : s.duration,
            }
          : s,
      );
      const nextScenes = recalculateSceneTimings(updatedRaw);
      const oldStartById = new Map(proj.scenes.map((s) => [s.id, s.startTime]));
      const newStartById = new Map(nextScenes.map((s) => [s.id, s.startTime]));
      const newScene = nextScenes.find((s) => s.id === sceneId)!;
      const durationChanged = newScene.duration !== oldScene.duration;

      const nextClips = proj.clips.map((c) => {
        if (c.type !== 'audio' && c.sceneId === sceneId && durationChanged) {
          // If visual clip spanned the whole old scene, stretch/shrink it along with the scene
          const wasFullSpan = Math.abs(c.startTime - oldScene.startTime) < 0.05 && Math.abs(c.duration - oldScene.duration) < 0.05;
          if (wasFullSpan) {
            return { ...c, duration: newScene.duration };
          }
          const maxAllowed = Math.max(MIN_CLIP_DURATION, newScene.startTime + newScene.duration - c.startTime);
          return c.duration > maxAllowed ? { ...c, duration: roundTime(maxAllowed) } : c;
        }
        if (c.sceneId && oldStartById.has(c.sceneId) && newStartById.has(c.sceneId)) {
          const delta = (newStartById.get(c.sceneId) ?? 0) - (oldStartById.get(c.sceneId) ?? 0);
          return delta !== 0 ? { ...c, startTime: roundTime(Math.max(0, c.startTime + delta)) } : c;
        }
        return c;
      });

      commitProjectMutation((p) => ({
        ...p,
        scenes: nextScenes,
        clips: nextClips,
      }));
    },

    insertBlankSceneAt: (insertIndex, theme = 'white', durationSec = 6) => {
      const proj = getActiveProjectFromState(get());
      if (!proj) return;
      const safeIdx = Math.max(0, Math.min(proj.scenes.length, insertIndex));
      const sceneId = createId('scene');
      const bgColor = theme === 'chalkboard' ? '#0F2A1D' : theme === 'ruled' ? '#FFFDF7' : '#FFFFFF';
      const paperTheme =
        theme === 'dot-grid'
          ? 'spiral-dotgrid'
          : theme === 'ruled'
            ? 'spiral-lined'
            : theme === 'graph'
              ? 'study-spread'
              : 'clean';
      const newScene: Scene = {
        id: sceneId,
        title: theme === 'chalkboard' ? 'Chalkboard Slide' : 'Blank Whiteboard Slide',
        order: safeIdx,
        startTime: 0,
        duration: roundTime(Math.max(2, durationSec)),
        backgroundColor: bgColor,
        transitionIn: { type: 'crossfade', duration: 0.35 },
        paperTheme,
      };
      const rawScenes = [...proj.scenes];
      rawScenes.splice(safeIdx, 0, newScene);
      const nextScenes = recalculateSceneTimings(rawScenes).map((s, idx, arr) => ({
        ...s,
        slideNumber: idx + 1,
        totalSlides: arr.length,
      }));
      const oldStarts = new Map(proj.scenes.map((s) => [s.id, s.startTime]));
      const newStarts = new Map(nextScenes.map((s) => [s.id, s.startTime]));
      const shiftedClips = proj.clips.map((c) => {
        if (c.sceneId && oldStarts.has(c.sceneId) && newStarts.has(c.sceneId)) {
          const delta = (newStarts.get(c.sceneId) ?? 0) - (oldStarts.get(c.sceneId) ?? 0);
          return delta !== 0 ? { ...c, startTime: roundTime(Math.max(0, c.startTime + delta)) } : c;
        }
        return c;
      });
      commitProjectMutation((p) => ({
        ...p,
        scenes: nextScenes,
        clips: shiftedClips,
      }));
      set({ activeSceneId: sceneId, selectedClipIds: [] });
      get().pushToast('success', `Inserted blank ${theme} slide at position ${safeIdx + 1}.`);
    },

    updateSceneAnnotations: (sceneId, annotations) => {
      commitProjectMutation((p) => ({
        ...p,
        scenes: p.scenes.map((s) =>
          s.id === sceneId ? { ...s, annotations: annotations.length > 0 ? annotations : undefined } : s,
        ),
      }));
    },

    relayoutScene: (sceneId, targetLayout) => {
      const proj = getActiveProjectFromState(get());
      if (!proj) return;
      const scene = proj.scenes.find((s) => s.id === sceneId);
      if (!scene) return;
      const sceneClips = proj.clips.filter((c) => c.sceneId === sceneId);
      const otherClips = proj.clips.filter((c) => c.sceneId !== sceneId);
      const rebuilt = relayoutSceneClips({
        scene,
        sceneClips,
        targetLayout,
        width: proj.settings.width,
        height: proj.settings.height,
      });
      commitProjectMutation((p) => ({
        ...p,
        scenes: p.scenes.map((s) => (s.id === sceneId ? { ...s, layoutKind: targetLayout } : s)),
        clips: [...otherClips, ...rebuilt],
      }));
      set({ selectedClipIds: [] });
    },

    createProjectFromTextDeck: async ({
      plan,
      aspectRatio,
      fps,
      language,
      interSlidePauseSec,
      captions,
      narrations,
    }) => {
      const baseProject = buildProjectFromDeckPlan({
        plan,
        aspectRatio,
        fps,
        language,
        interSlidePauseSec,
      });
      if (captions) {
        baseProject.settings.captions = captions;
      }

      const narrationByIdx = new Map(narrations.map((n) => [n.sceneIndex, n]));
      const updatedScenesRaw: Scene[] = baseProject.scenes.map((scene, idx) => {
        const nar = narrationByIdx.get(idx);
        return nar
          ? { ...scene, duration: roundTime(Math.max(2, nar.duration + interSlidePauseSec)) }
          : scene;
      });
      const syncedScenes = recalculateSceneTimings(updatedScenesRaw);
      const syncedClips: Clip[] = [];
      const createdAssetIds: string[] = [];

      for (let idx = 0; idx < syncedScenes.length; idx++) {
        const scene = syncedScenes[idx];
        const origVisuals = baseProject.clips.filter((c) => c.sceneId === scene.id && c.type !== 'audio');
        const nar = narrationByIdx.get(idx);
        const staggeredVisuals = applyStaggeredTimingToClips(origVisuals, scene.startTime, scene.duration, nar?.segments);
        syncedClips.push(...staggeredVisuals);
        if (nar) {
          const asset = await get().saveGeneratedAudioAsset(
            nar.blob,
            `Slide ${idx + 1}: ${scene.title.slice(0, 24)}`,
            'narration',
            nar.duration,
          );
          createdAssetIds.push(asset.id);
          const audioClipId = createId('clip');
          scene.narrationClipId = audioClipId;
          syncedClips.push({
            id: audioClipId,
            trackId: 'A1',
            sceneId: scene.id,
            type: 'audio',
            name: `Narration: ${scene.title.slice(0, 28)}`,
            startTime: scene.startTime,
            duration: roundTime(nar.duration),
            trimStart: 0,
            assetId: asset.id,
            transform: {
              x: 0,
              y: 0,
              width: 100,
              height: 100,
              scale: 1,
              rotation: 0,
              opacity: 1,
              crop: { top: 0, right: 0, bottom: 0, left: 0 },
            },
            animation: { preset: 'none', duration: 0, easing: 'linear' },
            effects: { ...DEFAULT_VISUAL_EFFECTS },
            keyframes: [],
            audio: { ...DEFAULT_AUDIO_SETTINGS, volume: 1 },
            ttsMeta: {
              text: nar.text,
              voiceId: nar.voiceId,
              engine: nar.engine,
              generatedAt: Date.now(),
              speakingSpeed: nar.speakingSpeed,
              segments: nar.segments,
            },
          });
        }
      }

      const finalProject: Project = {
        ...baseProject,
        scenes: syncedScenes,
        clips: syncedClips,
        assetIds: createdAssetIds,
      };

      await saveProject(finalProject);
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(ACTIVE_PROJECT_SESSION_KEY, finalProject.id);
      }

      const firstScene = finalProject.scenes[0];
      const settledSec = firstScene ? Math.min(1.1, firstScene.duration * 0.25) : 0;

      set((s) => ({
        projects: [finalProject, ...s.projects],
        activeProjectId: finalProject.id,
        editorMode: 'simple',
        activeSceneId: firstScene?.id ?? null,
        selectedClipIds: [],
        currentFrame: secondsToFrames(settledSec, finalProject.settings.fps),
        isPlaying: false,
        past: [],
        future: [],
      }));
      get().pushToast('success', `Generated "${finalProject.name}" (${finalProject.scenes.length} slides) locally.`);
      return finalProject;
    },

    createProjectFromSyncedDeck: async ({
      name,
      aspectRatio,
      fps,
      transitionType,
      transitionDuration,
      captionsEnabled,
      slides,
      audioBlob,
      audioDurationSec,
      transcriptSegments,
      audioName,
    }) => {
      if (slides.length === 0) throw new Error('At least one slide is required.');
      const baseProject = createEmptyProject({
        name: name.trim() || 'Synced Presentation',
        aspectRatio,
        fps,
        backgroundColor: '#0F172A',
        resolutionScale: '1080p',
      });
      const cw = baseProject.settings.width;
      const ch = baseProject.settings.height;

      const audioAsset = await get().saveGeneratedAudioAsset(
        audioBlob,
        audioName || `${name.slice(0, 28)} Voice-Over`,
        'narration',
        audioDurationSec,
      );

      const createdAssetIds: string[] = [audioAsset.id];
      const nextScenes: Scene[] = [];
      const nextClips: Clip[] = [];
      const safeSegs = transcriptSegments ?? [];

      for (let i = 0; i < slides.length; i++) {
        const sl = slides[i];
        const imgSaved = await saveGeneratedImageBlobAsAsset(
          sl.blob,
          `Slide ${i + 1}: ${sl.title.slice(0, 26)}`,
          sl.width || cw,
          sl.height || ch,
        );
        createdAssetIds.push(imgSaved.asset.id);
        set((s) => ({
          assets: [imgSaved.asset, ...s.assets],
          assetUrlMap: { ...s.assetUrlMap, [imgSaved.asset.id]: imgSaved.objectUrl },
        }));

        const sceneId = createId('scene');
        const audioClipId = createId('clip');
        const sceneDur = roundTime(Math.max(1.0, sl.durationSec));
        const trimStart = roundTime(Math.max(0, Math.min(audioDurationSec - 0.1, sl.startSec)));

        // Collect transcript text overlapping this slide for narration metadata / captions fallback
        const slideSegs = safeSegs.filter(
          (seg) => seg.endOffsetSec > trimStart + 0.05 && seg.startOffsetSec < trimStart + sceneDur - 0.05,
        );
        const slideScript = slideSegs.map((s) => s.text).join(' ').trim() || sl.notes?.trim() || sl.text?.trim() || sl.title;

        nextScenes.push({
          id: sceneId,
          title: sl.title || `Slide ${i + 1}`,
          order: i,
          startTime: 0,
          duration: sceneDur,
          backgroundColor: '#0F172A',
          transitionIn:
            i === 0 || transitionType === 'none'
              ? { type: 'none', duration: 0 }
              : { type: transitionType, duration: Math.min(transitionDuration, Math.max(0.2, sceneDur * 0.25)) },
          notes: sl.notes || sl.text || undefined,
          slideNumber: i + 1,
          totalSlides: slides.length,
          narrationScript: slideScript,
          narrationPauseAfter: 0,
          narrationClipId: audioClipId,
          annotations: sl.annotations && sl.annotations.length > 0 ? sl.annotations : undefined,
        });

        // Compute fit dimensions preserving aspect ratio cleanly on 1080p canvas
        const imgAspect = (sl.width || cw) / Math.max(1, sl.height || ch);
        const canvasAspect = cw / Math.max(1, ch);
        let drawW = cw;
        let drawH = ch;
        if (imgAspect > canvasAspect) {
          drawH = Math.round(cw / imgAspect);
        } else {
          drawW = Math.round(ch * imgAspect);
        }

        // Visual clip will be updated after recalculateSceneTimings sets exact startTime
        nextClips.push({
          id: createId('clip'),
          trackId: 'V1',
          sceneId,
          type: 'image',
          name: `Slide ${i + 1}: ${sl.title.slice(0, 26)}`,
          startTime: 0,
          duration: sceneDur,
          trimStart: 0,
          assetId: imgSaved.asset.id,
          transform: {
            x: cw / 2,
            y: ch / 2,
            width: drawW,
            height: drawH,
            scale: 1,
            rotation: 0,
            opacity: 1,
            crop: { top: 0, right: 0, bottom: 0, left: 0 },
          },
          animation: { preset: 'none', duration: 0, easing: 'linear' },
          effects: { ...DEFAULT_VISUAL_EFFECTS },
          keyframes: [],
          audio: { ...DEFAULT_AUDIO_SETTINGS, muted: true },
        });

        nextClips.push({
          id: audioClipId,
          trackId: 'A1',
          sceneId,
          type: 'audio',
          name: `Voice-Over: Slide ${i + 1}`,
          startTime: 0,
          duration: sceneDur,
          trimStart,
          trimEnd: roundTime(Math.min(audioDurationSec, trimStart + sceneDur)),
          assetId: audioAsset.id,
          transform: {
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            scale: 1,
            rotation: 0,
            opacity: 1,
            crop: { top: 0, right: 0, bottom: 0, left: 0 },
          },
          animation: { preset: 'none', duration: 0, easing: 'linear' },
          effects: { ...DEFAULT_VISUAL_EFFECTS },
          keyframes: [],
          audio: { ...DEFAULT_AUDIO_SETTINGS, volume: 1 },
          ttsMeta: {
            text: slideScript,
            voiceId: 'human-recording',
            engine: 'human-recording',
            generatedAt: Date.now(),
            segments: slideSegs.length > 0 ? slideSegs : undefined,
          },
        });
      }

      const syncedScenes = recalculateSceneTimings(nextScenes);
      const startByScene = new Map(syncedScenes.map((s) => [s.id, s.startTime]));
      const syncedClips = nextClips.map((c) => ({
        ...c,
        startTime: c.sceneId ? (startByScene.get(c.sceneId) ?? 0) : 0,
      }));

      const finalProject: Project = {
        ...baseProject,
        description: `Synced ${slides.length}-slide presentation with mastered human voice-over.`,
        scenes: syncedScenes,
        clips: syncedClips,
        assetIds: createdAssetIds,
        settings: {
          ...baseProject.settings,
          captions: {
            enabled: captionsEnabled && safeSegs.length > 0,
            position: 'bottom',
            fontSize: 'md',
            style: 'pill',
          },
        },
      };

      await saveProject(finalProject);
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(ACTIVE_PROJECT_SESSION_KEY, finalProject.id);
      }

      const firstScene = finalProject.scenes[0];
      set((s) => ({
        projects: [finalProject, ...s.projects],
        activeProjectId: finalProject.id,
        editorMode: 'simple',
        activeSceneId: firstScene?.id ?? null,
        selectedClipIds: [],
        currentFrame: 0,
        isPlaying: false,
        past: [],
        future: [],
      }));
      get().pushToast('success', `Built "${finalProject.name}" (${slides.length} synced slides) — ready to export!`);
      return finalProject;
    },

    regenerateSceneNarration: async ({ sceneId, text, voiceId, speakingSpeed, cloudApiKey }) => {
      const proj = getActiveProjectFromState(get());
      if (!proj) throw new Error('No active project');
      const scene = proj.scenes.find((s) => s.id === sceneId);
      if (!scene) throw new Error('Scene not found');

      const result = await generatePiperNarration(text, voiceId, undefined, {
        speakingSpeed,
        cloudApiKey,
      });

      const asset = await get().saveGeneratedAudioAsset(
        result.blob,
        `Slide ${scene.order + 1}: ${scene.title.slice(0, 24)}`,
        'narration',
        result.duration,
      );

      const pause = scene.narrationPauseAfter ?? 0.6;
      const newDuration = roundTime(Math.max(MIN_SCENE_DURATION, result.duration + pause));
      const newAudioClipId = createId('clip');

      commitProjectMutation((p) => {
        const oldStartById = new Map(p.scenes.map((s) => [s.id, s.startTime]));
        const nextScenesRaw = p.scenes.map((s) =>
          s.id === sceneId
            ? {
                ...s,
                duration: newDuration,
                narrationScript: text,
                notes: text,
                narrationClipId: newAudioClipId,
              }
            : s,
        );
        const nextScenes = recalculateSceneTimings(nextScenesRaw);
        const newStartById = new Map(nextScenes.map((s) => [s.id, s.startTime]));
        const targetScene = nextScenes.find((s) => s.id === sceneId)!;

        // Remove old narration clip for this scene
        const filteredClips = p.clips.filter(
          (c) => !(c.type === 'audio' && c.trackId === 'A1' && (c.sceneId === sceneId || c.id === scene.narrationClipId)),
        );

        const targetVisuals = filteredClips.filter((c) => c.sceneId === sceneId && c.type !== 'audio');
        const restClips = filteredClips
          .filter((c) => c.sceneId !== sceneId)
          .map((c) => {
            if (c.sceneId && oldStartById.has(c.sceneId) && newStartById.has(c.sceneId)) {
              const delta = (newStartById.get(c.sceneId) ?? 0) - (oldStartById.get(c.sceneId) ?? 0);
              return delta !== 0 ? { ...c, startTime: roundTime(Math.max(0, c.startTime + delta)) } : c;
            }
            return c;
          });

        const restaggeredVisuals = applyStaggeredTimingToClips(
          targetVisuals,
          targetScene.startTime,
          targetScene.duration,
        );

        const newAudioClip: Clip = {
          id: newAudioClipId,
          trackId: 'A1',
          sceneId,
          type: 'audio',
          name: `Narration: ${targetScene.title.slice(0, 28)}`,
          startTime: targetScene.startTime,
          duration: roundTime(result.duration),
          trimStart: 0,
          assetId: asset.id,
          transform: {
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            scale: 1,
            rotation: 0,
            opacity: 1,
            crop: { top: 0, right: 0, bottom: 0, left: 0 },
          },
          animation: { preset: 'none', duration: 0, easing: 'linear' },
          effects: { ...DEFAULT_VISUAL_EFFECTS },
          keyframes: [],
          audio: { ...DEFAULT_AUDIO_SETTINGS, volume: 1 },
          ttsMeta: {
            text,
            voiceId,
            engine: result.engine,
            generatedAt: Date.now(),
            speakingSpeed,
            segments: result.segments,
          },
        };

        return {
          ...p,
          scenes: nextScenes,
          clips: [...restClips, ...restaggeredVisuals, newAudioClip],
          assetIds: p.assetIds.includes(asset.id) ? p.assetIds : [...p.assetIds, asset.id],
        };
      });

      return { warning: result.warning, duration: result.duration };
    },

    createProjectFromMcqDeck: async ({
      name,
      items,
      mcqConfig,
      aspectRatio,
      fps,
      language,
      voiceId,
      speakingSpeed,
      sceneAudios,
      summaryNarration,
    }) => {
      const builtScenes: Scene[] = [];
      const builtClips: Clip[] = [];
      const createdAssetIds: string[] = [];
      let cursor = 0;

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const sceneId = createId('scene');
        const audioBundle = sceneAudios[i];
        const built = buildMcqQuestionSceneAndClips({
          item,
          index: i,
          totalQuestions: items.length,
          sceneId,
          startTime: cursor,
          aspectRatio,
          themeId: mcqConfig.themeId,
          timerStyle: mcqConfig.timerStyle,
          scoring: mcqConfig.scoring,
          language,
          stageDurations: audioBundle?.stageDurations,
        });

        builtScenes.push(built.scene);
        builtClips.push(...built.clips);

        if (audioBundle?.narrationBlob && audioBundle.narrationDuration > 0.1) {
          const asset = await get().saveGeneratedAudioAsset(
            audioBundle.narrationBlob,
            `MCQ ${i + 1} Voice-Over`,
            'narration',
            audioBundle.narrationDuration,
          );
          createdAssetIds.push(asset.id);
          const a1Id = createId('clip');
          built.scene.narrationClipId = a1Id;
          builtClips.push({
            id: a1Id,
            trackId: 'A1',
            sceneId,
            type: 'audio',
            name: `Q${i + 1} Narration`,
            startTime: built.scene.startTime,
            duration: roundTime(audioBundle.narrationDuration),
            trimStart: 0,
            assetId: asset.id,
            transform: { x: 0, y: 0, width: 100, height: 100, scale: 1, rotation: 0, opacity: 1, crop: { top: 0, right: 0, bottom: 0, left: 0 } },
            animation: { preset: 'none', duration: 0, easing: 'linear' },
            effects: { ...DEFAULT_VISUAL_EFFECTS },
            keyframes: [],
            audio: { ...DEFAULT_AUDIO_SETTINGS, volume: 1 },
            ttsMeta: {
              text: audioBundle.transcript,
              voiceId,
              engine: audioBundle.narrationEngine,
              generatedAt: Date.now(),
              speakingSpeed,
              segments: audioBundle.narrationSegments,
            },
          });
        }

        if (built.timerWindow && (item.tickSound || item.finalBeepSec > 0 || item.stages.answerReveal)) {
          const cdWav =
            audioBundle?.countdownBlob && audioBundle.countdownDuration > 0
              ? { blob: audioBundle.countdownBlob, duration: audioBundle.countdownDuration }
              : synthesizeCountdownWav({
                  durationSec: built.timerWindow.duration,
                  tickEnabled: item.tickSound,
                  finalWarningSec: item.finalBeepSec,
                  revealChime: item.stages.answerReveal,
                });
          const sfxAsset = await get().saveGeneratedAudioAsset(
            cdWav.blob,
            `Q${i + 1} Countdown SFX`,
            'sfx',
            cdWav.duration,
          );
          createdAssetIds.push(sfxAsset.id);
          builtClips.push({
            id: createId('clip'),
            trackId: 'A3',
            sceneId,
            type: 'audio',
            name: `Q${i + 1} Timer SFX`,
            startTime: built.timerWindow.startTime,
            duration: roundTime(cdWav.duration),
            trimStart: 0,
            assetId: sfxAsset.id,
            transform: { x: 0, y: 0, width: 100, height: 100, scale: 1, rotation: 0, opacity: 1, crop: { top: 0, right: 0, bottom: 0, left: 0 } },
            animation: { preset: 'none', duration: 0, easing: 'linear' },
            effects: { ...DEFAULT_VISUAL_EFFECTS },
            keyframes: [],
            audio: { ...DEFAULT_AUDIO_SETTINGS, volume: 0.72 },
          });
        }

        cursor += built.scene.duration;
      }

      if (mcqConfig.scoring.enabled && mcqConfig.scoring.includeScoreSummary) {
        const sumDur = summaryNarration ? Math.max(4.5, summaryNarration.duration + 0.5) : 5.5;
        const sumBuilt = buildMcqScoreSummarySceneAndClips({
          items,
          scoring: mcqConfig.scoring,
          aspectRatio,
          themeId: mcqConfig.themeId,
          language,
          startTime: cursor,
          orderIndex: builtScenes.length,
          durationSec: sumDur,
        });
        builtScenes.push(sumBuilt.scene);
        builtClips.push(...sumBuilt.clips);

        if (summaryNarration) {
          const sumAsset = await get().saveGeneratedAudioAsset(
            summaryNarration.blob,
            'MCQ Score Summary Voice',
            'narration',
            summaryNarration.duration,
          );
          createdAssetIds.push(sumAsset.id);
          const a1Sum = createId('clip');
          sumBuilt.scene.narrationClipId = a1Sum;
          builtClips.push({
            id: a1Sum,
            trackId: 'A1',
            sceneId: sumBuilt.scene.id,
            type: 'audio',
            name: 'Score Summary Narration',
            startTime: sumBuilt.scene.startTime,
            duration: roundTime(summaryNarration.duration),
            trimStart: 0,
            assetId: sumAsset.id,
            transform: { x: 0, y: 0, width: 100, height: 100, scale: 1, rotation: 0, opacity: 1, crop: { top: 0, right: 0, bottom: 0, left: 0 } },
            animation: { preset: 'none', duration: 0, easing: 'linear' },
            effects: { ...DEFAULT_VISUAL_EFFECTS },
            keyframes: [],
            audio: { ...DEFAULT_AUDIO_SETTINGS, volume: 1 },
            ttsMeta: {
              text: sumBuilt.script,
              voiceId: summaryNarration.voiceId,
              engine: 'piper-onnx',
              generatedAt: Date.now(),
              speakingSpeed,
              segments: summaryNarration.segments,
            },
          });
        }
      }

      const finalProject = buildBaseMcqProjectShell({
        name,
        aspectRatio,
        fps,
        language,
        mcqConfig,
        scenes: builtScenes,
        clips: builtClips,
      });
      finalProject.assetIds = createdAssetIds;

      await saveProject(finalProject);
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(ACTIVE_PROJECT_SESSION_KEY, finalProject.id);
      }

      const firstScene = finalProject.scenes[0];
      const settledSec = firstScene ? Math.min(1.1, firstScene.duration * 0.2) : 0;
      set((s) => ({
        projects: [finalProject, ...s.projects],
        activeProjectId: finalProject.id,
        editorMode: 'simple',
        activeSceneId: firstScene?.id ?? null,
        selectedClipIds: [],
        currentFrame: secondsToFrames(settledSec, finalProject.settings.fps),
        isPlaying: false,
        past: [],
        future: [],
      }));
      get().pushToast('success', `Generated MCQ video "${finalProject.name}" (${finalProject.scenes.length} scenes).`);
      return finalProject;
    },

    rebuildMcqScene: async ({
      sceneId,
      updatedMeta,
      themeId,
      timerStyle,
      regenerateAudio = false,
      voiceId,
      speakingSpeed = 1,
    }) => {
      const proj = getActiveProjectFromState(get());
      if (!proj) return;
      const targetIdx = proj.scenes.findIndex((s) => s.id === sceneId);
      if (targetIdx === -1) return;
      const targetScene = proj.scenes[targetIdx];
      const mcqScenes = proj.scenes.filter((s) => Boolean(s.mcqMeta));
      const mcqIdx = mcqScenes.findIndex((s) => s.id === sceneId);
      const qIndex = mcqIdx >= 0 ? mcqIdx : targetIdx;
      const totalQ = Math.max(1, mcqScenes.length);

      const resolvedTheme = themeId ?? targetScene.mcqThemeId ?? proj.mcqConfig?.themeId ?? 'competitive-exam';
      const resolvedTimerStyle = timerStyle ?? targetScene.mcqTimerStyle ?? proj.mcqConfig?.timerStyle ?? 'ring';
      const scoring = proj.mcqConfig?.scoring ?? {
        enabled: false,
        pointsPerCorrect: 1,
        negativeMark: 0,
        showRunningBadge: false,
        includeScoreSummary: false,
      };
      const existingA1 = proj.clips.find((c) => c.sceneId === sceneId && c.trackId === 'A1');
      const useVoiceId = voiceId ?? existingA1?.ttsMeta?.voiceId ?? 'en_US-hfc_female-medium';
      const lang = proj.settings.defaultLanguage ?? 'en';

      let audioBundle: SynthesizedMcqSceneAudio | undefined;
      if (regenerateAudio) {
        let storedKey: string | undefined;
        try {
          storedKey = localStorage.getItem('chalkcut_optional_gemini_key') ?? undefined;
        } catch {
          storedKey = undefined;
        }
        audioBundle = await synthesizeMcqSceneAudioBundle({
          item: updatedMeta,
          index: qIndex,
          totalQuestions: totalQ,
          language: lang,
          voiceId: useVoiceId,
          speakingSpeed,
          cloudApiKey: storedKey,
        });
      }

      const built = buildMcqQuestionSceneAndClips({
        item: updatedMeta,
        index: qIndex,
        totalQuestions: totalQ,
        sceneId,
        startTime: targetScene.startTime,
        aspectRatio: proj.settings.aspectRatio,
        themeId: resolvedTheme,
        timerStyle: resolvedTimerStyle,
        scoring,
        language: lang,
        stageDurations: audioBundle?.stageDurations,
      });

      const oldDuration = targetScene.duration;
      const newDuration = built.scene.duration;
      const deltaDur = roundTime(newDuration - oldDuration);
      const newAssetIds: string[] = [];
      const extraAudioClips: Clip[] = [];

      if (audioBundle?.narrationBlob) {
        const a1Asset = await get().saveGeneratedAudioAsset(
          audioBundle.narrationBlob,
          `MCQ ${qIndex + 1} Voice-Over`,
          'narration',
          audioBundle.narrationDuration,
        );
        newAssetIds.push(a1Asset.id);
        const a1Id = createId('clip');
        built.scene.narrationClipId = a1Id;
        extraAudioClips.push({
          id: a1Id,
          trackId: 'A1',
          sceneId,
          type: 'audio',
          name: `Q${qIndex + 1} Narration`,
          startTime: built.scene.startTime,
          duration: roundTime(audioBundle.narrationDuration),
          trimStart: 0,
          assetId: a1Asset.id,
          transform: { x: 0, y: 0, width: 100, height: 100, scale: 1, rotation: 0, opacity: 1, crop: { top: 0, right: 0, bottom: 0, left: 0 } },
          animation: { preset: 'none', duration: 0, easing: 'linear' },
          effects: { ...DEFAULT_VISUAL_EFFECTS },
          keyframes: [],
          audio: { ...DEFAULT_AUDIO_SETTINGS, volume: 1 },
          ttsMeta: {
            text: audioBundle.transcript,
            voiceId: useVoiceId,
            engine: audioBundle.narrationEngine,
            generatedAt: Date.now(),
            speakingSpeed,
            segments: audioBundle.narrationSegments,
          },
        });
      } else if (existingA1) {
        extraAudioClips.push(existingA1);
        built.scene.narrationClipId = existingA1.id;
      }

      if (built.timerWindow && (updatedMeta.tickSound || updatedMeta.finalBeepSec > 0 || updatedMeta.stages.answerReveal)) {
        const cdWav = audioBundle?.countdownBlob
          ? { blob: audioBundle.countdownBlob, duration: audioBundle.countdownDuration }
          : synthesizeCountdownWav({
              durationSec: built.timerWindow.duration,
              tickEnabled: updatedMeta.tickSound,
              finalWarningSec: updatedMeta.finalBeepSec,
              revealChime: updatedMeta.stages.answerReveal,
            });
        const sfxAsset = await get().saveGeneratedAudioAsset(
          cdWav.blob,
          `Q${qIndex + 1} Countdown SFX`,
          'sfx',
          cdWav.duration,
        );
        newAssetIds.push(sfxAsset.id);
        extraAudioClips.push({
          id: createId('clip'),
          trackId: 'A3',
          sceneId,
          type: 'audio',
          name: `Q${qIndex + 1} Timer SFX`,
          startTime: built.timerWindow.startTime,
          duration: roundTime(cdWav.duration),
          trimStart: 0,
          assetId: sfxAsset.id,
          transform: { x: 0, y: 0, width: 100, height: 100, scale: 1, rotation: 0, opacity: 1, crop: { top: 0, right: 0, bottom: 0, left: 0 } },
          animation: { preset: 'none', duration: 0, easing: 'linear' },
          effects: { ...DEFAULT_VISUAL_EFFECTS },
          keyframes: [],
          audio: { ...DEFAULT_AUDIO_SETTINGS, volume: 0.72 },
        });
      }

      commitProjectMutation((p) => {
        const nextScenesRaw = p.scenes.map((s) => (s.id === sceneId ? built.scene : s));
        const nextScenes = recalculateSceneTimings(nextScenesRaw);
        const subsequentIds = new Set(p.scenes.slice(targetIdx + 1).map((s) => s.id));
        const untouchedClips = p.clips
          .filter((c) => c.sceneId !== sceneId)
          .map((c) =>
            c.sceneId && subsequentIds.has(c.sceneId)
              ? { ...c, startTime: roundTime(Math.max(0, c.startTime + deltaDur)) }
              : c,
          );
        return {
          ...p,
          scenes: nextScenes,
          clips: [...untouchedClips, ...built.clips, ...extraAudioClips],
          assetIds: Array.from(new Set([...p.assetIds, ...newAssetIds])),
        };
      });
      get().pushToast('success', 'Updated MCQ scene & synchronized timeline.');
    },

    addTextToActiveScene: (presetText, startTimeOverride) => {
      const state = get();
      const proj = getActiveProjectFromState(state);
      if (!proj) return;
      const scene = proj.scenes.find((s) => s.id === state.activeSceneId) ?? proj.scenes[0];
      if (!scene) return;
      const startTime =
        startTimeOverride !== undefined ? roundTime(Math.max(0, startTimeOverride)) : scene.startTime;

      const clip = makeTextClip({
        sceneId: scene.id,
        name: 'Text Layer',
        text: presetText ?? 'New Heading Text',
        startTime,
        duration: scene.duration,
        x: proj.settings.width / 2,
        y: proj.settings.height / 2,
        width: Math.round(proj.settings.width * 0.6),
        height: Math.round(proj.settings.height * 0.14),
        fontSize: Math.round(Math.min(proj.settings.width, proj.settings.height) * 0.055),
      });

      commitProjectMutation((p) => ({
        ...p,
        clips: [...p.clips, clip],
      }));
      set({ selectedClipIds: [clip.id] });
    },

    addShapeToActiveScene: (kind, fill = '#DBEAFE', startTimeOverride, ctaOptions) => {
      const state = get();
      const proj = getActiveProjectFromState(state);
      if (!proj) return;
      const scene = proj.scenes.find((s) => s.id === state.activeSceneId) ?? proj.scenes[0];
      if (!scene) return;
      const startTime =
        startTimeOverride !== undefined ? roundTime(Math.max(0, startTimeOverride)) : scene.startTime;

      const isCta = kind === 'cta-pill';
      const ctaKind = ctaOptions?.ctaKind ?? 'subscribe';
      const ctaDefaults: Record<
        NonNullable<typeof ctaOptions>['ctaKind'],
        { name: string; fill: string; stroke: string; text: string }
      > = {
        welcome: { name: 'Welcome Greeting', fill: '#EEF2FF', stroke: '#4F46E5', text: 'WELCOME LEARNERS!' },
        like: { name: 'Like CTA Button', fill: '#EFF6FF', stroke: '#2563EB', text: 'LIKE THIS LESSON' },
        subscribe: { name: 'Subscribe + Bell CTA', fill: '#DC2626', stroke: '#991B1B', text: 'SUBSCRIBE' },
        comment: { name: 'Comment CTA Prompt', fill: '#FFFBEB', stroke: '#D97706', text: 'COMMENT BELOW' },
        share: { name: 'Share CTA Pill', fill: '#ECFDF5', stroke: '#059669', text: 'SHARE VIDEO' },
      };
      const isSketch =
        kind.startsWith('sketch-') || kind === 'highlighter' || kind === 'sticky-note' || kind === 'stamp' || isCta;
      const resolvedStroke = isCta
        ? ctaDefaults[ctaKind].stroke
        : kind === 'sketch-circle' || kind === 'sketch-arrow'
          ? '#DC2626'
          : kind === 'stamp'
            ? '#15803D'
            : kind === 'sketch-box'
              ? '#0F172A'
              : '#2563EB';
      const resolvedFill = isCta
        ? fill || ctaDefaults[ctaKind].fill
        : kind === 'sketch-box' || kind === 'sketch-circle' || kind === 'sketch-arrow' || kind === 'sketch-underline'
          ? 'transparent'
          : fill;

      const clip = makeShapeClip({
        sceneId: scene.id,
        name: isCta
          ? ctaDefaults[ctaKind].name
          : kind === 'circle'
            ? 'Circle Shape'
            : kind === 'arrow'
              ? 'Pointer Arrow'
              : kind === 'callout'
                ? 'Callout Box'
                : kind === 'sketch-circle'
                  ? 'Red Sketch Circle'
                  : kind === 'sketch-arrow'
                    ? 'Sketch Arrow'
                    : kind === 'sketch-box'
                      ? 'Sketch Box'
                      : kind === 'highlighter'
                        ? 'Yellow Highlighter'
                        : kind === 'sticky-note'
                          ? 'Sticky Note'
                          : kind === 'stamp'
                            ? 'Key Stamp'
                            : 'Shape Layer',
        kind,
        startTime,
        duration: scene.duration,
        x: proj.settings.width / 2,
        y: isCta ? Math.round(proj.settings.height * 0.8) : proj.settings.height / 2,
        trackId: isCta ? 'V4' : 'V2',
        width:
          kind === 'divider' || kind === 'sketch-underline'
            ? 380
            : kind === 'highlighter'
              ? 460
              : isCta
                ? 360
                : kind === 'sketch-arrow'
                  ? 220
                  : 340,
        height:
          kind === 'divider' || kind === 'sketch-underline'
            ? 20
            : kind === 'highlighter'
              ? 56
              : isCta
                ? 88
                : kind === 'arrow' || kind === 'sketch-arrow'
                  ? 90
                  : kind === 'stamp'
                    ? 120
                    : 220,
        fill: resolvedFill,
        stroke: resolvedStroke,
        strokeWidth: kind === 'callout' || isSketch ? 3.5 : 0,
      });

      if (isSketch && clip.shapeStyle) {
        clip.shapeStyle.sketchMeta = {
          seed: Math.floor(Math.random() * 90000) + 100,
          roughness: 1.8,
          doubleStroke: kind === 'sketch-box',
          arrowDirection: kind === 'sketch-arrow' ? 'curved-right' : undefined,
          stampText: kind === 'stamp' ? 'KEY FACT!' : undefined,
          ctaKind: isCta ? ctaKind : undefined,
          badgeText: isCta ? (ctaOptions?.label || ctaDefaults[ctaKind].text) : undefined,
          tiltDeg: kind === 'sticky-note' ? -3 : kind === 'stamp' ? -11 : undefined,
        };
        clip.animation = {
          preset: kind === 'highlighter' ? 'highlight-wipe' : kind === 'sticky-note' || kind === 'stamp' || isCta ? 'pop-up' : 'draw-on',
          duration: 0.7,
          easing: 'ease-out',
        };
      }

      commitProjectMutation((p) => ({
        ...p,
        clips: [...p.clips, clip],
      }));
      set({ selectedClipIds: [clip.id] });
    },

    addIllustrationToActiveScene: (name, dataUrl) => {
      const state = get();
      const proj = getActiveProjectFromState(state);
      if (!proj) return;
      const scene = proj.scenes.find((s) => s.id === state.activeSceneId) ?? proj.scenes[0];
      if (!scene) return;

      const size = Math.round(Math.min(proj.settings.width, proj.settings.height) * 0.36);
      const clip = makeIllustrationClip({
        sceneId: scene.id,
        name,
        dataUrl,
        startTime: scene.startTime,
        duration: scene.duration,
        x: proj.settings.width / 2,
        y: proj.settings.height / 2,
        width: size,
        height: size,
      });

      commitProjectMutation((p) => ({
        ...p,
        clips: [...p.clips, clip],
      }));
      set({ selectedClipIds: [clip.id] });
    },

    addAssetAsClip: (asset, options) => {
      const state = get();
      const proj = getActiveProjectFromState(state);
      if (!proj) return;
      const scene =
        proj.scenes.find((s) => s.id === (options?.sceneId ?? state.activeSceneId)) ??
        proj.scenes[0];
      const startTime =
        options?.startTime !== undefined
          ? roundTime(Math.max(0, options.startTime))
          : state.editorMode === 'timeline'
            ? framesToSeconds(state.currentFrame, proj.settings.fps)
            : (scene?.startTime ?? 0);

      let trackId: TrackRole = options?.trackId ?? 'V2';
      let clipType: Clip['type'] = 'image';

      if (asset.type === 'video') {
        trackId = options?.trackId ?? 'V1';
        clipType = 'video';
      } else if (asset.type === 'audio') {
        clipType = 'audio';
        if (!options?.trackId) {
          trackId = asset.category === 'narration' ? 'A1' : asset.category === 'sfx' ? 'A3' : 'A2';
        }
      }

      const defaultDur =
        asset.type === 'audio' || asset.type === 'video'
          ? Math.max(MIN_CLIP_DURATION, roundTime(asset.duration ?? 5))
          : (scene?.duration ?? 5);

      const isVisualFull = asset.type === 'video';
      const boxW = isVisualFull
        ? proj.settings.width
        : Math.min(Math.round(proj.settings.width * 0.55), asset.width ?? 640);
      const aspect = (asset.width && asset.height) ? asset.width / asset.height : 16 / 9;
      const boxH = isVisualFull ? proj.settings.height : Math.round(boxW / aspect);

      const clip: Clip = {
        id: createId('clip'),
        trackId,
        sceneId: asset.type === 'audio' ? undefined : scene?.id,
        type: clipType,
        name: asset.name,
        startTime,
        duration: defaultDur,
        trimStart: 0,
        assetId: asset.id,
        transform: {
          x: proj.settings.width / 2,
          y: proj.settings.height / 2,
          width: Math.max(120, boxW),
          height: Math.max(120, boxH),
          scale: 1,
          rotation: 0,
          opacity: 1,
          crop: { top: 0, right: 0, bottom: 0, left: 0 },
        },
        animation: { preset: asset.type === 'audio' ? 'none' : 'fade', duration: 0.5, easing: 'ease-out' },
        effects: { ...DEFAULT_VISUAL_EFFECTS },
        keyframes: [],
        audio: {
          ...DEFAULT_AUDIO_SETTINGS,
          volume: asset.category === 'music' ? 0.35 : 1,
          loop: asset.category === 'music',
        },
      };

      commitProjectMutation((p) => ({
        ...p,
        clips: [...p.clips, clip],
        assetIds: p.assetIds.includes(asset.id) ? p.assetIds : [...p.assetIds, asset.id],
      }));
      set({ selectedClipIds: [clip.id] });
      get().pushToast('success', `Added "${asset.name}" to track ${trackId}.`);
    },

    updateClip: (clipId, patch, recordHistory = true) => {
      commitProjectMutation(
        (p) => ({
          ...p,
          clips: p.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
        }),
        recordHistory,
      );
    },

    moveOrResizeClip: (clipId, patch, recordHistory = true) => {
      commitProjectMutation((p) => {
        const clip = p.clips.find((c) => c.id === clipId);
        if (!clip) return p;
        const targetTrack = p.tracks.find((t) => t.id === (patch.trackId ?? clip.trackId));
        if (targetTrack?.locked) return p;

        const nextStart = patch.startTime !== undefined ? Math.max(0, roundTime(patch.startTime)) : clip.startTime;
        const nextDur = patch.duration !== undefined ? Math.max(MIN_CLIP_DURATION, roundTime(patch.duration)) : clip.duration;
        const nextScene = clip.type !== 'audio' ? getSceneAtTime(p.scenes, nextStart + 0.05) : undefined;

        return {
          ...p,
          clips: p.clips.map((c) =>
            c.id === clipId
              ? {
                  ...c,
                  ...patch,
                  startTime: nextStart,
                  duration: nextDur,
                  sceneId: clip.type === 'audio' ? undefined : (nextScene?.id ?? c.sceneId),
                }
              : c,
          ),
        };
      }, recordHistory);
    },

    splitSelectedClipAtPlayhead: () => {
      const state = get();
      const proj = getActiveProjectFromState(state);
      if (!proj || state.selectedClipIds.length === 0) {
        get().pushToast('info', 'Select a clip under the playhead to split.');
        return;
      }
      const playheadSec = framesToSeconds(state.currentFrame, proj.settings.fps);
      const selectedSet = new Set(state.selectedClipIds);
      const createdRightIds: string[] = [];
      let splitCount = 0;

      const splitMap = new Map<string, [Clip, Clip]>();
      for (const clip of proj.clips) {
        if (!selectedSet.has(clip.id)) continue;
        const split = splitClipAtTime(clip, playheadSec);
        if (split) {
          splitMap.set(clip.id, split);
          createdRightIds.push(split[1].id);
          splitCount++;
        }
      }

      if (splitCount === 0) {
        get().pushToast('info', 'Move the playhead inside the selected clip (at least 0.25s from edges) to split.');
        return;
      }

      commitProjectMutation((p) => ({
        ...p,
        clips: p.clips.flatMap((c) => {
          const pair = splitMap.get(c.id);
          return pair ? [pair[0], pair[1]] : [c];
        }),
      }));
      set({ selectedClipIds: createdRightIds });
      get().pushToast(
        'success',
        splitCount === 1
          ? `Split clip at ${playheadSec.toFixed(2)}s.`
          : `Split ${splitCount} clips at ${playheadSec.toFixed(2)}s.`,
      );
    },

    duplicateSelectedClips: () => {
      const state = get();
      const proj = getActiveProjectFromState(state);
      if (!proj || state.selectedClipIds.length === 0) return;
      const toCopy = proj.clips.filter((c) => state.selectedClipIds.includes(c.id));
      const copies: Clip[] = toCopy.map((c) => ({
        ...JSON.parse(JSON.stringify(c)),
        id: createId('clip'),
        name: `${c.name} (Copy)`,
        startTime: roundTime(c.startTime + (c.type === 'audio' ? c.duration : 0.2)),
        transform: {
          ...c.transform,
          x: c.transform.x + (c.type === 'audio' ? 0 : 28),
          y: c.transform.y + (c.type === 'audio' ? 0 : 28),
        },
      }));
      commitProjectMutation((p) => ({
        ...p,
        clips: [...p.clips, ...copies],
      }));
      set({ selectedClipIds: copies.map((c) => c.id) });
    },

    deleteSelectedClips: () => {
      const state = get();
      if (state.selectedClipIds.length === 0) return;
      const delSet = new Set(state.selectedClipIds);
      commitProjectMutation((p) => ({
        ...p,
        clips: p.clips.filter((c) => !delSet.has(c.id)),
      }));
      set({ selectedClipIds: [] });
    },

    batchUpdateSelectedClips: (patch) => {
      const state = get();
      if (state.selectedClipIds.length === 0) return;
      const selSet = new Set(state.selectedClipIds);
      commitProjectMutation((p) => ({
        ...p,
        clips: p.clips.map((c) => {
          if (!selSet.has(c.id)) return c;
          return {
            ...c,
            ...(patch.duration !== undefined
              ? { duration: Math.max(MIN_CLIP_DURATION, roundTime(patch.duration)) }
              : {}),
            ...(patch.opacity !== undefined
              ? { transform: { ...c.transform, opacity: Math.max(0, Math.min(1, patch.opacity)) } }
              : {}),
            ...(patch.muted !== undefined
              ? { audio: { ...c.audio, muted: patch.muted } }
              : {}),
          };
        }),
      }));
    },

    applyClipPropertiesToAll: ({ sourceClipId, scope, categories, includeCorrectOptionStates }) => {
      const proj = getActiveProjectFromState(get());
      if (!proj) return 0;
      const source = proj.clips.find((c) => c.id === sourceClipId);
      if (!source) return 0;
      const res = applyStyleToMatchingClips({
        project: proj,
        sourceClip: source,
        scope,
        categories,
        includeCorrectOptionStates,
      });
      if (res.updatedCount === 0) {
        return 0;
      }
      commitProjectMutation(() => res.nextProject);
      return res.updatedCount;
    },

    applySceneStyleToAll: ({ sourceSceneId, fields }) => {
      const proj = getActiveProjectFromState(get());
      if (!proj) return 0;
      const srcScene = proj.scenes.find((s) => s.id === sourceSceneId);
      if (!srcScene) return 0;
      const res = applySceneStyleToAllScenes({
        project: proj,
        fields,
        paperTheme: srcScene.paperTheme,
        backgroundColor: srcScene.backgroundColor,
        transitionIn: srcScene.transitionIn,
        mcqThemeId: srcScene.mcqThemeId,
      });
      commitProjectMutation(() => res.nextProject);
      return res.updatedScenes;
    },

    applyMcqSettingsToAll: ({ timerSeconds, themeId, stages }) => {
      const proj = getActiveProjectFromState(get());
      if (!proj) return 0;
      const mcqScenes = proj.scenes.filter((s) => Boolean(s.mcqMeta));
      if (mcqScenes.length === 0) return 0;

      const totalQ = mcqScenes.length;
      const scoring = proj.mcqConfig?.scoring ?? {
        enabled: false,
        pointsPerCorrect: 1,
        negativeMark: 0,
        showRunningBadge: false,
        includeScoreSummary: false,
      };
      const lang = proj.settings.defaultLanguage ?? 'en';
      const rebuiltScenesMap = new Map<string, Scene>();
      const rebuiltVisualClips: Clip[] = [];
      let cursor = 0;
      let qCounter = 0;

      const nextScenesRaw = proj.scenes.map((sc) => {
        if (!sc.mcqMeta) {
          const out = { ...sc, startTime: roundTime(cursor) };
          cursor += out.duration;
          return out;
        }
        const nextMeta: McqQuestionItem = {
          ...sc.mcqMeta,
          ...(timerSeconds !== undefined ? { timerSeconds: Math.max(3, timerSeconds) } : {}),
          ...(stages ? { stages: { ...stages } } : {}),
        };
        const useThemeId = themeId ?? sc.mcqThemeId ?? proj.mcqConfig?.themeId ?? 'competitive-exam';
        const useTimerStyle = sc.mcqTimerStyle ?? proj.mcqConfig?.timerStyle ?? 'ring';
        const built = buildMcqQuestionSceneAndClips({
          item: nextMeta,
          index: qCounter++,
          totalQuestions: totalQ,
          sceneId: sc.id,
          startTime: cursor,
          aspectRatio: proj.settings.aspectRatio,
          themeId: useThemeId,
          timerStyle: useTimerStyle,
          scoring,
          language: lang,
        });
        // Preserve custom A1 audio duration if longer so existing audio clips stay unbroken
        const existingAudioDur = proj.clips
          .filter((c) => c.sceneId === sc.id && c.type === 'audio' && c.trackId === 'A1')
          .reduce((mx, c) => Math.max(mx, c.duration), 0);
        const keptDur = existingAudioDur > 0 && timerSeconds === undefined && !stages
          ? sc.duration
          : Math.max(built.scene.duration, existingAudioDur > 0 ? existingAudioDur + 0.4 : 0);

        const finalSc: Scene = {
          ...built.scene,
          duration: roundTime(keptDur),
          order: sc.order,
          narrationScript: sc.narrationScript,
          notes: sc.notes,
          narrationClipId: sc.narrationClipId,
        };
        rebuiltScenesMap.set(sc.id, finalSc);
        for (const vc of built.clips) {
          rebuiltVisualClips.push(vc);
        }
        cursor += finalSc.duration;
        return finalSc;
      });

      const nextScenes = recalculateSceneTimings(nextScenesRaw);
      const oldStartById = new Map(proj.scenes.map((s) => [s.id, s.startTime]));
      const preservedClips = proj.clips
        .filter((c) => {
          if (!c.sceneId || !rebuiltScenesMap.has(c.sceneId)) return true;
          return c.type === 'audio';
        })
        .map((c) => {
          if (!c.sceneId) return c;
          const oldStart = oldStartById.get(c.sceneId);
          const newSc = nextScenes.find((s) => s.id === c.sceneId);
          if (oldStart !== undefined && newSc && newSc.startTime !== oldStart) {
            return { ...c, startTime: roundTime(Math.max(0, c.startTime + (newSc.startTime - oldStart))) };
          }
          return c;
        });

      const syncedVisuals = rebuiltVisualClips.map((vc) => {
        const mappedSc = vc.sceneId ? nextScenes.find((s) => s.id === vc.sceneId) : undefined;
        const oldScStart = vc.sceneId ? rebuiltScenesMap.get(vc.sceneId)?.startTime : undefined;
        if (mappedSc && oldScStart !== undefined && mappedSc.startTime !== oldScStart) {
          return { ...vc, startTime: roundTime(Math.max(0, vc.startTime + (mappedSc.startTime - oldScStart))) };
        }
        return vc;
      });

      commitProjectMutation((p) => ({
        ...p,
        scenes: nextScenes,
        clips: [...preservedClips, ...syncedVisuals],
        mcqConfig:
          p.mcqConfig
            ? {
                ...p.mcqConfig,
                ...(themeId ? { themeId } : {}),
                ...(timerSeconds !== undefined ? { defaultTimerSeconds: Math.max(3, timerSeconds) } : {}),
              }
            : p.mcqConfig,
      }));
      return mcqScenes.length;
    },

    replaceClipAsset: (clipId, asset) => {
      commitProjectMutation((p) => {
        const nextAssetIds = p.assetIds.includes(asset.id) ? p.assetIds : [...p.assetIds, asset.id];
        return {
          ...p,
          assetIds: nextAssetIds,
          clips: p.clips.map((c) => {
            if (c.id !== clipId) return c;
            const aspect = asset.width && asset.height ? asset.width / asset.height : c.transform.width / Math.max(1, c.transform.height);
            return {
              ...c,
              name: asset.name,
              assetId: asset.id,
              inlineSourceUrl: undefined,
              type: asset.type === 'video' ? 'video' : asset.type === 'audio' ? 'audio' : 'image',
              transform: {
                ...c.transform,
                height: asset.type === 'image' || asset.type === 'illustration'
                  ? Math.max(60, Math.round(c.transform.width / aspect))
                  : c.transform.height,
              },
            };
          }),
        };
      });
      get().pushToast('success', `Replaced media with "${asset.name}".`);
    },

    replaceClipInlineImage: (clipId, name, dataUrl) => {
      commitProjectMutation((p) => ({
        ...p,
        clips: p.clips.map((c) =>
          c.id === clipId
            ? {
                ...c,
                name,
                type: 'image',
                assetId: undefined,
                inlineSourceUrl: dataUrl,
              }
            : c,
        ),
      }));
      get().pushToast('success', `Replaced illustration with "${name}".`);
    },

    upsertKeyframe: (clipId, kf) => {
      commitProjectMutation((p) => ({
        ...p,
        clips: p.clips.map((c) => {
          if (c.id !== clipId) return c;
          const existingIdx = c.keyframes.findIndex(
            (item) => item.id === kf.id || (item.property === kf.property && Math.abs(item.time - kf.time) < 0.05),
          );
          const next = [...c.keyframes];
          if (existingIdx >= 0) {
            next[existingIdx] = kf;
          } else {
            next.push(kf);
          }
          return { ...c, keyframes: next.sort((a, b) => a.time - b.time) };
        }),
      }));
    },

    removeKeyframe: (clipId, kfId) => {
      commitProjectMutation((p) => ({
        ...p,
        clips: p.clips.map((c) =>
          c.id === clipId ? { ...c, keyframes: c.keyframes.filter((k) => k.id !== kfId) } : c,
        ),
      }));
    },

    toggleTrackMute: (trackId) => {
      commitProjectMutation((p) => ({
        ...p,
        tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, muted: !t.muted } : t)),
      }));
    },

    toggleTrackLock: (trackId) => {
      commitProjectMutation((p) => ({
        ...p,
        tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, locked: !t.locked } : t)),
      }));
    },

    toggleTrackVisibility: (trackId) => {
      commitProjectMutation((p) => ({
        ...p,
        tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, hidden: !t.hidden } : t)),
      }));
    },

    importMediaFiles: async (files) => {
      const list = Array.from(files);
      const imported: MediaAsset[] = [];
      for (const file of list) {
        try {
          const { asset, objectUrl } = await importLocalFileAsAsset(file);
          set((s) => ({
            assets: [asset, ...s.assets],
            assetUrlMap: { ...s.assetUrlMap, [asset.id]: objectUrl },
          }));
          imported.push(asset);
        } catch (err) {
          const msg = err instanceof Error ? err.message : `Could not import ${file.name}.`;
          get().pushToast('error', msg);
        }
      }
      if (imported.length > 0) {
        get().pushToast(
          'success',
          `Imported ${imported.length} local media ${imported.length === 1 ? 'file' : 'files'}.`,
        );
      }
      return imported;
    },

    renameAsset: async (assetId, name) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const asset = get().assets.find((a) => a.id === assetId);
      if (!asset) return;
      const updated = { ...asset, name: trimmed };
      await saveMediaAsset(updated);
      set((s) => ({
        assets: s.assets.map((a) => (a.id === assetId ? updated : a)),
      }));
    },

    getAssetUsageCount: (assetId) => {
      return get().projects.reduce(
        (sum, p) => sum + p.clips.filter((c) => c.assetId === assetId).length,
        0,
      );
    },

    deleteAsset: async (assetId, detachClips = false) => {
      const asset = get().assets.find((a) => a.id === assetId);
      if (!asset) return;
      await deleteMediaAssetRecord(asset);

      const updatedProjects: Project[] = [];
      const nextProjects = get().projects.map((p) => {
        const references = p.assetIds.includes(assetId) || p.clips.some((c) => c.assetId === assetId);
        if (!references) return p;
        const cleaned: Project = {
          ...p,
          assetIds: p.assetIds.filter((id) => id !== assetId),
          clips: detachClips ? p.clips.filter((c) => c.assetId !== assetId) : p.clips,
        };
        updatedProjects.push(cleaned);
        return cleaned;
      });
      await Promise.all(updatedProjects.map((proj) => saveProject(proj)));

      set((s) => {
        const nextUrls = { ...s.assetUrlMap };
        delete nextUrls[assetId];
        return {
          projects: nextProjects,
          assets: s.assets.filter((a) => a.id !== assetId),
          assetUrlMap: nextUrls,
        };
      });
      setTimeout(() => revokeAssetUrl(assetId), 200);
      get().pushToast('info', `Removed "${asset.name}" from local library.`);
    },

    saveGeneratedAudioAsset: async (blob, name, category, durationHint) => {
      const { asset, objectUrl } = await saveGeneratedAudioBlobAsAsset(blob, name, category, durationHint);
      set((s) => ({
        assets: [asset, ...s.assets],
        assetUrlMap: { ...s.assetUrlMap, [asset.id]: objectUrl },
      }));
      return asset;
    },
  };
});

export function useActiveProject(): Project | undefined {
  return useEditorStore((s) =>
    s.activeProjectId ? s.projects.find((p) => p.id === s.activeProjectId) : undefined,
  );
}
