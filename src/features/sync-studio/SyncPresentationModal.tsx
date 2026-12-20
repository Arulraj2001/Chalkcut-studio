import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  AudioWaveform,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileAudio,
  FileDown,
  FileText,
  FolderOpen,
  Loader2,
  Magnet,
  Mic,
  Pause,
  Play,
  Plus,
  Presentation,
  Scissors,
  Sparkles,
  Square,
  Subtitles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AspectRatio,
  SlideAnnotationStroke,
  TransitionType,
  TtsTimedSegment,
} from '../../types/project';
import { encodeFloat32ToWavBlob } from '../../engine/audioSynth';
import {
  createBlankImportedSlide,
  importSlideDeckFiles,
  type BlankBoardTheme,
  type ImportedDeckSlide,
} from '../../engine/slideDeckImporter';
import {
  alignSlidesToTranscript,
  applyAudioCutsToPcm,
  buildDeadAirCutSuggestions,
  computeWaveformPeaks,
  concatenatePerSlideAudioWithGaps,
  decodeAudioFileToMonoPcm,
  detectAcousticSilenceRanges,
  detectRetakeCandidates,
  estimateSlideTimingsByWeight,
  mapOriginalTimeToEditedTime,
  matchBulkAudioFilesToSlides,
  measureRecordingLoudness,
  remapSegmentsThroughCuts,
  transcribeAudioWithGemini,
  trimHeadTailSilencePcm,
  type AudioCutRegion,
  type RecordingLoudnessStats,
  type SilenceRange,
  type SlideMarker,
} from '../../engine/voiceSyncEngine';
import {
  enhanceSpeechAudioPcm,
  type AudioEnhancementPreset,
  type AudioEnhancementReport,
} from '../../engine/audioEnhancer';
import { estimateScriptReadSeconds, parseBulkSlideScripts } from '../../engine/scriptSplitter';
import { drawSceneAnnotationsAtTime } from '../../engine/annotationRenderer';
import { exportAnnotatedSlidesToPdfBlob } from '../../engine/annotatedPdfExporter';
import { ConfirmActionButton } from '../../components/ConfirmActionButton';
import { SlideAnnotationCanvas } from './SlideAnnotationCanvas';
import { useEditorStore } from '../../store/useEditorStore';

const GEMINI_KEY_STORAGE = 'chalkcut_optional_gemini_key';

type AudioSyncMode = 'single' | 'bulk' | 'record';

interface PerSlideAudioClip {
  id: string;
  name: string;
  samples: Float32Array;
  sampleRate: number;
  durationSec: number;
  previewUrl: string;
  matchReason?: 'number' | 'keyword' | 'order' | 'recorded' | 'manual';
  loudnessDb: number;
}

interface SyncPresentationModalProps {
  open: boolean;
  onClose: () => void;
}

function fmtTime(sec: number): string {
  const safe = Math.max(0, sec);
  const m = Math.floor(safe / 60);
  const s = safe - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}

