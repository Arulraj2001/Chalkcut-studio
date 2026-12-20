import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  Mic,
  NotebookPen,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { Thumbnail } from '@remotion/player';
import {
  ASPECT_RATIO_DIMENSIONS,
  type AspectRatio,
  type CaptionStyle,
  type PaperTheme,
  type Project,
  type SlideLayoutKind,
  type SubjectDomain,
  type TtsMetadata,
} from '../../types/project';
import { SUBJECT_PALETTES } from '../../engine/subjectClassifier';
import { extractTextFromDocumentFile } from '../../engine/pdfTextExtractor';
import { ConfirmActionButton } from '../../components/ConfirmActionButton';
import {
  generateDeckPlan,
  type ContentLanguage,
  type GeneratedDeckPlan,
  type NarrationStyle,
} from '../../engine/textToSlidesEngine';
import { buildProjectFromDeckPlan } from '../../engine/notebookLayoutBuilder';
import {
  checkProjectSlideQuality,
  type SlideQualityIssue,
} from '../../engine/slideQualityChecker';
import { EducationalVideoComposition } from '../../remotion/EducationalVideoComposition';
import {
  CURATED_VOICE_MODELS,
  generatePiperNarration,
  getVoicesForLanguage,
  previewVoiceSample,
  resolveVoiceModel,
  stopBrowserSpeech,
} from '../../engine/piperTtsEngine';
import {
  KOKORO_VOICES,
  previewKokoroVoice,
  resolveKokoroVoice,
  stopKokoroPreviewAudio,
  synthesizeWithKokoro,
} from '../../engine/kokoroTtsEngine';
import { useEditorStore } from '../../store/useEditorStore';

interface CreateFromTextModalProps {
  open: boolean;
  onClose: () => void;
}

const GEMINI_KEY_STORAGE = 'chalkcut_optional_gemini_key';

const SAMPLE_LESSON_NOTES = `# Emergency Drought Tactics: Cultural Practices
Dry spells reduce soil moisture and weaken crop yield. Farmers can apply targeted cultural practices to protect standing crops.

## Core Field Interventions
- Spraying: Spray 2% Potassium Nitrate (anti-transpirant) to stop plants from sweating out water.
- Topping / Nipping: Remove top (apical dominance) to save energy for yield (Cotton at 90 Days, Pigeon Pea at 55/75 Days).
- Thinning: Remove every 3rd row to reduce competition for water.
- Shallow Weeding: Kill weeds (they steal water) using shallow inter-cultivation to prevent soil cracking.
- Warning: Do NOT over-apply chemical fertilizer in a dry spell—it burns the roots!

## Quick Revision Comparison
Practice | Purpose | Timing
Spraying 2% KNO3 | Reduce transpiration loss | During dry spell
Topping / Nipping | Redirect energy to pods | 55-90 Days
Shallow Weeding | Stop weed water theft | Early dry stage

## Quick Knowledge Check
Which practice prevents excess leaf water loss during a dry spell?
A. Spraying 2% Potassium Nitrate
B. Heavy chemical fertilizer
C. Deep soil ploughing
D. Flooding without drainage`;

const LAYOUT_LABELS: Record<SlideLayoutKind, string> = {
  title: 'Title Cover',
  definition: 'Definition Card',
  explanation: 'Illustrated Study',
  'two-column-sketch': '2-Column Sketch',
  'mind-map': 'Mind-Map Flow',
  'steps-flow': 'Steps Flow',
  steps: 'Step-by-Step',
  'formula-board': 'Formula Board',
  'chart-insight': 'Chart & Insight',
  'diagram-focal': 'Diagram Focal',
  'timeline-track': 'Timeline Track',
  'sentence-breakdown': 'Grammar Sentence',
  'before-after': 'Before / After',
  comparison: 'Comparison',
  'grid-puzzle': 'Grid & Puzzle',
  'worked-example': 'Worked Example',
  'qa-card': 'Q&A Flashcard',
  'sketch-table': 'Sketchy Table',
  'quiz-circle': 'MCQ Circle',
  quiz: 'Quiz Slide',
  summary: 'Multi-Card Recap',
  'sticky-recap': 'Sticky Recap',
  'outro-cta': 'Outro CTA (Like · Sub)',
  'mcq-stage': 'MCQ Quiz Slide',
  'mcq-score-summary': 'MCQ Score Summary',
};

