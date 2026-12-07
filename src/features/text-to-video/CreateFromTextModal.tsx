import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  FileText,
  KeyRound,
  Loader2,
  Mic,
  NotebookPen,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type { AspectRatio, PaperTheme, SlideLayoutKind, TtsMetadata } from '../../types/project';
import { extractTextFromDocumentFile } from '../../engine/pdfTextExtractor';
import {
  generateDeckPlan,
  type ContentLanguage,
  type GeneratedDeckPlan,
  type NarrationStyle,
} from '../../engine/textToSlidesEngine';
import { CURATED_VOICE_MODELS, generatePiperNarration } from '../../engine/piperTtsEngine';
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
  explanation: 'Illustrated Study',
  'two-column-sketch': '2-Column Sketch',
  'mind-map': 'Mind-Map Flow',
  'sketch-table': 'Sketchy Table',
  'quiz-circle': 'MCQ Circle',
  'sticky-recap': 'Sticky Recap',
  definition: 'Definition Card',
  steps: 'Step-by-Step',
  comparison: 'Comparison',
  quiz: 'Quiz Slide',
  summary: 'Summary',
};

export const CreateFromTextModal: React.FC<CreateFromTextModalProps> = ({ open, onClose }) => {
  const createProjectFromTextDeck = useEditorStore((s) => s.createProjectFromTextDeck);
  const pushToast = useEditorStore((s) => s.pushToast);

  const [step, setStep] = useState<'input' | 'review'>('input');
  const [deckTitle, setDeckTitle] = useState('');
  const [rawText, setRawText] = useState('');
  const [paperTheme, setPaperTheme] = useState<PaperTheme>('spiral-dotgrid');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [fps, setFps] = useState<number>(30);

  const [language, setLanguage] = useState<ContentLanguage>('en');
  const [voiceId, setVoiceId] = useState<string>(CURATED_VOICE_MODELS[0].id);
  const [speakingSpeed, setSpeakingSpeed] = useState<number>(1.0);
  const [narrationStyle, setNarrationStyle] = useState<NarrationStyle>('teacher');
  const [interSlidePause, setInterSlidePause] = useState<number>(0.6);

  const [aiMode, setAiMode] = useState<'offline' | 'gemini'>('offline');
  const [geminiApiKey, setGeminiApiKey] = useState<string>(() => {
    try {
      return localStorage.getItem(GEMINI_KEY_STORAGE) ?? '';
    } catch {
      return '';
    }
  });
  const [useCloudTts, setUseCloudTts] = useState(false);
  const [generateDiagrams, setGenerateDiagrams] = useState(false);

  const [extractingFile, setExtractingFile] = useState(false);
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [generatingAudio, setGeneratingAudio] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [deckPlan, setDeckPlan] = useState<GeneratedDeckPlan | null>(null);
  const cancelAudioRef = useRef(false);
  const docInputRef = useRef<HTMLInputElement>(null);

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
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {wordCount} words
                    </span>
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
                          if (nextLang === 'hi') {
                            setVoiceId('hi_IN-pratham-medium');
                          } else if (nextLang === 'ta') {
                            setVoiceId('ta_IN-vits-medium');
                          } else if (!voiceId.startsWith('en_')) {
                            setVoiceId('en_US-hfc_female-medium');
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

                  <div>
                    <label htmlFor="ttv-voice" className="block text-[11px] font-medium text-slate-600">
                      Local Voice Model
                    </label>
                    <select
                      id="ttv-voice"
                      value={voiceId}
                      onChange={(e) => setVoiceId(e.target.value)}
                      className="mt-1 w-full min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 text-xs"
                    >
                      {CURATED_VOICE_MODELS.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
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
                </div>
                <button
                  type="button"
                  onClick={() => setStep('input')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Edit Source Text</span>
                </button>
              </div>

              <div className="space-y-3">
                {deckPlan?.slides.map((slide, idx) => (
                  <div key={slide.id} className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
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

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Slide Points (1 per line)
                        </label>
                        <textarea
                          rows={3}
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
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Teacher Narration Script (~{slide.estimatedSeconds.toFixed(0)}s)
                        </label>
                        <textarea
                          rows={3}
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
                ))}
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
