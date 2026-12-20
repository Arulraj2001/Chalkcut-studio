import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Film,
  Layers,
  Loader2,
  ShieldCheck,
  Sparkles,
  Terminal,
  X,
  Zap,
} from 'lucide-react';
import type { Project } from '../../types/project';
import {
  checkExportCapabilities,
  computeExportDimensions,
  computeProjectChapters,
  renderProjectChaptersInBrowser,
  renderProjectInBrowser,
  type ExportCapabilities,
  type ExportContainer,
  type ExportEnginePreference,
  type ExportProgressState,
  type ExportResolution,
} from '../../engine/exportEngine';
import { formatDurationShort, getProjectDuration, secondsToFrames } from '../../engine/timelineMath';
import { buildTimedCaptionsForProject, exportCaptionsToSrt } from '../../engine/captionEngine';
import { planFastRenderSlices } from '../../engine/fastCanvasExporter';
import {
  enhanceExportMetadataWithGemini,
  formatExportMetadataBundleText,
  generateExportVideoMetadata,
  type ExportVideoMetadata,
} from '../../engine/exportMetadataBuilder';
import { checkProjectSlideQuality } from '../../engine/slideQualityChecker';
import { ConfirmActionButton } from '../../components/ConfirmActionButton';
import { ThumbnailMakerModal } from './ThumbnailMakerModal';
import { useEditorStore } from '../../store/useEditorStore';