export const CreateFromTextModal: React.FC<CreateFromTextModalProps> = ({ open, onClose }) => {
  const createProjectFromTextDeck = useEditorStore((s) => s.createProjectFromTextDeck);
  const pushToast = useEditorStore((s) => s.pushToast);

  const [step, setStep] = useState<'input' | 'review'>('input');
  const [deckTitle, setDeckTitle] = useState('');
  const [rawText, setRawText] = useState('');
  const [paperTheme, setPaperTheme] = useState<PaperTheme>('spiral-dotgrid');
  const [subjectOverride, setSubjectOverride] = useState<SubjectDomain | 'auto'>('auto');
  const [channelName, setChannelName] = useState('');
  const [welcomeGreeting, setWelcomeGreeting] = useState('');
  const [includeOutroCta, setIncludeOutroCta] = useState(true);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [fps, setFps] = useState<number>(30);

  const [language, setLanguage] = useState<ContentLanguage>('en');
  const [voiceId, setVoiceId] = useState<string>(CURATED_VOICE_MODELS[0].id);
  const [speakingSpeed, setSpeakingSpeed] = useState<number>(1.0);
  const [narrationStyle, setNarrationStyle] = useState<NarrationStyle>('teacher');
  const [interSlidePause, setInterSlidePause] = useState<number>(0.6);
  const [autoPreviewVoice, setAutoPreviewVoice] = useState<boolean>(true);
  const [previewingVoice, setPreviewingVoice] = useState<boolean>(false);
  const [downloadingNeuralPreview, setDownloadingNeuralPreview] = useState<boolean>(false);
  const [previewHint, setPreviewHint] = useState<string | null>(null);
  const [missingOsVoiceForPreview, setMissingOsVoiceForPreview] = useState<boolean>(false);
  const [includeCaptions, setIncludeCaptions] = useState<boolean>(true);
  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>('pill');

  const [aiMode, setAiMode] = useState<'offline' | 'gemini'>('offline');
  const [geminiApiKey, setGeminiApiKey] = useState<string>(() => {
    try {
      return localStorage.getItem(GEMINI_KEY_STORAGE) ?? '';
    } catch {
      return '';
    }
  });
  const [useCloudTts, setUseCloudTts] = useState(false);
  const [ttsProvider, setTtsProvider] = useState<'kokoro' | 'piper'>('kokoro');
  const [kokoroVoiceId, setKokoroVoiceId] = useState<string>(KOKORO_VOICES[0].id);
  const [generateDiagrams, setGenerateDiagrams] = useState(false);

  useEffect(() => {
    if (language !== 'en' && ttsProvider === 'kokoro') {
      setTtsProvider('piper');
    }
  }, [language, ttsProvider]);

  const [extractingFile, setExtractingFile] = useState(false);
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [generatingAudio, setGeneratingAudio] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [deckPlan, setDeckPlan] = useState<GeneratedDeckPlan | null>(null);
  const [showSlidePreviews, setShowSlidePreviews] = useState<boolean>(true);
  const cancelAudioRef = useRef(false);
  const docInputRef = useRef<HTMLInputElement>(null);

  const reviewDiagnostics = useMemo(() => {
    if (step !== 'review' || !deckPlan || deckPlan.slides.length === 0) {
      return null;
    }
    const basePreviewProject = buildProjectFromDeckPlan({
      plan: deckPlan,
      aspectRatio,
      fps,
      language,
      interSlidePauseSec: interSlidePause,
    });
    const previewProject: Project = {
      ...basePreviewProject,
      settings: {
        ...basePreviewProject.settings,
        captions: {
          enabled: includeCaptions,
          style: captionStyle,
          position: 'bottom',
          fontSize: 'md',
        },
      },
    };
    const report = checkProjectSlideQuality(previewProject);
    const issuesByIndex = new Map<number, SlideQualityIssue[]>();
    for (const issue of report.issues) {
      const list = issuesByIndex.get(issue.sceneIndex) ?? [];
      list.push(issue);
      issuesByIndex.set(issue.sceneIndex, list);
    }
    const dims = ASPECT_RATIO_DIMENSIONS[aspectRatio];
    const singleSceneProjects: Project[] = previewProject.scenes.map((scene) => {
      const sceneClips = previewProject.clips
        .filter((c) => c.sceneId === scene.id)
        .map((c) => ({
          ...c,
          startTime: Math.max(0, c.startTime - scene.startTime),
        }));
      return {
        ...previewProject,
        scenes: [
          {
            ...scene,
            order: 0,
            startTime: 0,
            transitionIn: { type: 'none', duration: 0 },
          },
        ],
        clips: sceneClips,
      };
    });
    return { report, issuesByIndex, singleSceneProjects, dims };
  }, [step, deckPlan, aspectRatio, fps, language, interSlidePause]);

  const handleAutoFixDeckIssues = () => {
    setDeckPlan((prev) => {
      if (!prev) return prev;
      const nextSlides: typeof prev.slides = [];
      for (let i = 0; i < prev.slides.length; i++) {
        const s = prev.slides[i];
        const cleanedBullets = s.bullets
          .map((b) => b.trim())
          .filter(Boolean);
        // Drop truly empty duplicate/blank slides when others exist
        if (!s.title.trim() && cleanedBullets.length === 0 && prev.slides.length > 1) {
          continue;
        }
        // Avoid repeating previous slide's exact bullet set
        const prevSlide = nextSlides[nextSlides.length - 1];
        if (
          prevSlide &&
          prevSlide.bullets.join('|').toLowerCase() === cleanedBullets.join('|').toLowerCase() &&
          prev.slides.length > 1
        ) {
          continue;
        }
        // Split overflowing slides cleanly into continuation slides instead of shrinking/truncating text
        const totalChars = cleanedBullets.join(' ').length;
        if (cleanedBullets.length > 4 || totalChars > 440) {
          const mid = Math.ceil(cleanedBullets.length / 2);
          const firstHalf = cleanedBullets.slice(0, Math.max(1, mid));
          const secondHalf = cleanedBullets.slice(Math.max(1, mid));
          nextSlides.push({
            ...s,
            title: secondHalf.length > 0 && !s.title.includes('(1/2)') ? `${s.title} (1/2)` : s.title,
            bullets: firstHalf,
          });
          if (secondHalf.length > 0) {
            nextSlides.push({
              ...s,
              id: `${s.id}_part2`,
              title: `${s.title.replace(/\s*\(1\/2\)$/, '')} (2/2)`,
              layoutKind: s.layoutKind === 'title' ? 'explanation' : s.layoutKind,
              bullets: secondHalf,
            });
          }
          continue;
        }
        // Upgrade overly sparse slides to richer illustrated explanation/concept card
        const fixedLayout =
          cleanedBullets.length === 0 && s.layoutKind !== 'title' && s.layoutKind !== 'outro-cta'
            ? 'explanation'
            : s.layoutKind;
        nextSlides.push({
          ...s,
          bullets: cleanedBullets,
          layoutKind: fixedLayout,
        });
      }
      return { ...prev, slides: nextSlides.length > 0 ? nextSlides : prev.slides };
    });
    pushToast('success', 'Applied safe layout & split fixes without removing educational points.');
  };

  useEffect(() => {
    if (!open) return;
    setError(null);
    setStatusMessage(null);
  }, [open]);

  if (!open) return null;

  const handleSaveApiKey = (val: string) => {
    setGeminiApiKey(val);
    try {
      if (val.trim()) {
        localStorage.setItem(GEMINI_KEY_STORAGE, val.trim());
      } else {
        localStorage.removeItem(GEMINI_KEY_STORAGE);
      }
    } catch {
      // Ignore storage failures
    }
  };

  const handleImportDocument = async (file: File) => {
    setExtractingFile(true);
    setError(null);
    setStatusMessage(`Reading "${file.name}" locally...`);
    try {
      const res = await extractTextFromDocumentFile(file, (page, total) => {
        setStatusMessage(`Extracting text locally from PDF page ${page} of ${total}...`);
      });
      setRawText(res.text);
      if (!deckTitle.trim()) {
        setDeckTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
      }
      pushToast('success', `Extracted ${res.text.split(/\s+/).length} words from "${res.fileName}".`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to extract text from document.';
      setError(msg);
    } finally {
      setExtractingFile(false);
      setStatusMessage(null);
    }
  };

  const handleGenerateSlides = async () => {
    if (!rawText.trim()) {
      setError('Paste your lesson notes, textbook chapter, or article first.');
      return;
    }
    setError(null);
    setGeneratingPlan(true);
    setProgressPct(15);
    setStatusMessage('Analyzing content and structuring slides...');

    try {
      const plan = await generateDeckPlan({
        rawText,
        deckTitle: deckTitle.trim() || undefined,
        paperTheme,
        subjectOverride,
        channelName: channelName.trim() || undefined,
        welcomeGreeting: welcomeGreeting.trim() || undefined,
        includeOutroCta,
        language,
        narrationStyle,
        speakingSpeed,
        aiMode,
        geminiApiKey: aiMode === 'gemini' ? geminiApiKey : undefined,
        generateDiagrams: aiMode === 'gemini' && generateDiagrams,
        onProgress: (msg, pct) => {
          setStatusMessage(msg);
          setProgressPct(pct);
        },
      });
      setDeckPlan(plan);
      setStep('review');
      if (plan.warnings.length > 0) {
        pushToast('info', plan.warnings[0]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Slide generation failed.';
      setError(msg);
    } finally {
      setGeneratingPlan(false);
      setStatusMessage(null);
      setProgressPct(0);
    }
  };

  const handleBuildWithVoiceover = async (skipTts = false) => {
    if (!deckPlan || deckPlan.slides.length === 0) return;
    setError(null);
    cancelAudioRef.current = false;

    const narrations: Array<{
      sceneIndex: number;
      blob: Blob;
      duration: number;
      engine: TtsMetadata['engine'];
      voiceId: string;
      speakingSpeed: number;
      text: string;
      segments?: TtsMetadata['segments'];
    }> = [];

    if (!skipTts) {
      setGeneratingAudio(true);
      try {
        let warnedOnce = false;
        for (let i = 0; i < deckPlan.slides.length; i++) {
          if (cancelAudioRef.current) {
            setGeneratingAudio(false);
            setStatusMessage(null);
            return;
          }
          const slide = deckPlan.slides[i];
          setProgressPct(Math.round(((i + 0.2) / deckPlan.slides.length) * 100));
          setStatusMessage(`Synthesizing voice-over for slide ${i + 1} of ${deckPlan.slides.length}: "${slide.title}"...`);

          const emotionHint = slide.layoutKind === 'outro-cta'
            ? 'outro'
            : slide.layoutKind === 'title'
              ? 'intro'
              : slide.layoutKind === 'formula-board' || slide.layoutKind === 'worked-example'
                ? 'formula'
                : slide.layoutKind === 'quiz-circle'
                  ? 'quiz'
                  : slide.layoutKind === 'summary'
                    ? 'summary'
                    : slide.warningNote
                      ? 'warning'
                      : 'concept';

          if (ttsProvider === 'kokoro' && language === 'en') {
            const kRes = await synthesizeWithKokoro(
              slide.narrationScript || slide.title,
              {
                voiceId: kokoroVoiceId,
                speed: speakingSpeed,
                onProgress: (ev) => {
                  if (!cancelAudioRef.current) {
                    setStatusMessage(`Slide ${i + 1}/${deckPlan.slides.length}: ${ev.message}`);
                  }
                },
              },
            );
            if (cancelAudioRef.current) return;
            narrations.push({
              sceneIndex: i,
              blob: kRes.blob,
              duration: kRes.duration,
              engine: 'kokoro-onnx',
              voiceId: kokoroVoiceId,
              speakingSpeed,
              text: slide.narrationScript || slide.title,
              segments: kRes.segments,
            });
            continue;
          }

          const res = await generatePiperNarration(
            slide.narrationScript || slide.title,
            voiceId,
            (ev) => {
              if (cancelAudioRef.current) return;
              setStatusMessage(
                `Slide ${i + 1}/${deckPlan.slides.length}: ${ev.message}`,
              );
            },
            {
              speakingSpeed,
              cloudApiKey: useCloudTts && geminiApiKey.trim() ? geminiApiKey.trim() : undefined,
              emotionHint,
            },
          );
          if (cancelAudioRef.current) {
            return;
          }
          if (res.warning && !warnedOnce) {
            warnedOnce = true;
            pushToast('info', res.warning);
          }
          narrations.push({
            sceneIndex: i,
            blob: res.blob,
            duration: res.duration,
            engine: res.engine,
            voiceId,
            speakingSpeed,
            text: slide.narrationScript || slide.title,
            segments: res.segments,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Voice-over generation failed.';
        setError(msg);
        setGeneratingAudio(false);
        setStatusMessage(null);
        return;
      }
    }

    setStatusMessage('Assembling slides, animations, and synchronized timeline...');
    setProgressPct(98);
    try {
      await createProjectFromTextDeck({
        plan: deckPlan,
        aspectRatio,
        fps,
        language,
        interSlidePauseSec: interSlidePause,
        captions: {
          enabled: includeCaptions,
          style: captionStyle,
          position: 'bottom',
          fontSize: 'md',
        },
        narrations,
      });
      setStep('input');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save generated project.');
    } finally {
      setGeneratingAudio(false);
      setStatusMessage(null);
      setProgressPct(0);
    }
  };

  const wordCount = rawText.trim() ? rawText.trim().split(/\s+/).length : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-from-text-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-5 overflow-y-auto"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl my-auto">
        {/* Modal Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <NotebookPen className="h-5 w-5" />
            </div>
            <div>
              <h2 id="create-from-text-title" className="text-base sm:text-lg font-bold text-slate-900">
                Create Video from Text
              </h2>
              <p className="text-xs text-slate-500">
                {step === 'input'
                  ? 'Paste notes, chapters, or PDFs → auto-structured notebook slides & teacher voice-over'
                  : `Review ${deckPlan?.slides.length ?? 0} generated slides & narration scripts before rendering audio`}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={generatingPlan || generatingAudio}
            onClick={onClose}
            aria-label="Close Create Video from Text dialog"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {error && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
              {error}
            </div>
          )}

          {(generatingPlan || generatingAudio || extractingFile) && statusMessage && (
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-blue-950">
                <span className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                  {statusMessage}
                </span>
                {progressPct > 0 && <span className="font-mono tabular-nums">{progressPct}%</span>}
              </div>
              {progressPct > 0 && (
                <div className="h-2 w-full overflow-hidden rounded-full bg-blue-200">
                  <div
                    className="h-full bg-blue-600 transition-all duration-200"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {step === 'input' ? (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Left: Content Editor */}
              <div className="space-y-3 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="text-to-video-title" className="text-xs font-bold text-slate-800">
                    Lesson Title (Optional)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRawText(SAMPLE_LESSON_NOTES);
                        if (!deckTitle.trim()) setDeckTitle('Emergency Drought Tactics');
                      }}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                      <span>Load Sample Notes</span>
                    </button>
                    <button
                      type="button"
                      disabled={extractingFile}
                      onClick={() => docInputRef.current?.click()}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Import .PDF / .MD / .TXT</span>
                    </button>
                    <input
                      ref={docInputRef}
                      type="file"
                      accept=".txt,.md,.pdf,application/pdf,text/plain,text/markdown"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleImportDocument(f);
                        e.target.value = '';
                      }}
                      className="hidden"
                      aria-label="Import PDF, Markdown, or text file"
                    />
                  </div>
                </div>

                <input
                  id="text-to-video-title"
                  type="text"
                  value={deckTitle}
                  onChange={(e) => setDeckTitle(e.target.value)}
                  placeholder="Auto-detected from your headings if left blank..."
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="text-to-video-content" className="text-xs font-bold text-slate-800">
                      Paste Lesson Notes, Textbook Chapters, Articles, or Lecture Notes
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {wordCount} words
                      </span>
                      {(rawText.trim() || deckTitle.trim()) && (
                        <ConfirmActionButton
                          label="Clear"
                          confirmLabel="Clear text?"
                          onConfirm={() => {
                            setRawText('');
                            setDeckTitle('');
                            setError(null);
                          }}
                        />
                      )}
                    </div>
                  </div>
                  <textarea
                    id="text-to-video-content"
                    rows={13}
                    value={rawText}
                    onChange={(e) => {
                      setRawText(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Paste study material, headings (# Topic), bullet points, tables (Col A | Col B), or MCQs here..."
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white p-3.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              {/* Right: Style, Voice & Engine Options */}
              <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 lg:col-span-5">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    1. Notebook Design & Format
                  </h3>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {(
                      [
                        ['spiral-dotgrid', 'Spiral Dot-Grid'],
                        ['spiral-lined', 'Spiral Lined'],
                        ['study-spread', 'Study Sketchbook'],
                        ['clean', 'Clean Modern'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setPaperTheme(id)}
                        className={`min-h-[38px] rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                          paperTheme === id
                            ? 'border-blue-600 bg-blue-50 text-blue-700'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="ttv-aspect" className="block text-[11px] font-medium text-slate-600">
                        Aspect Ratio
                      </label>
                      <select
                        id="ttv-aspect"
                        value={aspectRatio}
                        onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                        className="mt-1 w-full min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 text-xs"
                      >
                        <option value="16:9">16:9 YouTube</option>
                        <option value="9:16">9:16 Shorts</option>
                        <option value="1:1">1:1 Square</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="ttv-fps" className="block text-[11px] font-medium text-slate-600">
                        Frame Rate
                      </label>
                      <select
                        id="ttv-fps"
                        value={fps}
                        onChange={(e) => setFps(Number(e.target.value))}
                        className="mt-1 w-full min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 text-xs tabular-nums"
                      >
                        <option value={30}>30 FPS</option>
                        <option value={24}>24 FPS</option>
                      </select>
                    </div>
                  </div>

                  <div className="mt-2.5">
                    <label htmlFor="ttv-subject" className="block text-[11px] font-medium text-slate-600">
                      Subject Domain (Visuals & Diagrams)
                    </label>
                    <select
                      id="ttv-subject"
                      value={subjectOverride}
                      onChange={(e) => setSubjectOverride(e.target.value as SubjectDomain | 'auto')}
                      className="mt-1 w-full min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 text-xs"
                    >
                      <option value="auto">Auto-Detect Subject</option>
                      <option value="computer-science">Computer Science & IT</option>
                      <option value="mathematics">Mathematics</option>
                      <option value="science">Science (Physics, Chem, Bio)</option>
                      <option value="history">History & Heritage</option>
                      <option value="geography">Geography</option>
                      <option value="economics">Economics</option>
                      <option value="reasoning">Logical Reasoning & Puzzles</option>
                      <option value="english">English Language & Grammar</option>
                      <option value="data-interpretation">Data Analysis & Interpretation</option>
                      <option value="quantitative">Quantitative Aptitude & Maths</option>
                      <option value="general-awareness">General Awareness & Polity</option>
                    </select>
                  </div>

                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="ttv-channel" className="block text-[11px] font-medium text-slate-600">
                        Channel / Teacher (Optional)
                      </label>
                      <input
                        id="ttv-channel"
                        type="text"
                        value={channelName}
                        onChange={(e) => setChannelName(e.target.value)}
                        placeholder="e.g. StudyWithMe"
                        className="mt-1 w-full min-h-[34px] rounded-lg border border-slate-200 bg-white px-2 text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="ttv-welcome" className="block text-[11px] font-medium text-slate-600">
                        Welcome Line (Optional)
                      </label>
                      <input
                        id="ttv-welcome"
                        type="text"
                        value={welcomeGreeting}
                        onChange={(e) => setWelcomeGreeting(e.target.value)}
                        placeholder="e.g. Welcome back friends!"
                        className="mt-1 w-full min-h-[34px] rounded-lg border border-slate-200 bg-white px-2 text-xs"
                      />
                    </div>
                  </div>

                  <label className="mt-2.5 flex items-center gap-2 text-[11px] font-medium text-slate-700 cursor-pointer">
                    <input
                      id="ttv-outro-cta"
                      type="checkbox"
                      checked={includeOutroCta}
                      onChange={(e) => setIncludeOutroCta(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>Include closing Like, Comment &amp; Subscribe CTA slide</span>
                  </label>
                </div>

                <div className="border-t border-slate-200 pt-3 space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    2. Teacher Voice-Over (Piper TTS)
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="ttv-lang" className="block text-[11px] font-medium text-slate-600">
                        Language
                      </label>
                      <select
                        id="ttv-lang"
                        value={language}
                        onChange={(e) => {
                          const nextLang = e.target.value as ContentLanguage;
                          setLanguage(nextLang);
                          setMissingOsVoiceForPreview(false);
                          const langVoices = getVoicesForLanguage(nextLang);
                          if (langVoices.length > 0 && !langVoices.some((v) => v.id === voiceId)) {
                            const currentGender = resolveVoiceModel(voiceId).gender;
                            const nextVoice =
                              (langVoices.find((v) => v.gender === currentGender) ?? langVoices[0]).id;
                            setVoiceId(nextVoice);
                            if (autoPreviewVoice) {
                              setPreviewingVoice(true);
                              void previewVoiceSample({
                                voiceId: nextVoice,
                                speed: speakingSpeed,
                                onEnded: () => setPreviewingVoice(false),
                              }).then((res) => {
                                const isMissing = res.source === 'missing-os-voice';
                                setMissingOsVoiceForPreview(isMissing);
                                setPreviewHint(
                                  isMissing
                                    ? `No matching ${res.missingGender === 'male' ? 'Male' : 'Female'} OS preview voice installed on your system.`
                                    : null,
                                );
                              });
                            }
                          }
                        }}
                        className="mt-1 w-full min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 text-xs"
                      >
                        <option value="en">English</option>
                        <option value="hi">Hindi (हिन्दी)</option>
                        <option value="ta">Tamil (தமிழ்)</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="ttv-style" className="block text-[11px] font-medium text-slate-600">
                        Narration Style
                      </label>
                      <select
                        id="ttv-style"
                        value={narrationStyle}
                        onChange={(e) => setNarrationStyle(e.target.value as NarrationStyle)}
                        className="mt-1 w-full min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 text-xs"
                      >
                        <option value="teacher">Teacher Explainer</option>
                        <option value="revision">Exam Revision</option>
                        <option value="documentary">Documentary</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-200/70 p-0.5">
                      <button
                        type="button"
                        disabled={language !== 'en'}
                        onClick={() => setTtsProvider('kokoro')}
                        title={language !== 'en' ? 'Kokoro-82M supports English; use Piper / Indic-Tiny for Hindi/Tamil' : '100% Free HD Local Voice'}
                        className={`min-h-[30px] rounded-md text-[11px] font-bold transition disabled:opacity-45 ${
                          ttsProvider === 'kokoro' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Kokoro-82M (Free HD)
                      </button>
                      <button
                        type="button"
                        onClick={() => setTtsProvider('piper')}
                        className={`min-h-[30px] rounded-md text-[11px] font-bold transition ${
                          ttsProvider === 'piper' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        Piper / Tamil Indic
                      </button>
                    </div>

                    {ttsProvider === 'kokoro' && language === 'en' ? (() => {
                      const kVoice = resolveKokoroVoice(kokoroVoiceId);
                      return (
                        <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/50 p-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-emerald-950">Kokoro-82M Local HD</span>
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              No Key · Free
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <select
                              aria-label="Kokoro HD Voice"
                              value={kokoroVoiceId}
                              onChange={(e) => setKokoroVoiceId(e.target.value)}
                              className="flex-1 min-h-[34px] rounded-lg border border-emerald-200 bg-white px-2 text-xs"
                            >
                              {KOKORO_VOICES.map((v) => (
                                <option key={v.id} value={v.id}>{v.label}</option>
                              ))}
                            </select>
                            <button
                              type="button"
                              aria-label="Preview Kokoro voice"
                              onClick={() => {
                                if (previewingVoice) {
                                  stopKokoroPreviewAudio();
                                  setPreviewingVoice(false);
                                  return;
                                }
                                setPreviewingVoice(true);
                                setPreviewHint('Loading Kokoro-82M (~86 MB cached once)...');
                                void previewKokoroVoice({
                                  voiceId: kokoroVoiceId,
                                  speed: speakingSpeed,
                                  onProgress: (ev) => setPreviewHint(ev.message),
                                  onEnded: () => {
                                    setPreviewingVoice(false);
                                    setPreviewHint(null);
                                  },
                                }).catch((err) => {
                                  setPreviewingVoice(false);
                                  setPreviewHint(err instanceof Error ? err.message : 'Kokoro preview failed.');
                                });
                              }}
                              className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50"
                            >
                              {previewingVoice ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                            </button>
                          </div>
                          <p className="text-[10px] text-emerald-900/80">{kVoice.notes}</p>
                          {previewHint && <p className="text-[10px] text-emerald-900">{previewHint}</p>}
                        </div>
                      );
                    })() : (
                  <div>
                    <div className="flex items-center justify-between">
                      <label htmlFor="ttv-voice" className="block text-[11px] font-medium text-slate-600">
                        Voice Model ({getVoicesForLanguage(language).length} options)
                      </label>
                      <label className="inline-flex items-center gap-1 text-[10px] text-slate-500 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoPreviewVoice}
                          onChange={(e) => setAutoPreviewVoice(e.target.checked)}
                          className="rounded border-slate-300 text-blue-600"
                        />
                        <span>Preview on select</span>
                      </label>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5">
                      <select
                        id="ttv-voice"
                        value={voiceId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setVoiceId(nextId);
                          setMissingOsVoiceForPreview(false);
                          if (autoPreviewVoice) {
                            setPreviewingVoice(true);
                            void previewVoiceSample({
                              voiceId: nextId,
                              speed: speakingSpeed,
                              onEnded: () => setPreviewingVoice(false),
                            }).then((res) => {
                              const isMissing = res.source === 'missing-os-voice';
                              setMissingOsVoiceForPreview(isMissing);
                              setPreviewHint(
                                isMissing
                                  ? `No matching ${res.missingGender === 'male' ? 'Male' : 'Female'} OS preview voice installed on your system.`
                                  : null,
                              );
                            });
                          }
                        }}
                        className="flex-1 min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 text-xs"
                      >
                        <optgroup label="Female Voices">
                          {getVoicesForLanguage(language)
                            .filter((v) => v.gender === 'female')
                            .map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.label}
                              </option>
                            ))}
                        </optgroup>
                        <optgroup label="Male Voices">
                          {getVoicesForLanguage(language)
                            .filter((v) => v.gender === 'male')
                            .map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.label}
                              </option>
                            ))}
                        </optgroup>
                      </select>
                      <button
                        type="button"
                        aria-label="Preview selected voice"
                        title={previewingVoice ? 'Stop voice preview' : 'Preview selected voice'}
                        onClick={() => {
                          if (previewingVoice) {
                            stopBrowserSpeech();
                            setPreviewingVoice(false);
                            return;
                          }
                          setPreviewingVoice(true);
                          setMissingOsVoiceForPreview(false);
                          void previewVoiceSample({
                            voiceId,
                            speed: speakingSpeed,
                            onEnded: () => setPreviewingVoice(false),
                          }).then((res) => {
                            const isMissing = res.source === 'missing-os-voice';
                            setMissingOsVoiceForPreview(isMissing);
                            setPreviewHint(
                              isMissing
                                ? `No matching ${res.missingGender === 'male' ? 'Male' : 'Female'} OS preview voice installed on your system.`
                                : null,
                            );
                          });
                        }}
                        className="inline-flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-blue-600 hover:bg-blue-50"
                      >
                        {previewingVoice ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                    {previewHint && (
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-amber-700 leading-snug">
                        <span>{previewHint}</span>
                        {missingOsVoiceForPreview && (
                          <button
                            type="button"
                            disabled={downloadingNeuralPreview}
                            onClick={() => {
                              setDownloadingNeuralPreview(true);
                              setPreviewingVoice(true);
                              void previewVoiceSample({
                                voiceId,
                                speed: speakingSpeed,
                                allowDownload: true,
                                onProgress: (ev) => setPreviewHint(ev.message),
                                onEnded: () => setPreviewingVoice(false),
                              })
                                .then(() => {
                                  setMissingOsVoiceForPreview(false);
                                  setPreviewHint('Offline neural voice cached in browser for instant preview & build.');
                                })
                                .catch((err) => {
                                  setPreviewingVoice(false);
                                  setPreviewHint(err instanceof Error ? err.message : 'Unable to download neural voice.');
                                })
                                .finally(() => setDownloadingNeuralPreview(false));
                            }}
                            className="font-semibold underline text-blue-700 hover:text-blue-900 disabled:opacity-50"
                          >
                            {downloadingNeuralPreview ? 'Downloading neural voice...' : 'Load & Play Neural Voice'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 items-center pt-1">
                    <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700 cursor-pointer">
                      <input
                        id="ttv-captions-enabled"
                        type="checkbox"
                        checked={includeCaptions}
                        onChange={(e) => setIncludeCaptions(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>Show Synced Captions</span>
                    </label>
                    {includeCaptions && (
                      <select
                        aria-label="Caption visual style"
                        value={captionStyle}
                        onChange={(e) => setCaptionStyle(e.target.value as CaptionStyle)}
                        className="min-h-[32px] rounded-md border border-slate-200 bg-white px-2 text-[11px]"
                      >
                        <option value="pill">Style: Dark Pill</option>
                        <option value="subtitle-bar">Style: Subtitle Bar</option>
                        <option value="highlight">Style: Notebook Card</option>
                      </select>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-600">
                        <span>Speed</span>
                        <span className="font-mono tabular-nums">{speakingSpeed.toFixed(2)}x</span>
                      </div>
                      <input
                        type="range"
                        min={0.8}
                        max={1.3}
                        step={0.05}
                        value={speakingSpeed}
                        onChange={(e) => setSpeakingSpeed(Number(e.target.value))}
                        className="mt-1 w-full accent-blue-600"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-600">
                        <span>Slide Pause</span>
                        <span className="font-mono tabular-nums">{interSlidePause.toFixed(1)}s</span>
                      </div>
                      <input
                        type="range"
                        min={0.2}
                        max={1.8}
                        step={0.1}
                        value={interSlidePause}
                        onChange={(e) => setInterSlidePause(Number(e.target.value))}
                        className="mt-1 w-full accent-blue-600"
                      />
                    </div>
                  </div>
                </div>

                <div className="border-t border-slate-200 pt-3 space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    3. Content Analyzer Engine
                  </h3>
                  <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-200/70 p-1">
                    <button
                      type="button"
                      onClick={() => setAiMode('offline')}
                      className={`min-h-[32px] rounded-md text-xs font-semibold transition-colors ${
                        aiMode === 'offline' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      100% Offline Parser
                    </button>
                    <button
                      type="button"
                      onClick={() => setAiMode('gemini')}
                      className={`min-h-[32px] rounded-md text-xs font-semibold transition-colors ${
                        aiMode === 'gemini' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      Gemini API (Optional)
                    </button>
                  </div>

                  {aiMode === 'offline' ? (
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      Runs completely locally with zero API keys—parses headings, lists, tables,
                      warnings, and MCQs into rotated notebook slides and teacher scripts.
                    </p>
                  ) : (
                    <div className="space-y-2 rounded-lg border border-blue-200 bg-white p-2.5">
                      <div className="flex items-center justify-between">
                        <label htmlFor="ttv-gemini-key" className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800">
                          <KeyRound className="h-3.5 w-3.5 text-blue-600" />
                          <span>Your Gemini API Key (Stored Locally)</span>
                        </label>
                        {geminiApiKey.trim() && (
                          <button
                            type="button"
                            onClick={() => {
                              setGeminiApiKey('');
                              try {
                                localStorage.removeItem(GEMINI_KEY_STORAGE);
                              } catch {
                                // Ignore storage removal errors
                              }
                            }}
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-red-600 hover:text-red-800"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Clear Key</span>
                          </button>
                        )}
                      </div>
                      <input
                        id="ttv-gemini-key"
                        type="password"
                        value={geminiApiKey}
                        onChange={(e) => handleSaveApiKey(e.target.value)}
                        placeholder="AIza..."
                        className="w-full min-h-[34px] rounded-md border border-slate-300 px-2.5 text-xs font-mono"
                      />
                      <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={useCloudTts}
                          onChange={(e) => setUseCloudTts(e.target.checked)}
                          className="accent-blue-600"
                        />
                        <span>Use Gemini Cloud TTS for Documentary / HI / TA voices</span>
                      </label>
                      <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={generateDiagrams}
                          onChange={(e) => setGenerateDiagrams(e.target.checked)}
                          className="accent-blue-600"
                        />
                        <span>Generate custom sketch diagrams (uses extra API quota)</span>
                      </label>
                      <p className="text-[10px] text-slate-500 leading-snug">
                        Optional cloud integration: text is sent directly from your browser to Google
                        Gemini using your own key. Leave on Offline Parser if you prefer zero cloud calls.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* STEP 2: REVIEW & EDIT GENERATED SLIDES + NARRATION SCRIPTS */
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                <div>
                  <span className="font-bold text-slate-900">{deckPlan?.deckTitle}</span>
                  <span className="ml-2 text-slate-500">
                    ({deckPlan?.engineUsed === 'gemini-api' ? 'Gemini API' : 'Offline Heuristic'} ·{' '}
                    {deckPlan?.slides.length} slides)
                  </span>
                  {deckPlan?.subject && (
                    <span
                      className="ml-2 inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                      style={{
                        backgroundColor: SUBJECT_PALETTES[deckPlan.subject].badgeBg,
                        color: SUBJECT_PALETTES[deckPlan.subject].badgeText,
                      }}
                    >
                      {SUBJECT_PALETTES[deckPlan.subject].label}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSlidePreviews((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    {showSlidePreviews ? (
                      <>
                        <EyeOff className="h-3.5 w-3.5" />
                        <span>Hide Previews</span>
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5" />
                        <span>Show Previews</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep('input')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Edit Source Text</span>
                  </button>
                </div>
              </div>

              {/* Slide Quality Checker Summary */}
              {reviewDiagnostics && (
                <div
                  data-testid="review-quality-banner"
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs ${
                    reviewDiagnostics.report.issues.length === 0
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : reviewDiagnostics.report.errorCount > 0
                        ? 'border-red-200 bg-red-50 text-red-900'
                        : 'border-amber-200 bg-amber-50 text-amber-900'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {reviewDiagnostics.report.issues.length === 0 ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                    )}
                    <span className="font-semibold">
                      {reviewDiagnostics.report.issues.length === 0
                        ? `Slide Quality Check Passed (${reviewDiagnostics.report.totalScenes} slides verified clean)`
                        : `Quality Check: ${reviewDiagnostics.report.errorCount} error(s), ${reviewDiagnostics.report.warningCount} warning(s) across ${reviewDiagnostics.report.totalScenes} slides`}
                    </span>
                  </div>
                  {reviewDiagnostics.report.issues.length > 0 && (
                    <button
                      type="button"
                      onClick={handleAutoFixDeckIssues}
                      className="rounded-md bg-white/90 px-2.5 py-1 text-[11px] font-bold text-slate-800 ring-1 ring-slate-300 hover:bg-white"
                    >
                      Auto-Fix Layout & Split Issues
                    </button>
                  )}
                </div>
              )}

              <div className="space-y-3">
                {deckPlan?.slides.map((slide, idx) => {
                  const slideIssues = reviewDiagnostics?.issuesByIndex.get(idx) ?? [];
                  const previewProj = reviewDiagnostics?.singleSceneProjects[idx];
                  const previewScene = previewProj?.scenes[0];
                  const previewDims = reviewDiagnostics?.dims ?? ASPECT_RATIO_DIMENSIONS[aspectRatio];
                  const previewFrame = previewScene
                    ? Math.min(Math.max(20, Math.round(previewScene.duration * fps * 0.65)), Math.max(20, Math.round(previewScene.duration * fps) - 5))
                    : 30;
                  return (
                  <div
                    key={slide.id}
                    data-testid={`review-slide-card-${idx}`}
                    className={`rounded-xl border bg-white p-3.5 space-y-2.5 ${
                      slideIssues.some((i) => i.severity === 'error')
                        ? 'border-red-300'
                        : slideIssues.length > 0
                          ? 'border-amber-300'
                          : 'border-slate-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white tabular-nums">
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          value={slide.title}
                          aria-label={`Slide ${idx + 1} title`}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDeckPlan((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    slides: prev.slides.map((s) => (s.id === slide.id ? { ...s, title: val } : s)),
                                  }
                                : prev,
                            );
                          }}
                          className="w-full rounded-md border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                        />
                      </div>

                      <div className="flex items-center gap-1.5">
                        {slideIssues.length === 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            <ShieldCheck className="h-3 w-3" />
                            OK
                          </span>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              slideIssues.some((i) => i.severity === 'error')
                                ? 'bg-red-100 text-red-700'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            <AlertTriangle className="h-3 w-3" />
                            {slideIssues.length} {slideIssues.length === 1 ? 'issue' : 'issues'}
                          </span>
                        )}
                        {slide.subject && (
                          <span
                            className="hidden sm:inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold"
                            style={{
                              backgroundColor: SUBJECT_PALETTES[slide.subject].badgeBg,
                              color: SUBJECT_PALETTES[slide.subject].badgeText,
                            }}
                          >
                            {SUBJECT_PALETTES[slide.subject].label}
                          </span>
                        )}
                        {slide.intent && (
                          <span className="hidden md:inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                            {slide.intent}
                          </span>
                        )}
                        <select
                          aria-label={`Slide ${idx + 1} layout`}
                          value={slide.layoutKind}
                          onChange={(e) => {
                            const nextLayout = e.target.value as SlideLayoutKind;
                            setDeckPlan((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    slides: prev.slides.map((s) =>
                                      s.id === slide.id ? { ...s, layoutKind: nextLayout } : s,
                                    ),
                                  }
                                : prev,
                            );
                          }}
                          className="min-h-[32px] rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-semibold text-slate-700"
                        >
                          {Object.entries(LAYOUT_LABELS).map(([k, lbl]) => (
                            <option key={k} value={k}>
                              {lbl}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={(deckPlan?.slides.length ?? 0) <= 1}
                          onClick={() =>
                            setDeckPlan((prev) =>
                              prev
                                ? { ...prev, slides: prev.slides.filter((s) => s.id !== slide.id) }
                                : prev,
                            )
                          }
                          aria-label={`Remove slide ${idx + 1}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {slideIssues.length > 0 && (
                      <div className="space-y-1 rounded-lg bg-amber-50/70 px-2.5 py-2 text-[11px] text-amber-900">
                        {slideIssues.map((iss) => (
                          <div key={iss.id} className="flex flex-wrap items-baseline gap-1.5">
                            <span
                              className={`font-bold uppercase text-[10px] ${
                                iss.severity === 'error' ? 'text-red-700' : 'text-amber-700'
                              }`}
                            >
                              [{iss.severity}]
                            </span>
                            <span className="font-semibold">{iss.message}</span>
                            <span className="text-slate-600">— {iss.suggestion}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                      {showSlidePreviews && previewProj && previewScene && (
                        <div className="lg:col-span-4 flex flex-col justify-center">
                          <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-950 shadow-sm">
                            <Thumbnail
                              component={EducationalVideoComposition}
                              inputProps={{ project: previewProj, assetUrlMap: {} }}
                              compositionWidth={previewDims.width}
                              compositionHeight={previewDims.height}
                              durationInFrames={Math.max(30, Math.round(previewScene.duration * fps))}
                              fps={fps}
                              frameToDisplay={previewFrame}
                              style={{ width: '100%', height: 'auto', display: 'block' }}
                            />
                          </div>
                        </div>
                      )}
                      <div className={`${showSlidePreviews ? 'lg:col-span-4' : 'lg:col-span-6'}`}>
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Slide Points (1 per line)
                        </label>
                        <textarea
                          rows={4}
                          value={slide.bullets.join('\n')}
                          onChange={(e) => {
                            const lines = e.target.value.split('\n');
                            setDeckPlan((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    slides: prev.slides.map((s) =>
                                      s.id === slide.id ? { ...s, bullets: lines } : s,
                                    ),
                                  }
                                : prev,
                            );
                          }}
                          className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                      <div className={`${showSlidePreviews ? 'lg:col-span-4' : 'lg:col-span-6'}`}>
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Teacher Narration Script (~{slide.estimatedSeconds.toFixed(0)}s)
                        </label>
                        <textarea
                          rows={4}
                          value={slide.narrationScript}
                          onChange={(e) => {
                            const txt = e.target.value;
                            setDeckPlan((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    slides: prev.slides.map((s) =>
                                      s.id === slide.id ? { ...s, narrationScript: txt } : s,
                                    ),
                                  }
                                : prev,
                            );
                          }}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-blue-50/30 p-2 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3.5">
          {step === 'input' ? (
            <>
              <p className="text-[11px] text-slate-500">
                <FileText className="mr-1 inline h-3.5 w-3.5 text-slate-400" />
                Everything edits cleanly in Simple Scene Mode &amp; Advanced Timeline afterwards.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={generatingPlan || extractingFile}
                  onClick={() => void handleGenerateSlides()}
                  className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  <Wand2 className="h-4 w-4" />
                  <span>{generatingPlan ? 'Analyzing Content...' : 'Generate Slides'}</span>
                </button>
              </div>
            </>
          ) : (
            <>
              {generatingAudio ? (
                <button
                  type="button"
                  onClick={() => {
                    cancelAudioRef.current = true;
                    setGeneratingAudio(false);
                    setStatusMessage(null);
                    setProgressPct(0);
                  }}
                  className="min-h-[42px] rounded-lg border border-red-200 bg-red-50 px-4 text-xs font-semibold text-red-700 hover:bg-red-100"
                >
                  Cancel Voice Generation
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleBuildWithVoiceover(true)}
                  className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Skip Audio (Edit Manually)
                </button>
              )}

              <button
                type="button"
                disabled={generatingAudio}
                onClick={() => void handleBuildWithVoiceover(false)}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-blue-600 transition-colors disabled:opacity-60"
              >
                <Mic className="h-4 w-4" />
                <span>
                  {generatingAudio ? 'Generating Voice-Overs...' : 'Generate Voice-Overs & Open Editor'}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