export const SyncPresentationModal: React.FC<SyncPresentationModalProps> = ({ open, onClose }) => {
  const createProjectFromSyncedDeck = useEditorStore((s) => s.createProjectFromSyncedDeck);
  const pushToast = useEditorStore((s) => s.pushToast);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [audioMode, setAudioMode] = useState<AudioSyncMode>('single');

  // Deck state
  const [deckName, setDeckName] = useState('');
  const [slides, setSlides] = useState<ImportedDeckSlide[]>([]);
  const [deckWarnings, setDeckWarnings] = useState<string[]>([]);
  const [deckSourceKind, setDeckSourceKind] = useState<'pdf' | 'image' | 'pptx' | null>(null);
  const [loadingDeck, setLoadingDeck] = useState(false);
  const [blankTheme, setBlankTheme] = useState<BlankBoardTheme>('white');

  // Per-slide manual scripts & time-stamped annotations
  const [slideScripts, setSlideScripts] = useState<Record<string, string>>({});
  const [slideAnnotations, setSlideAnnotations] = useState<Record<string, SlideAnnotationStroke[]>>({});
  const [scriptFontSize, setScriptFontSize] = useState(13);
  const [bulkScriptModalOpen, setBulkScriptModalOpen] = useState(false);
  const [bulkScriptDraft, setBulkScriptDraft] = useState('');

  // Mode A: Single full recording state
  const [audioFileName, setAudioFileName] = useState('');
  const [rawSamples, setRawSamples] = useState<Float32Array | null>(null);
  const [sampleRate, setSampleRate] = useState(24000);
  const [rawDurationSec, setRawDurationSec] = useState(0);
  const [rawLoudness, setRawLoudness] = useState<RecordingLoudnessStats | null>(null);
  const [loadingAudio, setLoadingAudio] = useState(false);

  // Mode B & C: Per-slide audio clips state
  const [slideClips, setSlideClips] = useState<Record<string, PerSlideAudioClip | undefined>>({});
  const [unmatchedClips, setUnmatchedClips] = useState<PerSlideAudioClip[]>([]);
  const [trimHeadTail, setTrimHeadTail] = useState(true);
  const [interSlideGapSec, setInterSlideGapSec] = useState(0.5);
  const [silentHoldSec, setSilentHoldSec] = useState(4.0);
  const [loadingBulkAudio, setLoadingBulkAudio] = useState(false);

  // Mode C: Live mic + optional webcam PiP recording state
  const [recSlideIdx, setRecSlideIdx] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recElapsedSec, setRecElapsedSec] = useState(0);
  const [webcamEnabled, setWebcamEnabled] = useState(false);
  const [webcamStream, setWebcamStream] = useState<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recElapsedRef = useRef(0);
  const clipPreviewAudioRef = useRef<HTMLAudioElement | null>(null);
  const [playingClipId, setPlayingClipId] = useState<string | null>(null);

  // Studio Voice Enhancer & AI controls
  const [enhancePreset, setEnhancePreset] = useState<AudioEnhancementPreset>('studio-auto');
  const [enhanceStrengthPct, setEnhanceStrengthPct] = useState(85);
  const [enhanceReport, setEnhanceReport] = useState<AudioEnhancementReport | null>(null);
  const [removeDeadAir, setRemoveDeadAir] = useState(false);
  const [geminiApiKey, setGeminiApiKey] = useState<string>(() => {
    try {
      return localStorage.getItem(GEMINI_KEY_STORAGE) ?? '';
    } catch {
      return '';
    }
  });
  const [useAiTranscript, setUseAiTranscript] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [rawSilences, setRawSilences] = useState<SilenceRange[]>([]);
  const [cuts, setCuts] = useState<AudioCutRegion[]>([]);
  const [rawTranscript, setRawTranscript] = useState<TtsTimedSegment[]>([]);
  const [markers, setMarkers] = useState<SlideMarker[]>([]);
  const [autoMarkersBackup, setAutoMarkersBackup] = useState<SlideMarker[]>([]);

  // Step 3 playback & sync state
  const [editedAudioUrl, setEditedAudioUrl] = useState<string | null>(null);
  const [editedWavBlob, setEditedWavBlob] = useState<Blob | null>(null);
  const [editedDurationSec, setEditedDurationSec] = useState(0);
  const [editedSilences, setEditedSilences] = useState<SilenceRange[]>([]);
  const [editedSegments, setEditedSegments] = useState<TtsTimedSegment[]>([]);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [selectedSlideIdx, setSelectedSlideIdx] = useState(0);
  const [tapNextIdx, setTapNextIdx] = useState(1);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);
  const [transitionType, setTransitionType] = useState<TransitionType>('crossfade');
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [isBuilding, setIsBuilding] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const slideInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const bulkAudioInputRef = useRef<HTMLInputElement>(null);
  const bulkScriptInputRef = useRef<HTMLInputElement>(null);
  const singleSlotInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetSlideIdRef = useRef<string | null>(null);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const snippetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waveformCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingMarkerIdxRef = useRef<number | null>(null);
  const slidesRef = useRef<ImportedDeckSlide[]>([]);
  const editedUrlRef = useRef<string | null>(null);
  const clipUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    slidesRef.current = slides;
  }, [slides]);

  const stopWebcamStream = () => {
    if (webcamStream) {
      webcamStream.getTracks().forEach((t) => t.stop());
      setWebcamStream(null);
    }
    setWebcamEnabled(false);
  };

  const stopRecordingStream = () => {
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setIsRecording(false);
  };

  useEffect(() => {
    return () => {
      stopRecordingStream();
      slidesRef.current.forEach((s) => URL.revokeObjectURL(s.previewUrl));
      clipUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      if (editedUrlRef.current) URL.revokeObjectURL(editedUrlRef.current);
      if (snippetTimerRef.current) clearTimeout(snippetTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) {
      stopRecordingStream();
      stopWebcamStream();
      if (audioElRef.current) audioElRef.current.pause();
      if (clipPreviewAudioRef.current) clipPreviewAudioRef.current.pause();
      setIsPlaying(false);
      setPlayingClipId(null);
    }
  }, [open]);

  const activeCuts = useMemo(() => cuts.filter((c) => c.enabled), [cuts]);
  const totalTrimmedSec = useMemo(
    () => activeCuts.reduce((acc, c) => acc + Math.max(0, c.endSec - c.startSec), 0),
    [activeCuts],
  );
  const matchedPerSlideCount = useMemo(
    () => slides.filter((s) => Boolean(slideClips[s.id])).length,
    [slides, slideClips],
  );

  // Full Reset helper
  const handleResetEntireStudio = () => {
    stopRecordingStream();
    stopWebcamStream();
    slides.forEach((s) => URL.revokeObjectURL(s.previewUrl));
    clipUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    clipUrlsRef.current = [];
    if (editedUrlRef.current) {
      URL.revokeObjectURL(editedUrlRef.current);
      editedUrlRef.current = null;
    }
    setStep(1);
    setDeckName('');
    setSlides([]);
    setDeckWarnings([]);
    setDeckSourceKind(null);
    setSlideScripts({});
    setSlideAnnotations({});
    setAudioFileName('');
    setRawSamples(null);
    setRawDurationSec(0);
    setRawLoudness(null);
    setSlideClips({});
    setUnmatchedClips([]);
    setRawSilences([]);
    setCuts([]);
    setRawTranscript([]);
    setMarkers([]);
    setAutoMarkersBackup([]);
    setEditedAudioUrl(null);
    setEditedWavBlob(null);
    setEditedDurationSec(0);
    setEditedSegments([]);
    setWaveformPeaks([]);
    setEnhanceReport(null);
    setErrorMsg(null);
    setStatusMsg(null);
    setRecSlideIdx(0);
    setSelectedSlideIdx(0);
    pushToast('info', 'Sync Studio reset cleanly.');
  };

  const handleApiKeyChange = (val: string) => {
    setGeminiApiKey(val);
    try {
      if (val.trim()) localStorage.setItem(GEMINI_KEY_STORAGE, val.trim());
      else localStorage.removeItem(GEMINI_KEY_STORAGE);
    } catch {
      // ignore storage errors
    }
  };

  const decodeBlobToClip = async (
    blob: Blob,
    name: string,
    matchReason: PerSlideAudioClip['matchReason'],
  ): Promise<PerSlideAudioClip> => {
    const decoded = await decodeAudioFileToMonoPcm(blob, 24000);
    const stats = measureRecordingLoudness(decoded.samples, decoded.sampleRate);
    const wavBlob = encodeFloat32ToWavBlob(decoded.samples, decoded.sampleRate);
    const previewUrl = URL.createObjectURL(wavBlob);
    clipUrlsRef.current.push(previewUrl);
    return {
      id: `pclip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name,
      samples: decoded.samples,
      sampleRate: decoded.sampleRate,
      durationSec: decoded.durationSec,
      previewUrl,
      matchReason,
      loudnessDb: stats.meanDb,
    };
  };

  // Upload PDF / PPTX / PNGs (auto-seeds PPTX speaker notes into slideScripts!)
  const handleSlidesUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    setLoadingDeck(true);
    setStatusMsg('Reading slide deck...');
    try {
      slides.forEach((s) => URL.revokeObjectURL(s.previewUrl));
      const res = await importSlideDeckFiles(Array.from(fileList), (_pct, msg) => setStatusMsg(msg));
      setSlides(res.slides);
      setDeckName((prev) => prev || res.deckName);
      setDeckSourceKind(res.sourceKind);
      setDeckWarnings(res.warnings);
      const seededScripts: Record<string, string> = {};
      for (const s of res.slides) {
        if (s.notes?.trim()) seededScripts[s.id] = s.notes.trim();
      }
      setSlideScripts(seededScripts);
      setSlideAnnotations({});
      setMarkers([]);
      setSlideClips({});
      setUnmatchedClips([]);
      setRecSlideIdx(0);
      setSelectedSlideIdx(0);
      setTapNextIdx(res.slides.length > 1 ? 1 : 0);
      pushToast('success', `Loaded ${res.slides.length} slides from ${res.sourceKind.toUpperCase()}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import slides.');
    } finally {
      setLoadingDeck(false);
      setStatusMsg(null);
    }
  };

  // Insert blank whiteboard / chalkboard / dot-grid / ruled / graph slide at ANY index
  const handleInsertBlankSlide = async (insertIdx: number) => {
    try {
      const refSlide = slides[0];
      const blank = await createBlankImportedSlide({
        theme: blankTheme,
        width: refSlide?.width || 1920,
        height: refSlide?.height || 1080,
      });
      setSlides((prev) => {
        const next = [...prev];
        next.splice(Math.max(0, Math.min(prev.length, insertIdx)), 0, blank);
        return next.map((s, i) => ({ ...s, order: i }));
      });
      pushToast('success', `Inserted blank ${blankTheme} slide at position ${insertIdx + 1}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create blank slide.');
    }
  };

  const handleDeleteSlide = (idx: number) => {
    const target = slides[idx];
    if (!target) return;
    URL.revokeObjectURL(target.previewUrl);
    setSlides((prev) => prev.filter((_, i) => i !== idx).map((s, i) => ({ ...s, order: i })));
    setSlideClips((prev) => {
      const next = { ...prev };
      delete next[target.id];
      return next;
    });
    setSlideScripts((prev) => {
      const next = { ...prev };
      delete next[target.id];
      return next;
    });
    setSlideAnnotations((prev) => {
      const next = { ...prev };
      delete next[target.id];
      return next;
    });
    setRecSlideIdx((i) => Math.max(0, Math.min(slides.length - 2, i)));
  };

  // Apply bulk script (file or pasted text) across slides
  const applyBulkScriptText = (raw: string) => {
    if (slides.length === 0) {
      pushToast('info', 'Upload your slide deck first so scripts map onto slides.');
      return;
    }
    const parsed = parseBulkSlideScripts(raw, slides.length);
    if (parsed.totalMatched === 0) {
      pushToast('error', 'No scripts detected. Use === Slide 1 ===, --- dividers, CSV, or JSON.');
      return;
    }
    setSlideScripts((prev) => {
      const next = { ...prev };
      Object.entries(parsed.scriptsBySlideIndex).forEach(([idxStr, text]) => {
        const sl = slides[Number(idxStr)];
        if (sl) next[sl.id] = text;
      });
      return next;
    });
    setBulkScriptModalOpen(false);
    setBulkScriptDraft('');
    pushToast('success', `Loaded ${parsed.totalMatched} slide script(s) (format: ${parsed.format.toUpperCase()}).`);
  };

  // Mode A: Single full recording upload
  const handleSingleAudioUpload = async (file: File | null) => {
    if (!file) return;
    setErrorMsg(null);
    setLoadingAudio(true);
    setStatusMsg(`Decoding "${file.name}" locally...`);
    try {
      const decoded = await decodeAudioFileToMonoPcm(file, 24000);
      const stats = measureRecordingLoudness(decoded.samples, decoded.sampleRate);
      const silences = detectAcousticSilenceRanges(decoded.samples, decoded.sampleRate, { minSilenceSec: 0.55 });
      const deadAirCuts = buildDeadAirCutSuggestions(silences, { triggerSec: 1.25, keepPaddingSec: 0.35 }).map(
        (c) => ({ ...c, enabled: false }),
      );

      setAudioFileName(file.name);
      setRawSamples(decoded.samples);
      setSampleRate(decoded.sampleRate);
      setRawDurationSec(decoded.durationSec);
      setRawLoudness(stats);
      setRawSilences(silences);
      setCuts(deadAirCuts);
      setRawTranscript([]);
      setMarkers([]);
      setEnhanceReport(null);
      setDeckName((prev) => prev || file.name.replace(/\.[^.]+$/, ''));
      pushToast('success', `Decoded ${fmtTime(decoded.durationSec)} recording (${stats.meanDb} dB avg).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to decode audio file.');
    } finally {
      setLoadingAudio(false);
      setStatusMsg(null);
    }
  };

  // Mode B: Bulk per-slide audio upload
  const handleBulkAudioUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || slides.length === 0) return;
    setErrorMsg(null);
    setLoadingBulkAudio(true);
    const files = Array.from(fileList);
    try {
      const decodedClips: PerSlideAudioClip[] = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        setStatusMsg(`Decoding audio ${i + 1} of ${files.length}: "${f.name}"...`);
        const clip = await decodeBlobToClip(f, f.name, 'order');
        decodedClips.push(clip);
      }

      const slideInputs = slides.map((s) => ({
        id: s.id,
        order: s.order,
        title: s.title,
        text: slideScripts[s.id] || s.text,
        notes: s.notes,
      }));
      const matched = matchBulkAudioFilesToSlides(decodedClips, slideInputs);

      const nextMap: Record<string, PerSlideAudioClip | undefined> = {};
      for (const s of slides) {
        const c = matched.assignedBySlideId[s.id];
        if (c) {
          const reason = matched.matchReasonBySlideId[s.id];
          nextMap[s.id] = { ...c, matchReason: reason === 'missing' ? 'order' : reason };
        }
      }
      setSlideClips(nextMap);
      setUnmatchedClips(matched.unmatchedFiles);
      const assignedCount = Object.values(nextMap).filter(Boolean).length;
      pushToast(
        'success',
        `Matched ${assignedCount}/${slides.length} slide audio clip(s)${matched.unmatchedFiles.length > 0 ? ` (${matched.unmatchedFiles.length} extra)` : ''}.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to decode bulk audio files.');
    } finally {
      setLoadingBulkAudio(false);
      setStatusMsg(null);
    }
  };

  const handleReplaceSingleSlideClip = async (file: File | null) => {
    const targetSlideId = replaceTargetSlideIdRef.current;
    replaceTargetSlideIdRef.current = null;
    if (!file || !targetSlideId) return;
    setErrorMsg(null);
    setStatusMsg(`Decoding "${file.name}"...`);
    try {
      const clip = await decodeBlobToClip(file, file.name, 'manual');
      setSlideClips((prev) => ({ ...prev, [targetSlideId]: clip }));
      pushToast('success', `Attached "${file.name}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to decode clip.');
    } finally {
      setStatusMsg(null);
    }
  };

  const swapSlideClips = (idxA: number, idxB: number) => {
    if (idxA < 0 || idxB < 0 || idxA >= slides.length || idxB >= slides.length) return;
    const idA = slides[idxA].id;
    const idB = slides[idxB].id;
    setSlideClips((prev) => ({ ...prev, [idA]: prev[idB], [idB]: prev[idA] }));
  };

  const assignUnmatchedClipToFirstEmpty = (clip: PerSlideAudioClip) => {
    const empty = slides.find((s) => !slideClips[s.id]);
    if (!empty) {
      pushToast('info', 'All slides already have audio. Remove one first to assign this clip.');
      return;
    }
    setSlideClips((prev) => ({ ...prev, [empty.id]: { ...clip, matchReason: 'manual' } }));
    setUnmatchedClips((prev) => prev.filter((c) => c.id !== clip.id));
  };

  const togglePlayClipPreview = (clip: PerSlideAudioClip) => {
    const el = clipPreviewAudioRef.current;
    if (!el) return;
    if (playingClipId === clip.id && !el.paused) {
      el.pause();
      setPlayingClipId(null);
      return;
    }
    el.src = clip.previewUrl;
    setPlayingClipId(clip.id);
    void el.play().catch(() => setPlayingClipId(null));
  };

  // Toggle optional teacher webcam PiP preview
  const toggleWebcamPiP = async () => {
    if (webcamEnabled) {
      stopWebcamStream();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 320 }, audio: false });
      setWebcamStream(stream);
      setWebcamEnabled(true);
    } catch (err) {
      pushToast('error', err instanceof Error ? `Camera error: ${err.message}` : 'Could not open webcam.');
    }
  };

  // Mode C: Live mic recording per slide (browser noiseSuppression off so Studio Enhancer gets clean signal!)
  const startRecordingSlide = async () => {
    if (isRecording || slides.length === 0) return;
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { noiseSuppression: false, echoCancellation: true, autoGainControl: false },
      });
      mediaStreamRef.current = stream;
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      recChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      const targetSlide = slides[recSlideIdx];
      recorder.onstop = async () => {
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(recChunksRef.current, { type: mime });
        stopRecordingStream();
        if (blob.size < 400 || !targetSlide) return;
        setStatusMsg(`Saving recording for Slide ${recSlideIdx + 1}...`);
        try {
          const clip = await decodeBlobToClip(blob, `Slide_${recSlideIdx + 1}_Recording.webm`, 'recorded');
          setSlideClips((prev) => ({ ...prev, [targetSlide.id]: clip }));
          pushToast('success', `Recorded Slide ${recSlideIdx + 1} (${fmtTime(clip.durationSec)}).`);
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to decode recorded audio.');
        } finally {
          setStatusMsg(null);
        }
      };

      mediaRecorderRef.current = recorder;
      recElapsedRef.current = 0;
      setRecElapsedSec(0);
      setIsRecording(true);
      recorder.start();
      recTimerRef.current = setInterval(() => {
        recElapsedRef.current += 0.1;
        setRecElapsedSec(recElapsedRef.current);
      }, 100);
    } catch (err) {
      stopRecordingStream();
      setErrorMsg(
        err instanceof Error
          ? `Microphone error: ${err.message}`
          : 'Could not access microphone. Check browser permissions.',
      );
    }
  };

  const stopRecordingSlide = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') rec.stop();
    else stopRecordingStream();
  };

  const handleToggleDeadAir = (checked: boolean) => {
    setRemoveDeadAir(checked);
    setCuts((prev) => prev.map((c) => (c.kind === 'dead-air' ? { ...c, enabled: checked } : c)));
  };

  // Mode A Step 2: Run Single-File Auto-Sync + Studio Voice Enhancement
  const handleRunSingleAutoSync = async (preferAi: boolean) => {
    if (!rawSamples || slides.length === 0) return;
    setErrorMsg(null);
    setIsAnalyzing(true);
    try {
      let workingTranscript = rawTranscript;
      let nextCuts = cuts.filter((c) => c.kind !== 'retake');

      if (preferAi && geminiApiKey.trim()) {
        setStatusMsg('Transcribing voice-over with Gemini AI for exact slide matching...');
        workingTranscript = await transcribeAudioWithGemini({
          samples: rawSamples,
          sampleRate,
          apiKey: geminiApiKey.trim(),
          slideTitles: slides.map((s) => s.title),
          onProgress: (_pct, msg) => setStatusMsg(msg),
        });
        setRawTranscript(workingTranscript);

        const retakeSuggestions = detectRetakeCandidates(workingTranscript);
        nextCuts = [...nextCuts, ...retakeSuggestions];
        setCuts(nextCuts);
        if (retakeSuggestions.length > 0) {
          pushToast('info', `Found ${retakeSuggestions.length} possible retake(s) — review before trimming.`);
        }
      }

      const slideInputs = slides.map((s) => ({
        id: s.id,
        order: s.order,
        title: s.title,
        text: slideScripts[s.id] || s.text,
        notes: s.notes,
      }));
      const rawMarkers =
        workingTranscript.length > 0
          ? alignSlidesToTranscript(slideInputs, workingTranscript, rawSilences, rawDurationSec)
          : estimateSlideTimingsByWeight(slideInputs, rawSilences, rawDurationSec);

      setMarkers(rawMarkers);
      await finalizeSingleAudioToReview(rawSamples, sampleRate, nextCuts, workingTranscript, rawMarkers);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Auto-sync failed.');
    } finally {
      setIsAnalyzing(false);
      setStatusMsg(null);
    }
  };

  const finalizeSingleAudioToReview = async (
    baseSamples: Float32Array,
    sr: number,
    cutList: AudioCutRegion[],
    transcriptList: TtsTimedSegment[],
    originalMarkers: SlideMarker[],
  ) => {
    setStatusMsg(
      enhancePreset === 'off'
        ? 'Preparing audio & waveform...'
        : `Enhancing voice (${enhancePreset}) & removing background noise...`,
    );
    await new Promise((r) => setTimeout(r, 20));

    const trimmed = applyAudioCutsToPcm(baseSamples, sr, cutList);
    const enhanced = enhanceSpeechAudioPcm(trimmed, sr, {
      preset: enhancePreset,
      strength: enhanceStrengthPct / 100,
    });
    setEnhanceReport(enhanced.report);
    const processed = enhanced.samples;
    const processedDur = processed.length / sr;

    const wavBlob = encodeFloat32ToWavBlob(processed, sr);
    if (editedUrlRef.current) URL.revokeObjectURL(editedUrlRef.current);
    const url = URL.createObjectURL(wavBlob);
    editedUrlRef.current = url;

    const peaks = computeWaveformPeaks(processed, 900);
    const sils = detectAcousticSilenceRanges(processed, sr, { minSilenceSec: 0.45 });
    const remappedSegs = remapSegmentsThroughCuts(transcriptList, cutList, baseSamples.length / sr);

    const remappedMarkers: SlideMarker[] = originalMarkers.map((m, idx) => {
      if (idx === 0) return { ...m, startSec: 0 };
      const mapped = mapOriginalTimeToEditedTime(m.startSec, cutList, baseSamples.length / sr);
      return { ...m, startSec: Math.min(Math.max(0.5, processedDur - 0.5), mapped) };
    });
    for (let i = 1; i < remappedMarkers.length; i++) {
      if (remappedMarkers[i].startSec <= remappedMarkers[i - 1].startSec + 0.5) {
        remappedMarkers[i].startSec = Math.min(
          processedDur - 0.25,
          Number((remappedMarkers[i - 1].startSec + 1.0).toFixed(3)),
        );
      }
    }

    setEditedWavBlob(wavBlob);
    setEditedAudioUrl(url);
    setEditedDurationSec(processedDur);
    setWaveformPeaks(peaks);
    setEditedSilences(sils);
    setEditedSegments(remappedSegs);
    setMarkers(remappedMarkers);
    setAutoMarkersBackup(remappedMarkers);
    setPlayheadSec(0);
    setSelectedSlideIdx(0);
    setTapNextIdx(remappedMarkers.length > 1 ? 1 : 0);
    setStep(3);
  };

  // Mode B & C Step 2: Trim + Enhance + Stitch per-slide clips (plus manual scripts -> offline captions!)
  const handleBuildPerSlideTimeline = async () => {
    if (slides.length === 0) return;
    setErrorMsg(null);
    setIsAnalyzing(true);
    try {
      setStatusMsg('Trimming, noise-suppressing, mastering & stitching per-slide clips...');
      await new Promise((r) => setTimeout(r, 20));
      const sr = 24000;
      let totalNoiseRed = 0;
      let enhancedCount = 0;
      let lastReport: AudioEnhancementReport | null = null;

      const stitchItems = slides.map((s, idx) => {
        const clip = slideClips[s.id];
        if (!clip) {
          return { slideId: s.id, order: idx, samples: null, silentHoldSec };
        }
        const trimmed = trimHeadTail ? trimHeadTailSilencePcm(clip.samples, sr, { padSec: 0.08 }) : clip.samples;
        const enh = enhanceSpeechAudioPcm(trimmed, sr, {
          preset: enhancePreset,
          strength: enhanceStrengthPct / 100,
        });
        totalNoiseRed += enh.report.noiseReductionDb;
        enhancedCount++;
        lastReport = enh.report;
        return { slideId: s.id, order: idx, samples: enh.samples };
      });

      if (lastReport && enhancedCount > 0) {
        setEnhanceReport({
          ...(lastReport as AudioEnhancementReport),
          noiseReductionDb: Number((totalNoiseRed / enhancedCount).toFixed(1)),
        });
      }

      const stitched = concatenatePerSlideAudioWithGaps(stitchItems, sr, interSlideGapSec);

      let transcriptSegs: TtsTimedSegment[] = [];
      if (useAiTranscript && geminiApiKey.trim() && stitched.totalDurationSec > 0.5) {
        setStatusMsg('Transcribing stitched audio for burned-in captions...');
        transcriptSegs = await transcribeAudioWithGemini({
          samples: stitched.samples,
          sampleRate: sr,
          apiKey: geminiApiKey.trim(),
          slideTitles: slides.map((s) => s.title),
          onProgress: (_pct, msg) => setStatusMsg(msg),
        });
      } else {
        // Offline caption fallback straight from manual slide scripts!
        stitched.markers.forEach((m, idx) => {
          const sl = slides[idx];
          const manual = slideScripts[sl.id]?.trim();
          const clip = slideClips[sl.id];
          if (manual && clip) {
            const endSec = idx < stitched.markers.length - 1 ? stitched.markers[idx + 1].startSec - interSlideGapSec : stitched.totalDurationSec;
            if (endSec > m.startSec + 0.3) {
              transcriptSegs.push({
                text: manual,
                startOffsetSec: Number(m.startSec.toFixed(3)),
                endOffsetSec: Number(endSec.toFixed(3)),
              });
            }
          }
        });
      }

      const wavBlob = encodeFloat32ToWavBlob(stitched.samples, sr);
      if (editedUrlRef.current) URL.revokeObjectURL(editedUrlRef.current);
      const url = URL.createObjectURL(wavBlob);
      editedUrlRef.current = url;

      setEditedWavBlob(wavBlob);
      setEditedAudioUrl(url);
      setEditedDurationSec(stitched.totalDurationSec);
      setWaveformPeaks(computeWaveformPeaks(stitched.samples, 900));
      setEditedSilences(detectAcousticSilenceRanges(stitched.samples, sr, { minSilenceSec: 0.4 }));
      setEditedSegments(transcriptSegs);
      setMarkers(stitched.markers);
      setAutoMarkersBackup(stitched.markers);
      setPlayheadSec(0);
      setSelectedSlideIdx(0);
      setTapNextIdx(stitched.markers.length > 1 ? 1 : 0);
      setStep(3);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to stitch per-slide audio.');
    } finally {
      setIsAnalyzing(false);
      setStatusMsg(null);
    }
  };

  const handleExportAnnotatedPdf = async () => {
    if (slides.length === 0 || exportingPdf) return;
    setExportingPdf(true);
    try {
      const pdfBlob = await exportAnnotatedSlidesToPdfBlob(
        slides.map((s) => ({
          previewUrl: s.previewUrl,
          width: s.width,
          height: s.height,
          annotations: slideAnnotations[s.id],
        })),
        drawSceneAnnotationsAtTime,
      );
      const url = URL.createObjectURL(pdfBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(deckName || 'lecture').replace(/[^a-zA-Z0-9_-]/g, '_')}_annotated_notes.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      pushToast('success', 'Downloaded annotated slide notes PDF!');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to export annotated PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  useEffect(() => {
    if (audioElRef.current) audioElRef.current.playbackRate = playbackRate;
  }, [playbackRate, editedAudioUrl]);

  const activeSlideAtPlayhead = useMemo(() => {
    let idx = 0;
    for (let i = 0; i < markers.length; i++) {
      if (playheadSec >= markers[i].startSec - 0.02) idx = i;
    }
    return idx;
  }, [markers, playheadSec]);

  const activeCaptionText = useMemo(() => {
    const hit = editedSegments.find((s) => playheadSec >= s.startOffsetSec && playheadSec <= s.endOffsetSec);
    return hit?.text ?? '';
  }, [editedSegments, playheadSec]);

  const handleMarkNextSlide = () => {
    if (markers.length <= 1) return;
    const t = audioElRef.current ? audioElRef.current.currentTime : playheadSec;
    const targetIdx = Math.min(markers.length - 1, Math.max(1, tapNextIdx));
    setMarkers((prev) => {
      const next = [...prev];
      const minB = next[targetIdx - 1].startSec + 0.5;
      const maxB = targetIdx < next.length - 1 ? next[targetIdx + 1].startSec - 0.5 : editedDurationSec - 0.4;
      next[targetIdx] = {
        ...next[targetIdx],
        startSec: Number(Math.max(minB, Math.min(Math.max(minB, maxB), t)).toFixed(3)),
        confidence: 'manual',
        reason: 'Tapped live',
      };
      return next;
    });
    setSelectedSlideIdx(targetIdx);
    setTapNextIdx((prev) => Math.min(markers.length - 1, prev + 1));
  };

  useEffect(() => {
    if (!open || step !== 3) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.code === 'Space' || e.key === 'ArrowRight') && isPlaying) {
        e.preventDefault();
        handleMarkNextSlide();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const canvas = waveformCanvasRef.current;
    if (!canvas || waveformPeaks.length === 0 || editedDurationSec <= 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
    for (const s of editedSilences) {
      const x1 = (s.startSec / editedDurationSec) * w;
      const x2 = (s.endSec / editedDurationSec) * w;
      ctx.fillRect(x1, 0, Math.max(1, x2 - x1), h);
    }

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const barW = w / waveformPeaks.length;
    for (let i = 0; i < waveformPeaks.length; i++) {
      const amp = waveformPeaks[i];
      const t = (i / waveformPeaks.length) * editedDurationSec;
      ctx.fillStyle = t <= playheadSec ? '#38BDF8' : '#64748B';
      const bh = Math.max(2, amp * (h * 0.78));
      ctx.fillRect(i * barW, (h - bh) / 2, Math.max(1, barW - 0.4), bh);
    }

    markers.forEach((m, idx) => {
      if (idx === 0) return;
      const x = (m.startSec / editedDurationSec) * w;
      const isSelected = idx === selectedSlideIdx;
      ctx.strokeStyle = isSelected ? '#FACC15' : m.confidence === 'manual' ? '#34D399' : '#F97316';
      ctx.lineWidth = isSelected ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();

      ctx.fillStyle = isSelected ? '#FACC15' : m.confidence === 'manual' ? '#10B981' : '#F97316';
      ctx.fillRect(x - 10, 2, 22, 16);
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(idx + 1), x + 1, 13);
    });

    const px = (playheadSec / editedDurationSec) * w;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
  }, [waveformPeaks, editedDurationSec, markers, playheadSec, selectedSlideIdx, editedSilences]);

  const handleWaveformPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = waveformCanvasRef.current;
    if (!canvas || editedDurationSec <= 0) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const clickSec = ratio * editedDurationSec;

    const grabThresholdSec = (10 / rect.width) * editedDurationSec;
    let foundIdx: number | null = null;
    for (let i = 1; i < markers.length; i++) {
      if (Math.abs(markers[i].startSec - clickSec) <= grabThresholdSec) {
        foundIdx = i;
        break;
      }
    }

    if (foundIdx !== null) {
      draggingMarkerIdxRef.current = foundIdx;
      setSelectedSlideIdx(foundIdx);
      (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
    } else if (audioElRef.current) {
      audioElRef.current.currentTime = clickSec;
      setPlayheadSec(clickSec);
    }
  };

  const handleWaveformPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const idx = draggingMarkerIdxRef.current;
    const canvas = waveformCanvasRef.current;
    if (idx === null || !canvas || editedDurationSec <= 0) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const sec = ratio * editedDurationSec;
    setMarkers((prev) => {
      const next = [...prev];
      const minB = next[idx - 1].startSec + 0.5;
      const maxB = idx < next.length - 1 ? next[idx + 1].startSec - 0.5 : editedDurationSec - 0.5;
      next[idx] = {
        ...next[idx],
        startSec: Number(Math.max(minB, Math.min(Math.max(minB, maxB), sec)).toFixed(3)),
        confidence: 'manual',
        reason: 'Dragged marker',
      };
      return next;
    });
  };

  const handleWaveformPointerUp = () => {
    draggingMarkerIdxRef.current = null;
  };

  const nudgeMarker = (idx: number, delta: number) => {
    if (idx === 0) return;
    setMarkers((prev) => {
      const next = [...prev];
      const minB = next[idx - 1].startSec + 0.5;
      const maxB = idx < next.length - 1 ? next[idx + 1].startSec - 0.5 : editedDurationSec - 0.5;
      next[idx] = {
        ...next[idx],
        startSec: Number(Math.max(minB, Math.min(Math.max(minB, maxB), next[idx].startSec + delta)).toFixed(3)),
        confidence: 'manual',
      };
      return next;
    });
  };

  const snapMarkerToSilence = (idx: number) => {
    if (idx === 0 || editedSilences.length === 0) return;
    const cur = markers[idx].startSec;
    let best = cur;
    let bestDist = 2.5;
    for (const s of editedSilences) {
      const d = Math.abs(s.midSec - cur);
      if (d < bestDist) {
        bestDist = d;
        best = s.midSec;
      }
    }
    if (best !== cur) nudgeMarker(idx, best - cur);
  };

  const previewAtTime = (startSec: number, lenSec = 2.2) => {
    const el = audioElRef.current;
    if (!el) return;
    if (snippetTimerRef.current) clearTimeout(snippetTimerRef.current);
    el.currentTime = Math.max(0, startSec);
    setPlayheadSec(Math.max(0, startSec));
    void el.play();
    setIsPlaying(true);
    snippetTimerRef.current = setTimeout(() => {
      el.pause();
      setIsPlaying(false);
    }, lenSec * 1000);
  };

  const togglePlayPause = () => {
    const el = audioElRef.current;
    if (!el) return;
    if (snippetTimerRef.current) clearTimeout(snippetTimerRef.current);
    if (el.paused) {
      void el.play();
      setIsPlaying(true);
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const handleBuildProject = async () => {
    if (!editedWavBlob || slides.length === 0 || markers.length === 0 || isBuilding) return;
    setIsBuilding(true);
    setErrorMsg(null);
    try {
      const slidePayloads = slides.map((s, idx) => {
        const startSec = idx === 0 ? 0 : markers[idx]?.startSec ?? 0;
        const nextStart = idx < slides.length - 1 ? markers[idx + 1]?.startSec ?? editedDurationSec : editedDurationSec;
        return {
          title: s.title,
          text: slideScripts[s.id] || s.text,
          notes: slideScripts[s.id] || s.notes,
          blob: s.blob,
          width: s.width,
          height: s.height,
          startSec,
          durationSec: Math.max(1.0, nextStart - startSec),
          annotations: slideAnnotations[s.id],
        };
      });

      await createProjectFromSyncedDeck({
        name: deckName.trim() || 'Synced Presentation',
        aspectRatio,
        fps: 30,
        transitionType,
        transitionDuration: 0.45,
        captionsEnabled: captionsEnabled && editedSegments.length > 0,
        slides: slidePayloads,
        audioBlob: editedWavBlob,
        audioDurationSec: editedDurationSec,
        transcriptSegments: editedSegments.length > 0 ? editedSegments : undefined,
        audioName: `${deckName.slice(0, 26) || 'Lecture'} (${enhancePreset === 'off' ? 'Raw' : 'Enhanced'})`,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create project.');
    } finally {
      setIsBuilding(false);
    }
  };

  if (!open) return null;

  const canGoStep2 =
    slides.length > 0 &&
    (audioMode === 'single' ? Boolean(rawSamples) : matchedPerSlideCount > 0);
  const previewSlideIdx = isPlaying ? activeSlideAtPlayhead : selectedSlideIdx;
  const previewSlide = slides[previewSlideIdx] ?? slides[0];
  const previewSlideStart = previewSlideIdx === 0 ? 0 : markers[previewSlideIdx]?.startSec ?? 0;
  const recSlide = slides[recSlideIdx] ?? slides[0];
  const recSlideClip = recSlide ? slideClips[recSlide.id] : undefined;
  const recScript = recSlide ? (slideScripts[recSlide.id] ?? '') : '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-studio-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto"
    >
      <audio ref={clipPreviewAudioRef} onEnded={() => setPlayingClipId(null)} className="hidden" />
      <input
        ref={singleSlotInputRef}
        type="file"
        accept="audio/*,.m4a,.mp3,.wav,.aac,.ogg,.webm"
        onChange={(e) => {
          void handleReplaceSingleSlideClip(e.target.files?.[0] ?? null);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={bulkScriptInputRef}
        type="file"
        accept=".txt,.md,.csv,.json,text/plain,text/markdown,text/csv,application/json"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) applyBulkScriptText(await f.text());
          e.target.value = '';
        }}
        className="hidden"
      />

      <div className="flex max-h-[93vh] w-full max-w-5xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl my-auto">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <AudioWaveform className="h-5 w-5" />
            </div>
            <div>
              <h2 id="sync-studio-title" className="text-lg font-bold text-slate-900">
                Sync PPT / PDF + Voice-Over Studio
              </h2>
              <p className="text-xs text-slate-500">
                Step {step} of 3 ·{' '}
                {step === 1
                  ? 'Upload Slides, Blank Boards, Scripts & Audio'
                  : step === 2
                    ? 'Studio Noise Suppression, Voice Enhance & Auto-Sync'
                    : 'Waveform, Pen Annotations, Captions & Export'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {(slides.length > 0 || rawSamples) && (
              <ConfirmActionButton
                label="Reset All"
                confirmLabel="Reset?"
                icon="reset"
                onConfirm={handleResetEntireStudio}
              />
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close sync studio"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {errorMsg && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {statusMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-semibold text-blue-900">
              <Loader2 className="h-4 w-4 animate-spin text-blue-600 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}

          {/* STEP 1 */}
          {step === 1 && (
            <div className="space-y-4">
              {/* Slides Upload & Blank Board Insertion */}
              <div className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-4 flex flex-col gap-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                      <Presentation className="h-5 w-5 text-indigo-600" />
                      <span>1. Slide Deck (PDF, PPTX, Images, or Blank Whiteboards)</span>
                    </div>
                    <p className="text-xs text-slate-600">
                      PDF gives 100% pixel-perfect 1080p frames. You can also insert blank whiteboard/chalkboard slides anywhere!
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {slides.length > 0 && (
                      <ConfirmActionButton
                        label="Clear Deck"
                        confirmLabel="Clear?"
                        onConfirm={() => {
                          slides.forEach((s) => URL.revokeObjectURL(s.previewUrl));
                          setSlides([]);
                          setSlideClips({});
                          setSlideScripts({});
                          setSlideAnnotations({});
                        }}
                      />
                    )}
                    <button
                      type="button"
                      disabled={loadingDeck}
                      onClick={() => slideInputRef.current?.click()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-indigo-600 disabled:opacity-50"
                    >
                      {loadingDeck ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                      <span>{slides.length > 0 ? `Replace (${slides.length})` : 'Upload Deck'}</span>
                    </button>
                    <select
                      aria-label="Blank board style"
                      value={blankTheme}
                      onChange={(e) => setBlankTheme(e.target.value as BlankBoardTheme)}
                      className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium"
                    >
                      <option value="white">Whiteboard</option>
                      <option value="chalkboard">Chalkboard</option>
                      <option value="dot-grid">Dot-Grid</option>
                      <option value="ruled">Ruled Paper</option>
                      <option value="graph">Graph Grid</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleInsertBlankSlide(slides.length)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Blank Slide</span>
                    </button>
                  </div>
                  <input
                    ref={slideInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.pptx,image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      void handleSlidesUpload(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </div>

                {slides.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {slides.map((s, i) => (
                      <div key={s.id} className="group relative shrink-0 w-24 space-y-0.5">
                        <img
                          src={s.previewUrl}
                          alt={`Slide ${i + 1}`}
                          className="h-14 w-24 rounded border border-slate-200 object-cover bg-white"
                        />
                        <div className="flex items-center justify-between text-[10px] text-slate-600 font-semibold">
                          <span>#{i + 1}</span>
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              title="Insert blank slide after"
                              onClick={() => void handleInsertBlankSlide(i + 1)}
                              className="rounded px-1 text-indigo-700 hover:bg-indigo-100"
                            >
                              +
                            </button>
                            <button
                              type="button"
                              title="Delete slide"
                              onClick={() => handleDeleteSlide(i)}
                              className="rounded px-1 text-rose-600 hover:bg-rose-100"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {deckWarnings.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                  {deckWarnings.map((w) => (
                    <p key={w}>{w}</p>
                  ))}
                  {deckSourceKind === 'pptx' && (
                    <p className="font-mono text-[11px] text-amber-950 pt-0.5">
                      Tip: npm run pptx:pdf -- &quot;path/to/deck.pptx&quot;
                    </p>
                  )}
                </div>
              )}

              {/* 2. Audio Mode Selector */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900">2. Voice-Over Audio &amp; Scripts</span>
                  <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 gap-1" role="tablist">
                    {[
                      { id: 'single' as const, label: 'One Full Audio', icon: FileAudio },
                      { id: 'bulk' as const, label: 'Bulk Per-Slide Files', icon: FolderOpen },
                      { id: 'record' as const, label: 'Record Per Slide', icon: Mic },
                    ].map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={audioMode === id}
                        onClick={() => {
                          stopRecordingStream();
                          setAudioMode(id);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                          audioMode === id ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Mode A: Single Full Audio */}
                {audioMode === 'single' && (
                  <div className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-xs text-slate-700 font-semibold">
                        Upload one full recording (<code className="font-mono">.m4a .mp3 .wav .aac .ogg</code>)
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Sync automatically with Gemini AI transcript or adjust on the waveform using Tap-to-Sync (Space).
                      </p>
                      {rawLoudness && (
                        <div className="pt-1 text-[11px] text-emerald-800 font-medium tabular-nums">
                          {audioFileName} · <strong>{fmtTime(rawDurationSec)}</strong> · Avg {rawLoudness.meanDb} dB · Peak {rawLoudness.maxDb} dB · {rawSilences.length} pauses
                          {rawLoudness.meanDb < -25 && (
                            <span className="block text-amber-700">Quiet mic detected — Studio Voice Enhancer will lift it cleanly!</span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {rawSamples && (
                        <ConfirmActionButton
                          label="Clear"
                          confirmLabel="Remove?"
                          onConfirm={() => {
                            setRawSamples(null);
                            setAudioFileName('');
                            setRawLoudness(null);
                            setRawDurationSec(0);
                            setRawSilences([]);
                            setCuts([]);
                          }}
                        />
                      )}
                      <button
                        type="button"
                        disabled={loadingAudio}
                        onClick={() => audioInputRef.current?.click()}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-emerald-700 px-4 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                      >
                        {loadingAudio ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                        <span>{rawSamples ? `Replace (${fmtTime(rawDurationSec)})` : 'Choose Full Audio'}</span>
                      </button>
                    </div>
                    <input
                      ref={audioInputRef}
                      type="file"
                      accept="audio/*,.m4a,.mp3,.wav,.aac,.ogg,.webm"
                      onChange={(e) => {
                        void handleSingleAudioUpload(e.target.files?.[0] ?? null);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </div>
                )}

                {/* Mode B: Bulk Per-Slide Audio Upload */}
                {audioMode === 'bulk' && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold text-slate-800">
                          Upload multiple clips (<code className="font-mono">1.m4a, 2.m4a</code> or keyword names)
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Auto-pairs by slide number → title keywords → natural order. Swap, replace, or clear anytime.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {matchedPerSlideCount > 0 && (
                          <ConfirmActionButton
                            label="Clear All"
                            confirmLabel="Clear?"
                            onConfirm={() => {
                              setSlideClips({});
                              setUnmatchedClips([]);
                            }}
                          />
                        )}
                        <button
                          type="button"
                          disabled={loadingBulkAudio || slides.length === 0}
                          onClick={() => bulkAudioInputRef.current?.click()}
                          className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                        >
                          {loadingBulkAudio ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderOpen className="h-4 w-4" />}
                          <span>{matchedPerSlideCount > 0 ? 'Add / Re-match' : 'Select Bulk Files'}</span>
                        </button>
                      </div>
                      <input
                        ref={bulkAudioInputRef}
                        type="file"
                        multiple
                        accept="audio/*,.m4a,.mp3,.wav,.aac,.ogg,.webm"
                        onChange={(e) => {
                          void handleBulkAudioUpload(e.target.files);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </div>

                    {slides.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
                          <span>Slide ↔ Audio Pairing ({matchedPerSlideCount}/{slides.length} matched)</span>
                          <span className="text-slate-500">Missing slides hold silently for {silentHoldSec}s</span>
                        </div>
                        <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                          {slides.map((s, idx) => {
                            const clip = slideClips[s.id];
                            return (
                              <div
                                key={s.id}
                                className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                                  clip ? 'border-emerald-200 bg-white' : 'border-dashed border-amber-300 bg-amber-50/50'
                                }`}
                              >
                                <img src={s.previewUrl} alt="" className="h-8 w-14 shrink-0 rounded border border-slate-200 object-cover" />
                                <div className="min-w-0 flex-1">
                                  <div className="font-semibold text-slate-900 truncate">
                                    {idx + 1}. {s.title}
                                  </div>
                                  {clip ? (
                                    <div className="flex items-center gap-1.5 text-[10px] text-emerald-700 font-mono truncate">
                                      <span className="truncate">{clip.name}</span>
                                      <span>· {fmtTime(clip.durationSec)}</span>
                                      <span className="rounded bg-emerald-100 px-1 font-sans uppercase font-bold">
                                        {clip.matchReason}
                                      </span>
                                    </div>
                                  ) : (
                                    <div className="text-[10px] text-amber-800 font-medium">
                                      No audio attached (silent {silentHoldSec}s hold)
                                    </div>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {clip && (
                                    <button
                                      type="button"
                                      title="Play clip preview"
                                      onClick={() => togglePlayClipPreview(clip)}
                                      className="rounded border border-slate-200 bg-white p-1 hover:bg-slate-100"
                                    >
                                      {playingClipId === clip.id ? <Pause className="h-3 w-3 text-indigo-600" /> : <Play className="h-3 w-3 text-slate-700" />}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    title="Swap with previous slide"
                                    disabled={idx === 0}
                                    onClick={() => swapSlideClips(idx, idx - 1)}
                                    className="rounded border border-slate-200 bg-white p-1 hover:bg-slate-100 disabled:opacity-30"
                                  >
                                    <ArrowUp className="h-3 w-3 text-slate-600" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Swap with next slide"
                                    disabled={idx === slides.length - 1}
                                    onClick={() => swapSlideClips(idx, idx + 1)}
                                    className="rounded border border-slate-200 bg-white p-1 hover:bg-slate-100 disabled:opacity-30"
                                  >
                                    <ArrowDown className="h-3 w-3 text-slate-600" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Upload/replace audio for this slide"
                                    onClick={() => {
                                      replaceTargetSlideIdRef.current = s.id;
                                      singleSlotInputRef.current?.click();
                                    }}
                                    className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                                  >
                                    {clip ? 'Replace' : 'Add'}
                                  </button>
                                  {clip && (
                                    <button
                                      type="button"
                                      title="Remove audio"
                                      onClick={() => setSlideClips((prev) => ({ ...prev, [s.id]: undefined }))}
                                      className="rounded border border-slate-200 bg-white p-1 hover:bg-rose-50"
                                    >
                                      <Trash2 className="h-3 w-3 text-rose-600" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {unmatchedClips.length > 0 && (
                          <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900 space-y-1">
                            <div className="font-bold">Extra unmatched audio files ({unmatchedClips.length}):</div>
                            <div className="flex flex-wrap gap-1.5">
                              {unmatchedClips.map((c) => (
                                <button
                                  key={c.id}
                                  type="button"
                                  onClick={() => assignUnmatchedClipToFirstEmpty(c)}
                                  className="rounded border border-amber-300 bg-white px-2 py-0.5 font-mono text-[10px] hover:bg-amber-100"
                                >
                                  + {c.name} ({fmtTime(c.durationSec)})
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Mode C: Live Mic Recorder + Teleprompter + Live Pen/Laser Drawing + Optional Webcam PiP */}
                {audioMode === 'record' && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                    {slides.length === 0 ? (
                      <p className="text-xs text-slate-600">
                        Upload your PDF, PPTX, images, or click <strong>+ Blank Slide</strong> above first, then record &amp; annotate live!
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                        {/* Left: Slide with live interactive Pen/Highlighter/Laser canvas */}
                        <div className="lg:col-span-7 space-y-2">
                          {recSlide && (
                            <SlideAnnotationCanvas
                              previewUrl={recSlide.previewUrl}
                              strokes={slideAnnotations[recSlide.id] ?? []}
                              getCurrentTimeSec={() => recElapsedRef.current}
                              onChangeStrokes={(next) =>
                                setSlideAnnotations((prev) => ({ ...prev, [recSlide.id]: next }))
                              }
                              webcamStream={webcamStream}
                              compactToolbar
                              overlayBadge={
                                <>
                                  <div className="absolute top-2 left-2 rounded-md bg-slate-900/80 px-2 py-0.5 text-[11px] font-bold text-white tabular-nums pointer-events-none">
                                    Slide {recSlideIdx + 1} / {slides.length}
                                  </div>
                                  {isRecording && (
                                    <div className="absolute top-2 right-2 inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-0.5 text-[11px] font-bold text-white animate-pulse pointer-events-none">
                                      <span className="h-2 w-2 rounded-full bg-white" />
                                      REC {fmtTime(recElapsedSec)}
                                    </div>
                                  )}
                                </>
                              }
                            />
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={recSlideIdx === 0 || isRecording}
                                onClick={() => setRecSlideIdx((i) => Math.max(0, i - 1))}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                              >
                                <ChevronLeft className="h-3.5 w-3.5" /> Prev
                              </button>
                              <span className="text-xs font-semibold text-slate-600 tabular-nums px-1">
                                {matchedPerSlideCount}/{slides.length} recorded
                              </span>
                              <button
                                type="button"
                                disabled={recSlideIdx >= slides.length - 1 || isRecording}
                                onClick={() => setRecSlideIdx((i) => Math.min(slides.length - 1, i + 1))}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                              >
                                Next <ChevronRight className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void toggleWebcamPiP()}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                                  webcamEnabled
                                    ? 'border-indigo-400 bg-indigo-50 text-indigo-800'
                                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                {webcamEnabled ? <CameraOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
                                <span>{webcamEnabled ? 'Hide Cam' : 'Cam PiP'}</span>
                              </button>
                              {!isRecording ? (
                                <button
                                  type="button"
                                  onClick={() => void startRecordingSlide()}
                                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-red-600 px-3.5 text-xs font-bold text-white hover:bg-red-700"
                                >
                                  <Mic className="h-3.5 w-3.5" />
                                  <span>{recSlideClip ? 'Re-record' : 'Record'}</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={stopRecordingSlide}
                                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-bold text-white hover:bg-slate-800"
                                >
                                  <Square className="h-3.5 w-3.5 fill-current" />
                                  <span>Stop ({fmtTime(recElapsedSec)})</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {recSlideClip && !isRecording && (
                            <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs">
                              <button
                                type="button"
                                onClick={() => togglePlayClipPreview(recSlideClip)}
                                className="inline-flex items-center gap-1.5 font-semibold text-emerald-900"
                              >
                                {playingClipId === recSlideClip.id ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                                <span>Preview Recording ({fmtTime(recSlideClip.durationSec)})</span>
                              </button>
                              <ConfirmActionButton
                                label="Delete Take"
                                confirmLabel="Delete?"
                                onConfirm={() =>
                                  recSlide && setSlideClips((prev) => ({ ...prev, [recSlide.id]: undefined }))
                                }
                              />
                            </div>
                          )}
                        </div>

                        {/* Right: Editable Teleprompter Script + Bulk Script Importer */}
                        <div className="lg:col-span-5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-xs font-bold text-slate-800">
                              Slide {recSlideIdx + 1} Teleprompter Script
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                title="Smaller font"
                                onClick={() => setScriptFontSize((f) => Math.max(11, f - 2))}
                                className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-bold"
                              >
                                A-
                              </button>
                              <button
                                type="button"
                                title="Larger font"
                                onClick={() => setScriptFontSize((f) => Math.min(22, f + 2))}
                                className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-bold"
                              >
                                A+
                              </button>
                              <button
                                type="button"
                                onClick={() => setBulkScriptModalOpen((v) => !v)}
                                className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
                              >
                                <FileText className="h-3 w-3" />
                                <span>Bulk Script</span>
                              </button>
                              {recScript && (
                                <ConfirmActionButton
                                  label="Clear"
                                  confirmLabel="Clear?"
                                  onConfirm={() =>
                                    recSlide && setSlideScripts((prev) => ({ ...prev, [recSlide.id]: '' }))
                                  }
                                />
                              )}
                            </div>
                          </div>

                          {bulkScriptModalOpen && (
                            <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-2.5 space-y-2 text-[11px]">
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-indigo-950">Import Bulk Script (.txt / .md / .csv / .json)</span>
                                <button
                                  type="button"
                                  onClick={() => bulkScriptInputRef.current?.click()}
                                  className="rounded border border-indigo-300 bg-white px-2 py-0.5 font-semibold text-indigo-700"
                                >
                                  Choose File
                                </button>
                              </div>
                              <p className="text-indigo-900/80">
                                Separate slides with <code className="font-mono">=== Slide 1 ===</code>, <code className="font-mono">---</code>, CSV, or JSON array.
                              </p>
                              <textarea
                                rows={4}
                                value={bulkScriptDraft}
                                onChange={(e) => setBulkScriptDraft(e.target.value)}
                                placeholder={'=== Slide 1 ===\nWelcome to class...\n\n=== Slide 2 ===\nNext, look at...'}
                                className="w-full rounded border border-indigo-200 bg-white p-2 font-mono text-[11px]"
                              />
                              <div className="flex justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setBulkScriptModalOpen(false)}
                                  className="rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => applyBulkScriptText(bulkScriptDraft)}
                                  className="rounded bg-indigo-600 px-2.5 py-1 text-[10px] font-semibold text-white"
                                >
                                  Split &amp; Assign to Slides
                                </button>
                              </div>
                            </div>
                          )}

                          <textarea
                            rows={8}
                            value={recScript}
                            onChange={(e) =>
                              recSlide && setSlideScripts((prev) => ({ ...prev, [recSlide.id]: e.target.value }))
                            }
                            placeholder="Write or paste what you'll speak for this slide (auto-loads PPTX speaker notes and powers offline captions!)."
                            style={{ fontSize: `${scriptFontSize}px` }}
                            className="w-full rounded-xl border border-slate-300 bg-white p-3 leading-relaxed text-slate-900 focus:border-indigo-500 focus:outline-none"
                          />
                          <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                            <span>Est. read time: ~{estimateScriptReadSeconds(recScript)}s @ 140 WPM</span>
                            <span>Tip: Draw marks while recording!</span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="sync-deck-name" className="block text-xs font-semibold text-slate-700 mb-1">
                    Project Name (MP4 &amp; YouTube Title)
                  </label>
                  <input
                    id="sync-deck-name"
                    type="text"
                    value={deckName}
                    onChange={(e) => setDeckName(e.target.value)}
                    placeholder="e.g., UGC NET June 2027 – The Mission Begins"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="sync-aspect" className="block text-xs font-semibold text-slate-700 mb-1">
                    Output Aspect Ratio
                  </label>
                  <select
                    id="sync-aspect"
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="16:9">16:9 Landscape (1920×1080 YouTube)</option>
                    <option value="9:16">9:16 Vertical (1080×1920 Shorts/Reels)</option>
                    <option value="1:1">1:1 Square (1080×1080)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: Studio Voice Enhancer (Noise Suppression + Dereverb + Mastering) & Sync */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-indigo-950">
                    <Volume2 className="h-4 w-4 text-indigo-600" />
                    <span>Studio Voice Enhancer &amp; AI Noise Suppression (100% Local)</span>
                  </div>
                  <ConfirmActionButton
                    label="Reset Audio Settings"
                    confirmLabel="Reset?"
                    icon="reset"
                    onConfirm={() => {
                      setEnhancePreset('studio-auto');
                      setEnhanceStrengthPct(85);
                      setRemoveDeadAir(false);
                      setTrimHeadTail(true);
                      setInterSlideGapSec(0.5);
                    }}
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <label className="space-y-1">
                    <span className="font-semibold text-indigo-950">Enhancement Mode</span>
                    <select
                      value={enhancePreset}
                      onChange={(e) => setEnhancePreset(e.target.value as AudioEnhancementPreset)}
                      className="w-full rounded-lg border border-indigo-300 bg-white px-3 py-2 font-medium text-slate-900"
                    >
                      <option value="studio-auto">Studio Auto — Adaptive Wiener Denoise + Dereverb + -15.5 dBFS</option>
                      <option value="deep-clean">Deep Clean — Heavy Fan / Traffic / Room Echo Suppression</option>
                      <option value="light-warm">Light Warm — Subtle Polish &amp; Broadcast Mastering</option>
                      <option value="off">Off — Keep Raw Original Audio</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between font-semibold text-indigo-950">
                      <span>Noise Suppression Strength (Wet / Dry)</span>
                      <span className="font-mono">{enhanceStrengthPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={enhanceStrengthPct}
                      disabled={enhancePreset === 'off'}
                      onChange={(e) => setEnhanceStrengthPct(Number(e.target.value))}
                      className="w-full accent-indigo-600 mt-1.5"
                    />
                  </label>
                </div>
                <p className="text-[11px] text-indigo-900/80">
                  Removes stationary fan/AC/hiss noise, tames hollow room echo tails, applies 80 Hz rumble cut, vocal clarity EQ, leveling compressor &amp; true-peak limiter with <strong>zero pitch distortion</strong>.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {audioMode === 'single' ? (
                  <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={removeDeadAir}
                      onChange={(e) => handleToggleDeadAir(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-indigo-600"
                    />
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                        <Scissors className="h-4 w-4 text-rose-600" />
                        <span>Trim Long Dead-Air Pauses (≥ 1.25s)</span>
                      </div>
                      <p className="text-xs text-slate-600">
                        Found {cuts.filter((c) => c.kind === 'dead-air').length} long pauses. Tightens cleanly down to 0.7s breath.
                      </p>
                    </div>
                  </label>
                ) : (
                  <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={trimHeadTail}
                      onChange={(e) => setTrimHeadTail(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-indigo-600"
                    />
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                        <Scissors className="h-4 w-4 text-rose-600" />
                        <span>Auto-Trim Start/End Silence on Each Clip</span>
                      </div>
                      <p className="text-xs text-slate-600">
                        Removes click/dead-air silence around every per-slide recording (keeps 80ms smooth fade).
                      </p>
                    </div>
                  </label>
                )}

                {audioMode !== 'single' && (
                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs">
                    <label className="space-y-1">
                      <div className="flex justify-between font-semibold text-slate-700">
                        <span>Slide Gap</span>
                        <span className="font-mono">{interSlideGapSec.toFixed(1)}s</span>
                      </div>
                      <input type="range" min={0} max={1.5} step={0.1} value={interSlideGapSec} onChange={(e) => setInterSlideGapSec(Number(e.target.value))} className="w-full accent-indigo-600" />
                    </label>
                    <label className="space-y-1">
                      <div className="flex justify-between font-semibold text-slate-700">
                        <span>Silent Hold</span>
                        <span className="font-mono">{silentHoldSec}s</span>
                      </div>
                      <input type="range" min={2} max={12} step={1} value={silentHoldSec} onChange={(e) => setSilentHoldSec(Number(e.target.value))} className="w-full accent-indigo-600" />
                    </label>
                  </div>
                )}
              </div>

              {/* Optional Gemini AI */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useAiTranscript}
                      onChange={(e) => setUseAiTranscript(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-indigo-600"
                    />
                    <div>
                      <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                        <Sparkles className="h-4 w-4 text-indigo-600" />
                        <span>
                          {audioMode === 'single'
                            ? 'AI Audio-to-Slide Alignment + Auto Captions + Retake Finder'
                            : 'Optional: Transcribe Stitched Audio for Auto Captions'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">
                        {audioMode === 'single'
                          ? `Matches Slides 1–${slides.length} sequentially, snaps cuts to pauses, flags retakes & creates real captions.`
                          : 'Manual teleprompter scripts already generate offline captions automatically.'}
                      </p>
                    </div>
                  </label>
                  {geminiApiKey.trim() && (
                    <ConfirmActionButton label="Clear Key" confirmLabel="Clear?" onConfirm={() => handleApiKeyChange('')} />
                  )}
                </div>
                {useAiTranscript && (
                  <input
                    type="password"
                    value={geminiApiKey}
                    onChange={(e) => handleApiKeyChange(e.target.value)}
                    placeholder="Paste optional Gemini API key (stored locally in browser only)"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                )}
              </div>

              {audioMode === 'single' && cuts.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
                      Optional Cuts ({activeCuts.length} selected · -{totalTrimmedSec.toFixed(1)}s)
                    </h3>
                    <ConfirmActionButton
                      label="Clear All Cuts"
                      confirmLabel="Uncheck?"
                      icon="reset"
                      onConfirm={() => {
                        setRemoveDeadAir(false);
                        setCuts((prev) => prev.map((c) => ({ ...c, enabled: false })));
                      }}
                    />
                  </div>
                  <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                    {cuts.map((cut) => (
                      <label
                        key={cut.id}
                        className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs cursor-pointer ${
                          cut.enabled ? 'border-rose-300 bg-rose-50/70 text-rose-950' : 'border-slate-200 bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={cut.enabled}
                            onChange={(e) =>
                              setCuts((prev) =>
                                prev.map((c) => (c.id === cut.id ? { ...c, enabled: e.target.checked } : c)),
                              )
                            }
                            className="h-3.5 w-3.5 accent-rose-600"
                          />
                          <span className="font-mono text-[11px] shrink-0">
                            {fmtTime(cut.startSec)}–{fmtTime(cut.endSec)}
                          </span>
                          <span className="truncate">{cut.reason}</span>
                        </div>
                        <span className="shrink-0 uppercase text-[10px] font-bold opacity-75">{cut.kind}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-3 pt-1">
                {audioMode === 'single' ? (
                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => void handleRunSingleAutoSync(useAiTranscript && Boolean(geminiApiKey.trim()))}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-indigo-600 px-5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {isAnalyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    <span>
                      {useAiTranscript && geminiApiKey.trim()
                        ? 'Enhance, Run AI Sync & Review'
                        : 'Enhance, Build Draft & Review'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isAnalyzing || matchedPerSlideCount === 0}
                    onClick={() => void handleBuildPerSlideTimeline()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-indigo-600 px-5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {isAnalyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <AudioWaveform className="h-4 w-4" />}
                    <span>Enhance &amp; Stitch {matchedPerSlideCount}/{slides.length} Clips</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* STEP 3: Waveform, Animated Pen Annotations, Enhancement Report & Notes PDF */}
          {step === 3 && (
            <div className="space-y-4">
              <audio
                ref={audioElRef}
                src={editedAudioUrl ?? undefined}
                onTimeUpdate={(e) => setPlayheadSec((e.target as HTMLAudioElement).currentTime)}
                onEnded={() => setIsPlaying(false)}
                className="hidden"
              />

              {enhanceReport && enhanceReport.presetApplied !== 'off' && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-900 tabular-nums">
                  <span>
                    <strong>Voice Enhanced ({enhanceReport.presetApplied}):</strong> Noise floor{' '}
                    <strong>-{enhanceReport.noiseReductionDb.toFixed(1)} dB</strong> · Loudness{' '}
                    {enhanceReport.meanBeforeDb} dB → <strong>{enhanceReport.meanAfterDb} dB</strong> (Peak{' '}
                    {enhanceReport.maxAfterDb} dB)
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <div className="lg:col-span-6 space-y-2">
                  {previewSlide && (
                    <SlideAnnotationCanvas
                      previewUrl={previewSlide.previewUrl}
                      strokes={slideAnnotations[previewSlide.id] ?? []}
                      getCurrentTimeSec={() => Math.max(0, playheadSec - previewSlideStart)}
                      playTimeSec={isPlaying ? Math.max(0, playheadSec - previewSlideStart) : null}
                      onChangeStrokes={(next) =>
                        setSlideAnnotations((prev) => ({ ...prev, [previewSlide.id]: next }))
                      }
                      overlayBadge={
                        <div className="absolute top-2 left-2 rounded-md bg-slate-900/80 px-2 py-0.5 text-[11px] font-bold text-white tabular-nums pointer-events-none">
                          Slide {previewSlideIdx + 1} / {slides.length}
                        </div>
                      }
                      captionText={captionsEnabled && activeCaptionText ? activeCaptionText : undefined}
                    />
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={togglePlayPause}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      <span>{isPlaying ? 'Pause' : 'Play'}</span>
                    </button>
                    <select
                      value={playbackRate}
                      onChange={(e) => setPlaybackRate(Number(e.target.value))}
                      aria-label="Playback speed"
                      className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold"
                    >
                      <option value={1}>1.0×</option>
                      <option value={1.25}>1.25×</option>
                      <option value={1.5}>1.5×</option>
                      <option value={2}>2.0×</option>
                    </select>
                    <button
                      type="button"
                      disabled={markers.length <= 1}
                      onClick={handleMarkNextSlide}
                      className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Mark Slide {Math.min(slides.length, tapNextIdx + 1)} (Space)</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
                    <label className="inline-flex items-center gap-1.5 font-semibold">
                      <span>Transition:</span>
                      <select
                        value={transitionType}
                        onChange={(e) => setTransitionType(e.target.value as TransitionType)}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="crossfade">Crossfade</option>
                        <option value="slide">Slide</option>
                        <option value="fade-black">Fade Black</option>
                        <option value="none">Instant Cut</option>
                      </select>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                      <input
                        type="checkbox"
                        checked={captionsEnabled}
                        disabled={editedSegments.length === 0}
                        onChange={(e) => setCaptionsEnabled(e.target.checked)}
                        className="accent-indigo-600"
                      />
                      <Subtitles className="h-3.5 w-3.5 text-indigo-600" />
                      <span>{editedSegments.length > 0 ? 'Captions ON' : 'No Captions'}</span>
                    </label>
                  </div>
                </div>

                <div className="lg:col-span-6 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span className="font-bold text-slate-900">
                      Slide Timings ({markers.length} · {fmtTime(editedDurationSec)})
                    </span>
                    <div className="flex items-center gap-1.5">
                      {autoMarkersBackup.length > 0 && (
                        <ConfirmActionButton
                          label="Reset Markers"
                          confirmLabel="Reset?"
                          icon="reset"
                          onConfirm={() => setMarkers(autoMarkersBackup)}
                        />
                      )}
                      <button
                        type="button"
                        disabled={exportingPdf}
                        onClick={() => void handleExportAnnotatedPdf()}
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                      >
                        {exportingPdf ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileDown className="h-3 w-3" />}
                        <span>Notes PDF</span>
                      </button>
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                    {slides.map((s, idx) => {
                      const m = markers[idx];
                      const startSec = idx === 0 ? 0 : m?.startSec ?? 0;
                      const endSec = idx < slides.length - 1 ? markers[idx + 1]?.startSec ?? editedDurationSec : editedDurationSec;
                      const isSelected = idx === selectedSlideIdx;
                      const markCount = slideAnnotations[s.id]?.length ?? 0;
                      return (
                        <div
                          key={s.id}
                          onClick={() => setSelectedSlideIdx(idx)}
                          className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs cursor-pointer transition ${
                            isSelected ? 'border-indigo-500 bg-indigo-50/70' : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <img src={s.previewUrl} alt="" className="h-8 w-14 shrink-0 rounded border border-slate-200 object-cover" />
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-slate-900 truncate">
                              {idx + 1}. {s.title}
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-mono tabular-nums">
                              <span>
                                {fmtTime(startSec)}→{fmtTime(endSec)}
                              </span>
                              <span className={`rounded px-1 font-sans font-bold uppercase ${m?.confidence === 'manual' ? 'bg-emerald-100 text-emerald-800' : 'bg-indigo-100 text-indigo-800'}`}>
                                {m?.confidence ?? 'auto'}
                              </span>
                              {markCount > 0 && (
                                <span className="rounded bg-amber-100 px-1 font-sans font-bold text-amber-800">
                                  {markCount} mark{markCount > 1 ? 's' : ''}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              title="Play 2s snippet"
                              onClick={() => previewAtTime(startSec, 2.2)}
                              className="rounded border border-slate-200 bg-white p-1 hover:bg-slate-100"
                            >
                              <Play className="h-3 w-3 text-slate-700" />
                            </button>
                            {idx > 0 && (
                              <>
                                <button type="button" onClick={() => nudgeMarker(idx, -0.2)} className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px] hover:bg-slate-100">-0.2</button>
                                <button type="button" onClick={() => nudgeMarker(idx, 0.2)} className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px] hover:bg-slate-100">+0.2</button>
                                <button type="button" title="Snap to silence" onClick={() => snapMarkerToSilence(idx)} className="rounded border border-slate-200 bg-white p-1 hover:bg-slate-100">
                                  <Magnet className="h-3 w-3 text-indigo-600" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-[11px] text-slate-500">
                  Click waveform to seek · Drag numbered pins to adjust exact slide transitions · Playhead: <span className="font-mono">{fmtTime(playheadSec)}</span>
                </p>
                <canvas
                  ref={waveformCanvasRef}
                  width={960}
                  height={92}
                  onPointerDown={handleWaveformPointerDown}
                  onPointerMove={handleWaveformPointerMove}
                  onPointerUp={handleWaveformPointerUp}
                  className="w-full h-24 rounded-xl border border-slate-300 cursor-crosshair select-none touch-none"
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200 px-6 py-3.5">
          <button
            type="button"
            onClick={() => {
              stopRecordingStream();
              if (step === 1) onClose();
              else setStep((s) => (s === 3 ? 2 : 1));
            }}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ChevronLeft className="h-4 w-4" />
            <span>{step === 1 ? 'Cancel' : 'Back'}</span>
          </button>

          <div className="flex items-center gap-2">
            {step === 1 && (
              <button
                type="button"
                disabled={!canGoStep2 || isRecording}
                onClick={() => setStep(2)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-indigo-600 px-5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                <span>Next: Enhance &amp; Sync</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
            {step === 3 && (
              <button
                type="button"
                disabled={isBuilding || !editedWavBlob}
                onClick={() => void handleBuildProject()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {isBuilding ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                <span>Build Synced Project &amp; Open Editor</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