interface ExportModalProps {
  open: boolean;
  project: Project;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({ open, project, onClose }) => {
  const assets = useEditorStore((s) => s.assets);
  const assetUrlMap = useEditorStore((s) => s.assetUrlMap);
  const exportProjectBackup = useEditorStore((s) => s.exportProjectBackup);
  const setActiveSceneId = useEditorStore((s) => s.setActiveSceneId);
  const pushToast = useEditorStore((s) => s.pushToast);

  const qualityReport = useMemo(
    () => (open ? checkProjectSlideQuality(project, assetUrlMap) : null),
    [open, project, assetUrlMap],
  );

  const [resolution, setResolution] = useState<ExportResolution>(
    project.settings.defaultExportResolution || '1080p',
  );
  const [container, setContainer] = useState<ExportContainer>('mp4');
  const [fps, setFps] = useState<number>(project.settings.fps || 30);
  const [enginePreference, setEnginePreference] = useState<ExportEnginePreference>('turbo-webcodecs');

  const fastPlanSummary = useMemo(() => {
    if (!open) return null;
    const cues = project.settings.captions?.enabled ? buildTimedCaptionsForProject(project) : [];
    return planFastRenderSlices(project, cues, fps);
  }, [open, project, fps]);
  const [capabilities, setCapabilities] = useState<ExportCapabilities | null>(null);
  const [checkingCaps, setCheckingCaps] = useState(false);

  const [chapterMode, setChapterMode] = useState(false);
  const [showCliHelper, setShowCliHelper] = useState(false);

  const [isRendering, setIsRendering] = useState(false);
  const [progress, setProgress] = useState<ExportProgressState | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [outputFile, setOutputFile] = useState<{
    blob: Blob;
    url: string;
    fileName: string;
    engineUsed: string;
    fallbackReason?: string;
  } | null>(null);
  const [chapterFiles, setChapterFiles] = useState<
    Array<{ label: string; url: string; fileName: string; sizeMb: string; engineUsed?: string; fallbackReason?: string }>
  >([]);
  const [publishMeta, setPublishMeta] = useState<ExportVideoMetadata | null>(null);
  const [selectedTitleIdx, setSelectedTitleIdx] = useState(0);
  const [editableTitle, setEditableTitle] = useState('');
  const [editableDescription, setEditableDescription] = useState('');
  const [editableTagsCsv, setEditableTagsCsv] = useState('');
  const [copiedField, setCopiedField] = useState<'title' | 'description' | 'tags' | 'all' | null>(null);
  const [enhancingMeta, setEnhancingMeta] = useState(false);
  const [thumbModalOpen, setThumbModalOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const outputUrlRef = useRef<string | null>(null);
  const chapterUrlsRef = useRef<string[]>([]);
  const wasOpenRef = useRef(false);
  const lastProjectIdRef = useRef<string>(project.id);
  const renderedVersionRef = useRef<number | null>(null);
  const containerTouchedRef = useRef(false);

  // Initialize settings and clear stale render state on reopen or project edits
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }

    const openingFresh = !wasOpenRef.current || lastProjectIdRef.current !== project.id;
    const projectEditedSinceRender =
      renderedVersionRef.current !== null && renderedVersionRef.current !== project.updatedAt;

    if (openingFresh) {
      wasOpenRef.current = true;
      lastProjectIdRef.current = project.id;
      containerTouchedRef.current = false;
      setResolution(project.settings.defaultExportResolution || '1080p');
      setFps(project.settings.fps || 30);
    }

    if ((openingFresh || projectEditedSinceRender) && !isRendering) {
      if (outputUrlRef.current) {
        URL.revokeObjectURL(outputUrlRef.current);
        outputUrlRef.current = null;
      }
      chapterUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      chapterUrlsRef.current = [];
      setOutputFile(null);
      setChapterFiles([]);
      setPublishMeta(null);
      setCopiedField(null);
      setProgress(null);
      setExportError(null);
      renderedVersionRef.current = null;
    }
  }, [open, project.id, project.updatedAt, project.settings.defaultExportResolution, project.settings.fps, isRendering]);

  // Probe encoder capabilities whenever modal opens or target resolution changes
  useEffect(() => {
    if (!open) return;
    let active = true;
    setCheckingCaps(true);
    void checkExportCapabilities(project, resolution).then((caps) => {
      if (!active) return;
      setCapabilities(caps);
      setCheckingCaps(false);
      if (!containerTouchedRef.current && !caps.mp4.canRender && caps.webm.canRender) {
        setContainer('webm');
      }
    });
    return () => {
      active = false;
    };
  }, [open, resolution, project.settings.width, project.settings.height, project.settings.aspectRatio]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (outputUrlRef.current) URL.revokeObjectURL(outputUrlRef.current);
      chapterUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const assetDurationById = React.useMemo(() => {
    const map: Record<string, number> = {};
    for (const a of assets) {
      if (a.duration) map[a.id] = a.duration;
    }
    return map;
  }, [assets]);

  if (!open) return null;

  const dims = computeExportDimensions(project, resolution);
  const durationSec = getProjectDuration(project);
  const totalFrames = secondsToFrames(durationSec, fps);
  const chapters = computeProjectChapters(project, 600, assetDurationById);
  const isLongProject = durationSec >= 600;
  const safeName = project.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'educational-video';

  const handleStartExport = async () => {
    setExportError(null);
    if (outputUrlRef.current) {
      URL.revokeObjectURL(outputUrlRef.current);
      outputUrlRef.current = null;
    }
    chapterUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    chapterUrlsRef.current = [];
    setChapterFiles([]);
    setOutputFile(null);
    setPublishMeta(null);
    setCopiedField(null);
    setIsRendering(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      if (chapterMode) {
        const parts = await renderProjectChaptersInBrowser({
          project,
          assetUrlMap,
          assetDurationById,
          resolution,
          fps,
          container,
          enginePreference,
          maxChapterSeconds: 600,
          signal: controller.signal,
          onChapterProgress: ({ chapterIndex, chapterCount, chapterLabel, state }) => {
            setProgress({
              ...state,
              message: `[Chapter ${chapterIndex + 1}/${chapterCount}: ${chapterLabel}] ${state.message}`,
            });
          },
        });
        const built = parts.map((p, idx) => ({
          label: p.label,
          url: URL.createObjectURL(p.blob),
          fileName: `${safeName}_part${idx + 1}_${resolution}.${p.extension}`,
          sizeMb: (p.blob.size / (1024 * 1024)).toFixed(2),
          engineUsed: p.engineUsed,
          fallbackReason: p.fallbackReason,
        }));
        chapterUrlsRef.current = built.map((b) => b.url);
        renderedVersionRef.current = project.updatedAt;
        setChapterFiles(built);
        const generatedMeta = generateExportVideoMetadata(project);
        setPublishMeta(generatedMeta);
        setSelectedTitleIdx(0);
        setEditableTitle(generatedMeta.titles[0] ?? project.name);
        setEditableDescription(generatedMeta.description);
        setEditableTagsCsv(generatedMeta.tagsCsv);
        pushToast('success', `Rendered ${built.length} chapter parts locally.`);
      } else {
        const result = await renderProjectInBrowser({
          project,
          assetUrlMap,
          resolution,
          fps,
          container,
          enginePreference,
          signal: controller.signal,
          onProgress: setProgress,
        });

        const url = URL.createObjectURL(result.blob);
        outputUrlRef.current = url;
        const fileName = `${safeName}_${resolution}.${result.extension}`;

        renderedVersionRef.current = project.updatedAt;
        setOutputFile({
          blob: result.blob,
          url,
          fileName,
          engineUsed: result.engineUsed,
          fallbackReason: result.fallbackReason,
        });
        const generatedMeta = generateExportVideoMetadata(project);
        setPublishMeta(generatedMeta);
        setSelectedTitleIdx(0);
        setEditableTitle(generatedMeta.titles[0] ?? project.name);
        setEditableDescription(generatedMeta.description);
        setEditableTagsCsv(generatedMeta.tagsCsv);
        pushToast('success', `Video rendered locally (${(result.blob.size / (1024 * 1024)).toFixed(2)} MB).`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Browser video render failed.';
      setExportError(msg);
      setProgress(null);
    } finally {
      setIsRendering(false);
      abortRef.current = null;
    }
  };

  const handleCancelExport = () => {
    abortRef.current?.abort();
    setIsRendering(false);
    setProgress(null);
  };

  const triggerDownload = () => {
    if (!outputFile) return;
    const a = document.createElement('a');
    a.href = outputFile.url;
    a.download = outputFile.fileName;
    a.click();
  };

  const copyPublishField = async (field: 'title' | 'description' | 'tags' | 'all') => {
    const value =
      field === 'title'
        ? editableTitle
        : field === 'description'
          ? editableDescription
          : field === 'tags'
            ? editableTagsCsv
            : `TITLE:\n${editableTitle}\n\nDESCRIPTION:\n${editableDescription}\n\nTAGS:\n${editableTagsCsv}`;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 1800);
      pushToast('success', `Copied ${field === 'all' ? 'Title, Description & Tags' : field} to clipboard.`);
    } catch {
      pushToast('error', 'Clipboard copy failed in this browser context.');
    }
  };

  const downloadPublishBundle = () => {
    if (!publishMeta) return;
    const currentMeta: ExportVideoMetadata = {
      ...publishMeta,
      titles: [editableTitle, ...publishMeta.titles.filter((t) => t !== editableTitle)],
      description: editableDescription,
      tagsCsv: editableTagsCsv,
      tags: editableTagsCsv.split(',').map((t) => t.trim()).filter(Boolean),
    };
    const blob = new Blob([formatExportMetadataBundleText(currentMeta)], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}_youtube_info.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleEnhanceMetadataWithAi = async () => {
    if (!publishMeta || enhancingMeta) return;
    let storedKey = '';
    try {
      storedKey = localStorage.getItem('chalkcut_optional_gemini_key') ?? '';
    } catch {
      storedKey = '';
    }
    if (!storedKey.trim()) {
      pushToast('info', 'Add your optional Gemini API key in Create from Text first to enable AI SEO polish.');
      return;
    }
    setEnhancingMeta(true);
    try {
      const upgraded = await enhanceExportMetadataWithGemini({
        project,
        draft: publishMeta,
        apiKey: storedKey,
      });
      setPublishMeta(upgraded);
      setSelectedTitleIdx(0);
      setEditableTitle(upgraded.titles[0] ?? editableTitle);
      setEditableDescription(upgraded.description);
      setEditableTagsCsv(upgraded.tagsCsv);
      pushToast('success', 'Titles, description & tags enhanced with Gemini SEO.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to enhance metadata.');
    } finally {
      setEnhancingMeta(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-xl my-auto">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Film className="h-5 w-5 text-blue-600" />
            <div>
              <h2 id="export-modal-title" className="text-lg font-bold text-slate-900">
                Export Video Locally
              </h2>
              <p className="text-xs text-slate-500 tabular-nums">
                {dims.width} × {dims.height} · {fps} FPS · {formatDurationShort(durationSec)} ({totalFrames} frames)
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isRendering}
            onClick={onClose}
            aria-label="Close export modal"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Pre-Export Slide Quality Validator */}
          {qualityReport && (
            <div
              data-testid="export-quality-report"
              className={`rounded-xl border p-3.5 text-xs ${
                qualityReport.issues.length === 0
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                  : qualityReport.errorCount > 0
                    ? 'border-red-200 bg-red-50/80 text-red-950'
                    : 'border-amber-200 bg-amber-50/80 text-amber-950'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold">
                  {qualityReport.issues.length === 0 ? (
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <AlertTriangle
                      className={`h-4 w-4 ${qualityReport.errorCount > 0 ? 'text-red-600' : 'text-amber-600'}`}
                    />
                  )}
                  <span>
                    {qualityReport.issues.length === 0
                      ? `Pre-Export Quality Check: All ${qualityReport.totalScenes} slides look clean & synced.`
                      : `Pre-Export Quality Check: ${qualityReport.errorCount} error(s), ${qualityReport.warningCount} warning(s)`}
                  </span>
                </div>
                {qualityReport.issues.length > 0 && (
                  <span className="text-[11px] font-medium opacity-80">
                    Click a slide link below to fix manually before exporting
                  </span>
                )}
              </div>

              {qualityReport.issues.length > 0 && (
                <ul className="mt-2.5 max-h-40 space-y-1.5 overflow-y-auto pr-1">
                  {qualityReport.issues.map((issue) => (
                    <li
                      key={issue.id}
                      className="flex items-start justify-between gap-2 rounded-lg bg-white/85 px-2.5 py-1.5 text-[11px] shadow-2xs"
                    >
                      <div>
                        <span
                          className={`mr-1.5 font-bold uppercase text-[10px] ${
                            issue.severity === 'error' ? 'text-red-700' : 'text-amber-700'
                          }`}
                        >
                          [{issue.severity}]
                        </span>
                        <span className="font-semibold text-slate-900">
                          Slide {issue.sceneIndex + 1} ({issue.sceneTitle}):
                        </span>{' '}
                        <span className="text-slate-700">{issue.message}</span>
                        <p className="text-[10px] text-slate-500">{issue.suggestion}</p>
                      </div>
                      <button
                        type="button"
                        disabled={isRendering}
                        onClick={() => {
                          setActiveSceneId(issue.sceneId);
                          onClose();
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-40"
                      >
                        <span>Fix Slide {issue.sceneIndex + 1}</span>
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Export Options */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="export-engine" className="block text-xs font-semibold text-slate-700">
                Render Speed Mode
              </label>
              <select
                id="export-engine"
                disabled={isRendering}
                value={enginePreference}
                onChange={(e) => setEnginePreference(e.target.value as ExportEnginePreference)}
                className="mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium"
              >
                <option value="turbo-webcodecs">Turbo GPU (5–20x Faster)</option>
                <option value="remotion-dom">Exact DOM (Remotion)</option>
              </select>
            </div>

            <div>
              <label htmlFor="export-resolution" className="block text-xs font-semibold text-slate-700">
                Resolution
              </label>
              <select
                id="export-resolution"
                disabled={isRendering}
                value={resolution}
                onChange={(e) => setResolution(e.target.value as ExportResolution)}
                className="mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium"
              >
                <option value="1080p">1080p Full HD</option>
                <option value="720p">720p HD (Faster)</option>
              </select>
            </div>

            <div>
              <label htmlFor="export-format" className="block text-xs font-semibold text-slate-700">
                Container Format
              </label>
              <select
                id="export-format"
                disabled={isRendering}
                value={container}
                onChange={(e) => {
                  containerTouchedRef.current = true;
                  setContainer(e.target.value as ExportContainer);
                }}
                className="mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium"
              >
                <option value="mp4">MP4 (H.264 / AAC)</option>
                <option value="webm">WebM (VP8/VP9 / Opus)</option>
              </select>
            </div>

            <div>
              <label htmlFor="export-fps" className="block text-xs font-semibold text-slate-700">
                Frame Rate
              </label>
              <select
                id="export-fps"
                disabled={isRendering}
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium tabular-nums"
              >
                <option value={30}>30 FPS</option>
                <option value={24}>24 FPS</option>
              </select>
            </div>
          </div>

          {enginePreference === 'turbo-webcodecs' && fastPlanSummary && (
            <div
              data-testid="turbo-export-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/75 px-3.5 py-2.5 text-xs text-indigo-950"
            >
              <div className="flex items-center gap-2 font-semibold">
                <Zap className="h-4 w-4 text-indigo-600 shrink-0" />
                <span>
                  Smart Frame Deduplication Active: {fastPlanSummary.uniqueDraws.toLocaleString()} painted frames vs{' '}
                  {fastPlanSummary.totalTicks.toLocaleString()} raw frames ({fastPlanSummary.compressionRatio}x speedup)
                </span>
              </div>
              <span className="text-[11px] font-medium text-indigo-700">
                Uses GPU hardware encoding + static plateau compression
              </span>
            </div>
          )}

          {/* Chaptered & Long-Video (1-4+ hr) Options */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5 text-xs">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-blue-600 shrink-0" />
                <div>
                  <span className="font-bold text-slate-900">
                    Chunked Chapter Export ({chapters.length} {chapters.length === 1 ? 'part' : 'parts'})
                  </span>
                  <p className="text-[11px] text-slate-500">
                    {isLongProject
                      ? 'Recommended for 10+ min videos: renders <=10 min chapters sequentially to avoid browser RAM limits.'
                      : 'Split export into <=10 min scene chapters for safer memory usage.'}
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                disabled={isRendering}
                checked={chapterMode}
                onChange={(e) => setChapterMode(e.target.checked)}
                className="h-4 w-4 accent-blue-600"
              />
            </label>

            <div className="border-t border-slate-200 pt-2">
              <button
                type="button"
                onClick={() => setShowCliHelper(!showCliHelper)}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-700 hover:text-blue-900"
              >
                <Terminal className="h-3.5 w-3.5" />
                <span>{showCliHelper ? 'Hide' : 'Rendering a 1–4+ hour video? Use Local Desktop CLI'}</span>
              </button>

              {showCliHelper && (
                <div className="mt-2 space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-[11px] text-slate-600">
                  <p>
                    For multi-hour lectures/documentaries with zero browser memory limits, export your
                    portable bundle and run ChalkCut&apos;s chunked Node + FFmpeg renderer:
                  </p>
                  <div className="flex items-center justify-between gap-2 rounded-md bg-slate-900 px-2.5 py-2 font-mono text-[11px] text-slate-100">
                    <span className="truncate">npm run render:local -- &quot;{safeName}.chalkcut.json&quot;</span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(`npm run render:local -- "${safeName}.chalkcut.json"`);
                        pushToast('success', 'Copied local render command.');
                      }}
                      aria-label="Copy CLI command"
                      className="shrink-0 text-slate-300 hover:text-white"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => void exportProjectBackup(project.id)}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download {safeName}.chalkcut.json</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Browser Capability Check */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800">Browser Encoder Compatibility</span>
              {checkingCaps && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />}
            </div>

            {capabilities && (
              <div className="mt-2 space-y-1.5 text-slate-600">
                <div className="flex items-center justify-between">
                  <span>Remotion Web Renderer (MP4 / H.264)</span>
                  <span className={capabilities.mp4.canRender ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>
                    {capabilities.mp4.canRender
                      ? `Supported (${capabilities.mp4.resolvedVideoCodec ?? 'h264'})`
                      : 'Unavailable — WebM fallback ready'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Remotion Web Renderer (WebM)</span>
                  <span className={capabilities.webm.canRender ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>
                    {capabilities.webm.canRender
                      ? `Supported (${capabilities.webm.resolvedVideoCodec ?? 'vp8'})`
                      : capabilities.mediaRecorderWebmFallback
                        ? 'Canvas MediaRecorder WebM fallback'
                        : 'Unavailable'}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Real Render Progress */}
          {progress && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-blue-950">
                <span>{progress.message}</span>
                <span className="font-mono tabular-nums">{Math.round(progress.progress * 100)}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-blue-200">
                <div
                  className="h-full bg-blue-600 transition-all duration-150"
                  style={{ width: `${Math.max(2, Math.round(progress.progress * 100))}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-blue-800 tabular-nums">
                <span>
                  Frames: {progress.encodedFrames} / {progress.totalFrames}
                </span>
                <span>
                  {progress.estimatedMsRemaining !== null && progress.estimatedMsRemaining > 0
                    ? `Est. remaining: ${(progress.estimatedMsRemaining / 1000).toFixed(1)}s`
                    : progress.engineUsed === 'remotion-web-renderer'
                      ? 'Engine: Remotion WebCodecs'
                      : 'Engine: Local WebM Encoder'}
                </span>
              </div>
            </div>
          )}

          {/* Error Alert */}
          {exportError && (
            <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
              <div>
                <p className="font-semibold">Export did not complete</p>
                <p className="mt-0.5">{exportError}</p>
              </div>
            </div>
          )}

          {/* Success Download Card */}
          {outputFile && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-3">
              <div className="flex items-center gap-2 text-emerald-900">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                <div>
                  <p className="text-sm font-bold">Video Ready to Download</p>
                  <p className="text-xs text-emerald-800 tabular-nums">
                    {outputFile.fileName} · {(outputFile.blob.size / (1024 * 1024)).toFixed(2)} MB ·
                    Rendered 100% locally ({outputFile.engineUsed})
                  </p>
                </div>
              </div>
              {outputFile.engineUsed === 'canvas-mediarecorder-fallback' && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                  <strong>Browser Fallback Active:</strong> Exported via WebM MediaRecorder fallback
                  {outputFile.fallbackReason ? ` (${outputFile.fallbackReason})` : ''}.
                </div>
              )}
              <video
                src={outputFile.url}
                controls
                className="mx-auto max-h-44 max-w-full rounded-lg border border-slate-200 bg-slate-950"
              />
              <button
                type="button"
                onClick={triggerDownload}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                <Download className="h-4 w-4" />
                <span>Download {outputFile.fileName}</span>
              </button>
            </div>
          )}

          {/* Chapter Batch Download List */}
          {chapterFiles.length > 0 && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-emerald-900">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                <p className="text-sm font-bold">
                  {chapterFiles.length} Chapter {chapterFiles.length === 1 ? 'File' : 'Files'} Ready
                </p>
              </div>
              <div className="space-y-1.5">
                {chapterFiles.map((ch) => (
                  <a
                    key={ch.fileName}
                    href={ch.url}
                    download={ch.fileName}
                    className="flex items-center justify-between rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100/50"
                  >
                    <span className="truncate">{ch.label}</span>
                    <span className="ml-2 inline-flex items-center gap-1 shrink-0 font-mono text-[11px]">
                      {ch.sizeMb} MB <Download className="h-3.5 w-3.5" />
                    </span>
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Post-Export Publish Kit: Title, Description (Chapters) & Tags */}
          {publishMeta && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900">
                    YouTube Publish Kit — Title, Description &amp; Tags
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Includes {publishMeta.chapters.length} auto-generated chapter timestamps ({publishMeta.tagsCsv.length}/500 tag chars)
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setThumbModalOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100"
                  >
                    <Film className="h-3.5 w-3.5" />
                    <span>Thumbnail</span>
                  </button>
                  <button
                    type="button"
                    disabled={enhancingMeta}
                    onClick={handleEnhanceMetadataWithAi}
                    className="inline-flex items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-[11px] font-semibold text-violet-800 hover:bg-violet-100 disabled:opacity-50"
                  >
                    {enhancingMeta ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    <span>{publishMeta.aiEnhanced ? 'AI Polished' : 'Polish w/ AI'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyPublishField('all')}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                  >
                    {copiedField === 'all' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedField === 'all' ? 'Copied' : 'Copy All'}</span>
                  </button>
                  <ConfirmActionButton
                    label="Reset"
                    confirmLabel="Reset?"
                    icon="reset"
                    title="Reset Title, Description & Tags back to auto-generated draft"
                    onConfirm={() => {
                      const fresh = generateExportVideoMetadata(project);
                      setPublishMeta(fresh);
                      setSelectedTitleIdx(0);
                      setEditableTitle(fresh.titles[0] ?? project.name);
                      setEditableDescription(fresh.description);
                      setEditableTagsCsv(fresh.tagsCsv);
                      pushToast('info', 'Publish Kit reset to auto-generated values.');
                    }}
                  />
                  <button
                    type="button"
                    onClick={downloadPublishBundle}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>.TXT</span>
                  </button>
                </div>
              </div>

              {/* Suggested Titles + Input */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="export-yt-title" className="text-[11px] font-semibold text-slate-700">
                    Video Title ({editableTitle.length}/100)
                  </label>
                  <button
                    type="button"
                    onClick={() => void copyPublishField('title')}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline"
                  >
                    {copiedField === 'title' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedField === 'title' ? 'Copied' : 'Copy Title'}</span>
                  </button>
                </div>
                {publishMeta.titles.length > 1 && (
                  <div className="flex flex-wrap gap-1">
                    {publishMeta.titles.map((titleOpt, idx) => (
                      <button
                        key={titleOpt}
                        type="button"
                        onClick={() => {
                          setSelectedTitleIdx(idx);
                          setEditableTitle(titleOpt);
                        }}
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                          selectedTitleIdx === idx
                            ? 'border-blue-500 bg-blue-50 text-blue-900'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        Option {idx + 1}
                      </button>
                    ))}
                  </div>
                )}
                <input
                  id="export-yt-title"
                  type="text"
                  value={editableTitle}
                  onChange={(e) => setEditableTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>

              {/* Description + Timestamps */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="export-yt-description" className="text-[11px] font-semibold text-slate-700">
                    Description &amp; Chapter Timestamps
                  </label>
                  <button
                    type="button"
                    onClick={() => void copyPublishField('description')}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline"
                  >
                    {copiedField === 'description' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedField === 'description' ? 'Copied' : 'Copy Description'}</span>
                  </button>
                </div>
                <textarea
                  id="export-yt-description"
                  rows={6}
                  value={editableDescription}
                  onChange={(e) => setEditableDescription(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-800 focus:border-blue-500 focus:outline-none"
                />
              </div>

              {/* Tags */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="export-yt-tags" className="text-[11px] font-semibold text-slate-700">
                    Video Tags ({editableTagsCsv.length}/500 chars)
                  </label>
                  <button
                    type="button"
                    onClick={() => void copyPublishField('tags')}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline"
                  >
                    {copiedField === 'tags' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedField === 'tags' ? 'Copied' : 'Copy Tags'}</span>
                  </button>
                </div>
                <textarea
                  id="export-yt-tags"
                  rows={2}
                  value={editableTagsCsv}
                  onChange={(e) => setEditableTagsCsv(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] leading-relaxed text-slate-800 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Privacy & Remotion Licensing Note */}
          <div className="flex items-start gap-2 text-[11px] text-slate-500 leading-relaxed">
            <ShieldCheck className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
            <p>
              Rendering runs entirely on your device using WebCodecs / Remotion Web Renderer—no
              frames or audio are uploaded. Keep this tab open during export. For commercial
              deployments by teams of 4+ people, review Remotion&apos;s Company License terms in the
              project README.
            </p>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex shrink-0 items-center justify-end gap-3 border-t border-slate-200 px-6 py-4">
          {isRendering ? (
            <button
              type="button"
              onClick={handleCancelExport}
              className="min-h-[44px] rounded-lg border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700 hover:bg-red-100"
            >
              Cancel Render
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const cues = buildTimedCaptionsForProject(project);
                  if (cues.length === 0) return;
                  const blob = new Blob([exportCaptionsToSrt(cues)], { type: 'text/plain;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `${project.name.replace(/[^a-z0-9_-]+/gi, '_') || 'captions'}.srt`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                disabled={buildTimedCaptionsForProject(project).length === 0}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download .SRT</span>
              </button>
              <button
                type="button"
                onClick={() => void handleStartExport()}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700"
              >
                <Film className="h-4 w-4" />
                <span>{outputFile ? 'Render Again' : 'Start Browser Render'}</span>
              </button>
            </>
          )}
        </div>
      </div>
      <ThumbnailMakerModal open={thumbModalOpen} project={project} onClose={() => setThumbModalOpen(false)} />
    </div>
  );
};
