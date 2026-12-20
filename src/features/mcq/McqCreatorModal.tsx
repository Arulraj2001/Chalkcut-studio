import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  FileUp,
  HelpCircle,
  ListChecks,
  Mic,
  Play,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AspectRatio,
  McqDeckConfig,
  McqQuestionItem,
  McqStageFlags,
  McqThemeId,
  SubjectDomain,
  TtsTimedSegment,
} from '../../types/project';
import { extractTextFromDocumentFile } from '../../engine/pdfTextExtractor';
import { ConfirmActionButton } from '../../components/ConfirmActionButton';
import {
  DEFAULT_MCQ_STAGE_FLAGS,
  generateMcqsFromNotesWithGemini,
  parseMcqMaterial,
} from '../../engine/mcqParserEngine';
import { MCQ_THEME_LIST } from '../../engine/mcqThemeRegistry';
import {
  buildMcqScoreSummarySceneAndClips,
  synthesizeMcqSceneAudioBundle,
  type SynthesizedMcqSceneAudio,
} from '../../engine/mcqSceneBuilder';
import {
  CURATED_VOICE_MODELS,
  generatePiperNarration,
  getVoicesForLanguage,
  previewVoiceSample,
  resolveVoiceModel,
  stopBrowserSpeech,
} from '../../engine/piperTtsEngine';
import type { ContentLanguage } from '../../engine/textToSlidesEngine';
import { createId } from '../../engine/timelineMath';
import { useEditorStore } from '../../store/useEditorStore';

interface McqCreatorModalProps {
  open: boolean;
  onClose: () => void;
}

const GEMINI_KEY_STORAGE = 'chalkcut_optional_gemini_key';

const SAMPLE_MCQ_PACK = `Q1. Which CPU component carries out arithmetic calculations and logical comparisons?
A. Control Unit (CU)
B. Arithmetic Logic Unit (ALU)
C. Memory Address Register
D. Cache Controller
Ans: B
Explanation: The ALU performs all mathematical operations (+, -, *, /) and bitwise/logical comparisons inside the CPU, while the CU orchestrates instruction fetch and decode.
Formula: ALU Output = Opcode(Operand A, Operand B)
Shortcut: Remember "A for Arithmetic = ALU handles the math!"

Q2. In a circular seating arrangement, 6 friends P, Q, R, S, T, U face the center. P sits second to the left of Q. R sits opposite P. Who sits immediately opposite Q?
A. S
B. T
C. R
D. Cannot be determined from these two clues alone
Ans: D
Explanation: Fixing Q and P (2nd left of Q) and placing R opposite P leaves 3 empty seats shared among S, T, and U without direct constraint against Q.
Exam Tip: Always verify whether remaining seats have a fixed constraint before picking a single person!

Q3. What is the Simple Interest on Rs. 5,000 at 12% per annum for 3 years?
A. Rs. 1,500
B. Rs. 1,800
C. Rs. 2,000
D. Rs. 1,200
Ans: B
Formula: SI = (P × R × T) / 100 = (5000 × 12 × 3) / 100
Explanation: Multiplying 50 × 36 gives Rs. 1,800 directly in one mental step.
Shortcut: Rate × Time = 12% × 3 = 36% of 5,000 = 1,800.`;

const TIMER_PRESETS = [5, 10, 15, 20, 30, 60];

export const McqCreatorModal: React.FC<McqCreatorModalProps> = ({ open, onClose }) => {
  const createProjectFromMcqDeck = useEditorStore((s) => s.createProjectFromMcqDeck);
  const pushToast = useEditorStore((s) => s.pushToast);

  const [step, setStep] = useState<'input' | 'review'>('input');
  const [deckTitle, setDeckTitle] = useState('Competitive Exam MCQ Drill');
  const [rawText, setRawText] = useState('');
  const [themeId, setThemeId] = useState<McqThemeId>('competitive-exam');
  const [timerStyle, setTimerStyle] = useState<'ring' | 'bar'>('ring');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [fps] = useState<number>(30);

  const [defaultTimerSec, setDefaultTimerSec] = useState<number>(10);
  const [customTimerInput, setCustomTimerInput] = useState<string>('10');
  const [tickSound, setTickSound] = useState<boolean>(true);
  const [finalBeepSec, setFinalBeepSec] = useState<number>(3);
  const [voiceTimeWarning, setVoiceTimeWarning] = useState<boolean>(false);

  const [stages, setStages] = useState<McqStageFlags>({ ...DEFAULT_MCQ_STAGE_FLAGS });
  const [scoringEnabled, setScoringEnabled] = useState<boolean>(true);
  const [pointsPerCorrect, setPointsPerCorrect] = useState<number>(2);
  const [negativeMark, setNegativeMark] = useState<number>(0.5);
  const [showRunningBadge, setShowRunningBadge] = useState<boolean>(true);
  const [includeScoreSummary, setIncludeScoreSummary] = useState<boolean>(true);

  const [language, setLanguage] = useState<ContentLanguage>('en');
  const [voiceId, setVoiceId] = useState<string>(CURATED_VOICE_MODELS[0].id);
  const [speakingSpeed, setSpeakingSpeed] = useState<number>(1.0);
  const [previewingVoice, setPreviewingVoice] = useState(false);
  const [previewHint, setPreviewHint] = useState<string | null>(null);
  const [missingOsPreview, setMissingOsPreview] = useState(false);
  const [loadingNeuralPreview, setLoadingNeuralPreview] = useState(false);

  const [subjectOverride, setSubjectOverride] = useState<SubjectDomain | 'auto'>('auto');
  const [useAiFromNotes, setUseAiFromNotes] = useState(false);
  const [aiQuestionCount, setAiQuestionCount] = useState(5);
  const [geminiApiKey, setGeminiApiKey] = useState<string>(() => {
    try {
      return localStorage.getItem(GEMINI_KEY_STORAGE) ?? '';
    } catch {
      return '';
    }
  });

  const [items, setItems] = useState<McqQuestionItem[]>([]);
  const [extractingFile, setExtractingFile] = useState(false);
  const [parsingBusy, setParsingBusy] = useState(false);
  const [buildingAudio, setBuildingAudio] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef(false);

  if (!open) return null;

  const currentDefaults = {
    defaultTimerSeconds: defaultTimerSec,
    tickSound,
    finalBeepSec,
    voiceTimeWarning,
    stages,
    subjectOverride,
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setExtractingFile(true);
    try {
      let text = '';
      if (file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf') {
        const res = await extractTextFromDocumentFile(file, (pg, total) =>
          setStatusMessage(`Reading MCQ PDF page ${pg}/${total}...`),
        );
        text = res.text;
      } else {
        text = await file.text();
      }
      setRawText((prev) => (prev.trim() ? `${prev.trim()}\n\n${text}` : text));
      if (!deckTitle.trim() || deckTitle === 'Competitive Exam MCQ Drill') {
        setDeckTitle(file.name.replace(/\.[^.]+$/, ''));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read MCQ document.');
    } finally {
      setExtractingFile(false);
      setStatusMessage(null);
      e.target.value = '';
    }
  };

  const handleParseOrGenerate = async () => {
    if (!rawText.trim()) {
      setError('Paste MCQ questions or load sample questions first.');
      return;
    }
    setError(null);
    setParsingBusy(true);
    try {
      let result: { items: McqQuestionItem[]; warnings: string[] };
      if (useAiFromNotes) {
        if (!geminiApiKey.trim()) {
          throw new Error('Enter your Gemini API key to generate MCQs from lesson notes, or switch to Direct MCQ Parser.');
        }
        try {
          localStorage.setItem(GEMINI_KEY_STORAGE, geminiApiKey.trim());
        } catch {
          // Ignore storage error
        }
        setStatusMessage('Generating grounded MCQs from your lesson notes via Gemini...');
        result = await generateMcqsFromNotesWithGemini({
          notes: rawText,
          apiKey: geminiApiKey,
          language,
          count: aiQuestionCount,
          defaults: currentDefaults,
        });
      } else {
        result = parseMcqMaterial(rawText, currentDefaults);
      }
      if (result.items.length === 0) {
        setError(result.warnings[0] ?? 'No MCQs detected.');
        return;
      }
      setItems(result.items);
      if (result.warnings.length > 0) {
        pushToast('info', result.warnings[0]);
      }
      setStep('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse MCQs.');
    } finally {
      setParsingBusy(false);
      setStatusMessage(null);
    }
  };

  const handleBuildMcqProject = async (skipTts = false) => {
    if (items.length === 0) return;
    setError(null);
    cancelRef.current = false;

    const mcqConfig: McqDeckConfig = {
      themeId,
      timerStyle,
      defaultTimerSeconds: defaultTimerSec,
      scoring: {
        enabled: scoringEnabled,
        pointsPerCorrect,
        negativeMark,
        showRunningBadge,
        includeScoreSummary,
      },
    };

    const sceneAudios: SynthesizedMcqSceneAudio[] = [];
    let summaryNarration: { blob: Blob; duration: number; voiceId: string; segments?: TtsTimedSegment[] } | undefined;

    if (!skipTts) {
      setBuildingAudio(true);
      try {
        const storedKey = geminiApiKey.trim() || undefined;
        let warnedOnce = false;
        for (let i = 0; i < items.length; i++) {
          if (cancelRef.current) {
            setBuildingAudio(false);
            setStatusMessage(null);
            return;
          }
          setProgressPct(Math.round(((i + 0.2) / (items.length + (scoringEnabled && includeScoreSummary ? 1 : 0))) * 100));
          const bundle = await synthesizeMcqSceneAudioBundle({
            item: items[i],
            index: i,
            totalQuestions: items.length,
            language,
            voiceId,
            speakingSpeed,
            cloudApiKey: storedKey,
            onProgress: (msg) => setStatusMessage(msg),
          });
          if (bundle.warning && !warnedOnce) {
            warnedOnce = true;
            pushToast('info', bundle.warning);
          }
          sceneAudios.push(bundle);
        }

        if (scoringEnabled && includeScoreSummary && !cancelRef.current) {
          setStatusMessage('Generating closing score summary voice-over...');
          setProgressPct(92);
          const sumInfo = buildMcqScoreSummarySceneAndClips({
            items,
            scoring: mcqConfig.scoring,
            aspectRatio,
            themeId,
            language,
            startTime: 0,
            orderIndex: items.length,
          });
          const sumRes = await generatePiperNarration(sumInfo.script, voiceId, undefined, {
            speakingSpeed,
            cloudApiKey: storedKey,
          });
          summaryNarration = {
            blob: sumRes.blob,
            duration: sumRes.duration,
            voiceId,
            segments: sumRes.segments,
          };
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'MCQ voice generation failed.');
        setBuildingAudio(false);
        setStatusMessage(null);
        return;
      }
    } else {
      // Even when skipping TTS voices, still synthesize deterministic countdown SFX on A3 cleanly!
      for (const q of items) {
        sceneAudios.push(
          await synthesizeMcqSceneAudioBundle({
            item: { ...q, stages: { ...q.stages, intro: false, questionAndOptions: false, answerReveal: false, explanation: false, extraPoints: false } },
            index: 0,
            totalQuestions: items.length,
            language,
            voiceId,
            speakingSpeed,
          }).catch(() => ({
            stageDurations: {
              intro: q.stages.intro ? 1.5 : 0,
              questionAndOptions: q.stages.questionAndOptions ? 3.5 : 1.0,
              countdown: q.stages.countdown ? q.timerSeconds : 0,
              answerReveal: q.stages.answerReveal ? 2.0 : 1.0,
              explanation: q.stages.explanation && q.explanation ? 3.5 : 0,
              extraPoints: q.stages.extraPoints && (q.shortcutOrTrick || q.extraExamFact) ? 2.5 : 0,
            },
            narrationDuration: 0,
            narrationEngine: 'piper-onnx',
            countdownDuration: 0,
            transcript: q.question,
          })),
        );
      }
    }

    setStatusMessage('Assembling MCQ scenes, timers, answer reveals & timeline...');
    setProgressPct(98);
    try {
      await createProjectFromMcqDeck({
        name: deckTitle.trim() || 'MCQ Educational Quiz',
        items,
        mcqConfig,
        aspectRatio,
        fps,
        language,
        voiceId,
        speakingSpeed,
        sceneAudios: skipTts ? [] : sceneAudios,
        summaryNarration,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to build MCQ project.');
    } finally {
      setBuildingAudio(false);
      setStatusMessage(null);
      setProgressPct(0);
    }
  };

  const unverifiedCount = items.filter((it) => it.answerStatus !== 'verified').length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mcq-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 backdrop-blur-xs"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-600 text-white">
              <ListChecks className="h-5 w-5" />
            </div>
            <div>
              <h2 id="mcq-modal-title" className="text-base font-extrabold text-slate-900">
                MCQ Video Creator
              </h2>
              <p className="text-xs text-slate-500">
                {step === 'input'
                  ? 'Paste quiz questions, choose countdown timer, scoring & visual theme'
                  : `Review ${items.length} parsed MCQs — verify flagged answers, timers & explanations`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopBrowserSpeech();
              onClose();
            }}
            aria-label="Close MCQ Video Creator"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {error && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
              {error}
            </div>
          )}

          {step === 'input' ? (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Left: Question Material Input */}
              <div className="lg:col-span-7 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="mcq-title" className="text-xs font-bold text-slate-800">
                    MCQ Pack Title &amp; Source Questions
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRawText(SAMPLE_MCQ_PACK);
                        setUseAiFromNotes(false);
                        setError(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                    >
                      <Wand2 className="h-3 w-3" />
                      <span>Load Sample MCQs</span>
                    </button>
                    <button
                      type="button"
                      disabled={extractingFile}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <FileUp className="h-3 w-3 text-blue-600" />
                      <span>{extractingFile ? 'Reading...' : 'Upload PDF / TXT'}</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".txt,.md,.pdf,application/pdf,text/plain"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </div>
                </div>

                <input
                  id="mcq-title"
                  type="text"
                  value={deckTitle}
                  onChange={(e) => setDeckTitle(e.target.value)}
                  placeholder="e.g. Computer Awareness Top 10 MCQs"
                  className="w-full min-h-[38px] rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
                />

                <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px]">
                  <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useAiFromNotes}
                      onChange={(e) => setUseAiFromNotes(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                    <span>Generate MCQs from Lesson Notes using optional Gemini AI</span>
                  </label>
                  {useAiFromNotes && (
                    <select
                      aria-label="MCQ count"
                      value={aiQuestionCount}
                      onChange={(e) => setAiQuestionCount(Number(e.target.value))}
                      className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px]"
                    >
                      {[3, 5, 8, 10].map((c) => (
                        <option key={c} value={c}>
                          {c} MCQs
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {useAiFromNotes && (
                  <input
                    type="password"
                    value={geminiApiKey}
                    onChange={(e) => setGeminiApiKey(e.target.value)}
                    placeholder="Gemini API key (stays local in browser)"
                    className="w-full min-h-[36px] rounded-lg border border-slate-200 px-3 text-xs"
                  />
                )}

                  {rawText.trim() && (
                    <ConfirmActionButton
                      label="Clear Text"
                      confirmLabel="Clear?"
                      onConfirm={() => setRawText('')}
                    />
                  )}
                  <textarea
                  id="mcq-raw-input"
                  rows={14}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="Paste questions cleanly formatted as Q1., A/B/C/D options, Ans: B, Explanation:, Formula:, Shortcut:, Exam Tip: ..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/40 p-3 font-mono text-xs leading-relaxed text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                />
              </div>

              {/* Right: Theme, Timer, Stages, Scoring & Voice Settings */}
              <div className="lg:col-span-5 space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    1. MCQ Visual Theme &amp; Subject
                  </h3>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <select
                      id="mcq-theme"
                      aria-label="MCQ theme"
                      value={themeId}
                      onChange={(e) => setThemeId(e.target.value as McqThemeId)}
                      className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold"
                    >
                      {MCQ_THEME_LIST.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    <select
                      id="mcq-subject"
                      aria-label="Subject domain"
                      value={subjectOverride}
                      onChange={(e) => setSubjectOverride(e.target.value as SubjectDomain | 'auto')}
                      className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2 text-xs"
                    >
                      <option value="auto">Auto Subject Visuals</option>
                      <option value="computer-science">Computer Science</option>
                      <option value="mathematics">Mathematics</option>
                      <option value="science">Science &amp; Tech</option>
                      <option value="history">History</option>
                      <option value="geography">Geography</option>
                      <option value="economics">Economics</option>
                      <option value="reasoning">Reasoning</option>
                      <option value="english">English</option>
                      <option value="data-interpretation">Data Interpretation</option>
                      <option value="quantitative">Quantitative Aptitude</option>
                      <option value="general-awareness">General Awareness</option>
                    </select>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <select
                      aria-label="Aspect ratio"
                      value={aspectRatio}
                      onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                      className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2 text-xs"
                    >
                      <option value="16:9">16:9 YouTube (1080p)</option>
                      <option value="9:16">9:16 Shorts / Reels</option>
                      <option value="1:1">1:1 Square Post</option>
                    </select>
                    <select
                      aria-label="Timer visual style"
                      value={timerStyle}
                      onChange={(e) => setTimerStyle(e.target.value as 'ring' | 'bar')}
                      className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2 text-xs"
                    >
                      <option value="ring">Circular Timer Ring</option>
                      <option value="bar">Horizontal Progress Bar</option>
                    </select>
                  </div>
                </div>

                {/* Countdown Timer Config */}
                <div className="border-t border-slate-200 pt-3 space-y-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                    <Clock className="h-3.5 w-3.5 text-blue-600" />
                    <span>2. Countdown Timer Engine</span>
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {TIMER_PRESETS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => {
                          setDefaultTimerSec(sec);
                          setCustomTimerInput(String(sec));
                        }}
                        className={`rounded-md px-2.5 py-1 text-xs font-bold border ${
                          defaultTimerSec === sec
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                    <input
                      type="number"
                      aria-label="Custom countdown seconds"
                      min={3}
                      max={180}
                      value={customTimerInput}
                      onChange={(e) => {
                        setCustomTimerInput(e.target.value);
                        const num = Number(e.target.value);
                        if (Number.isFinite(num) && num >= 3 && num <= 180) {
                          setDefaultTimerSec(Math.round(num));
                        }
                      }}
                      className="w-16 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-mono"
                      title="Custom seconds"
                    />
                  </div>
                  <div className="flex flex-wrap gap-3 text-[11px] text-slate-700 pt-1">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={tickSound} onChange={(e) => setTickSound(e.target.checked)} />
                      <span>Tick sound</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={finalBeepSec > 0}
                        onChange={(e) => setFinalBeepSec(e.target.checked ? 3 : 0)}
                      />
                      <span>Final 3s beep</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={voiceTimeWarning}
                        onChange={(e) => setVoiceTimeWarning(e.target.checked)}
                      />
                      <span>Voice warning</span>
                    </label>
                  </div>
                </div>

                {/* Sequence Stages & Scoring */}
                <div className="border-t border-slate-200 pt-3 space-y-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                    <Award className="h-3.5 w-3.5 text-amber-600" />
                    <span>3. Sequence Stages &amp; Scoring</span>
                  </h3>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-700">
                    {(
                      [
                        ['intro', 'Question Intro'],
                        ['questionAndOptions', 'Question & Options'],
                        ['countdown', 'Countdown Timer'],
                        ['answerReveal', 'Answer Reveal'],
                        ['explanation', 'Explanation / Visual'],
                        ['extraPoints', 'Extra Exam Tips'],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key} className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={stages[key]}
                          onChange={(e) => setStages((s) => ({ ...s, [key]: e.target.checked }))}
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2 text-[11px]">
                    <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={scoringEnabled}
                        onChange={(e) => setScoringEnabled(e.target.checked)}
                      />
                      <span>Enable In-Video Scoring &amp; Performance Summary</span>
                    </label>
                    {scoringEnabled && (
                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex items-center justify-between gap-1 text-slate-600">
                          <span>+Correct</span>
                          <input
                            type="number"
                            min={0.5}
                            max={10}
                            step={0.5}
                            value={pointsPerCorrect}
                            onChange={(e) => setPointsPerCorrect(Math.max(0.5, Number(e.target.value) || 1))}
                            className="w-14 rounded border border-slate-200 px-1.5 py-0.5 text-right font-mono"
                          />
                        </label>
                        <label className="flex items-center justify-between gap-1 text-slate-600">
                          <span>-Negative</span>
                          <input
                            type="number"
                            min={0}
                            max={5}
                            step={0.25}
                            value={negativeMark}
                            onChange={(e) => setNegativeMark(Math.max(0, Number(e.target.value) || 0))}
                            className="w-14 rounded border border-slate-200 px-1.5 py-0.5 text-right font-mono"
                          />
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={showRunningBadge}
                            onChange={(e) => setShowRunningBadge(e.target.checked)}
                          />
                          <span>Running HUD</span>
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includeScoreSummary}
                            onChange={(e) => setIncludeScoreSummary(e.target.checked)}
                          />
                          <span>End Summary</span>
                        </label>
                      </div>
                    )}
                  </div>
                </div>

                {/* Voice-Over Settings */}
                <div className="border-t border-slate-200 pt-3 space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    4. Teacher Voice-Over
                  </h3>
                  <div className="grid grid-cols-3 gap-1.5">
                    <select
                      aria-label="Narration language"
                      value={language}
                      onChange={(e) => {
                        const nextLang = e.target.value as ContentLanguage;
                        setLanguage(nextLang);
                        setMissingOsPreview(false);
                        const list = getVoicesForLanguage(nextLang);
                        if (list.length > 0 && !list.some((v) => v.id === voiceId)) {
                          const curGender = resolveVoiceModel(voiceId).gender;
                          setVoiceId((list.find((v) => v.gender === curGender) ?? list[0]).id);
                        }
                      }}
                      className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2 text-xs"
                    >
                      <option value="en">English</option>
                      <option value="hi">Hindi</option>
                      <option value="ta">Tamil</option>
                    </select>
                    <select
                      aria-label="MCQ voice model"
                      value={voiceId}
                      onChange={(e) => {
                        setVoiceId(e.target.value);
                        setMissingOsPreview(false);
                        setPreviewHint(null);
                      }}
                      className="col-span-2 min-h-[34px] rounded-lg border border-slate-200 bg-white px-2 text-xs"
                    >
                      {getVoicesForLanguage(language).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="text-slate-600">Speed</span>
                    <input
                      type="range"
                      min={0.8}
                      max={1.3}
                      step={0.05}
                      value={speakingSpeed}
                      onChange={(e) => setSpeakingSpeed(Number(e.target.value))}
                      className="flex-1 accent-blue-600"
                    />
                    <span className="font-mono tabular-nums">{speakingSpeed.toFixed(1)}x</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (previewingVoice) {
                          stopBrowserSpeech();
                          setPreviewingVoice(false);
                          return;
                        }
                        setPreviewingVoice(true);
                        void previewVoiceSample({
                          voiceId,
                          speed: speakingSpeed,
                          onEnded: () => setPreviewingVoice(false),
                        }).then((r) => {
                          setMissingOsPreview(r.source === 'missing-os-voice');
                          setPreviewHint(
                            r.source === 'missing-os-voice'
                              ? `No matching ${r.missingGender === 'male' ? 'Male' : 'Female'} OS preview voice installed.`
                              : null,
                          );
                        });
                      }}
                      className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-200 bg-white text-blue-600"
                      title="Preview voice"
                    >
                      {previewingVoice ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                    </button>
                  </div>
                  {previewHint && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-amber-700">
                      <span>{previewHint}</span>
                      {missingOsPreview && (
                        <button
                          type="button"
                          disabled={loadingNeuralPreview}
                          onClick={() => {
                            setLoadingNeuralPreview(true);
                            void previewVoiceSample({
                              voiceId,
                              speed: speakingSpeed,
                              allowDownload: true,
                              onProgress: (ev) => setPreviewHint(ev.message),
                              onEnded: () => setPreviewingVoice(false),
                            })
                              .then(() => {
                                setMissingOsPreview(false);
                                setPreviewHint(null);
                              })
                              .finally(() => setLoadingNeuralPreview(false));
                          }}
                          className="underline font-semibold text-blue-700"
                        >
                          {loadingNeuralPreview ? 'Loading...' : 'Load & Play Neural Voice'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* Step 2: Review, Verify Missing Keys & Edit Individual MCQs */
            <div className="space-y-4">
              {unverifiedCount > 0 && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">
                      {unverifiedCount} question{unverifiedCount === 1 ? '' : 's'} missing or ambiguous answer key
                    </p>
                    <p className="mt-0.5">
                      ChalkCut never guesses answers. Select the verified correct option on each highlighted card before building.
                    </p>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-slate-700">
                  {items.length} Questions Ready · Theme: {MCQ_THEME_LIST.find((t) => t.id === themeId)?.name}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setItems((prev) => [
                      ...prev,
                      {
                        id: createId('mcq'),
                        question: `Question ${prev.length + 1}`,
                        options: ['Option A', 'Option B', 'Option C', 'Option D'],
                        correctOptionIndex: null,
                        answerStatus: 'missing',
                        timerSeconds: defaultTimerSec,
                        tickSound,
                        finalBeepSec,
                        voiceTimeWarning,
                        explanation: '',
                        shortcutOrTrick: '',
                        extraExamFact: '',
                        formulaOrStep: '',
                        subject: subjectOverride === 'auto' ? 'general' : subjectOverride,
                        stages: { ...stages },
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5 text-blue-600" />
                  <span>Add Question</span>
                </button>
              </div>

              <div className="space-y-3">
                {items.map((item, idx) => (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-4 space-y-3 ${
                      item.answerStatus !== 'verified'
                        ? 'border-amber-300 bg-amber-50/40'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">
                          Q{idx + 1}
                        </span>
                        {item.answerStatus === 'verified' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Verified Answer ({String.fromCharCode(65 + (item.correctOptionIndex ?? 0))})</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                            <HelpCircle className="h-3 w-3" />
                            <span>{item.answerStatus === 'ambiguous' ? 'Ambiguous Answer — Select One' : 'Missing Answer Key'}</span>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-xs">
                        <label className="flex items-center gap-1 text-[11px] text-slate-600">
                          <span>Timer</span>
                          <input
                            type="number"
                            min={3}
                            max={180}
                            value={item.timerSeconds}
                            onChange={(e) => {
                              const sec = Math.max(3, Number(e.target.value) || 10);
                              setItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, timerSeconds: sec } : it)),
                              );
                            }}
                            className="w-14 rounded border border-slate-200 px-1.5 py-0.5 font-mono text-xs"
                          />
                          <span>s</span>
                        </label>
                        {items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setItems((prev) => prev.filter((it) => it.id !== item.id))}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-200 text-red-600 hover:bg-red-50"
                            title="Delete question"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <textarea
                      rows={2}
                      value={item.question}
                      onChange={(e) => {
                        const val = e.target.value;
                        setItems((prev) =>
                          prev.map((it) => (it.id === item.id ? { ...it, question: val } : it)),
                        );
                      }}
                      className="w-full rounded-lg border border-slate-200 p-2 text-xs font-semibold text-slate-900"
                    />

                    {/* Options + Verified Answer Selector */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {item.options.map((opt, oIdx) => {
                        const isSelected = item.correctOptionIndex === oIdx;
                        const letter = String.fromCharCode(65 + oIdx);
                        return (
                          <div
                            key={oIdx}
                            className={`flex items-center gap-2 rounded-lg border p-1.5 ${
                              isSelected ? 'border-emerald-500 bg-emerald-50/70' : 'border-slate-200 bg-slate-50/40'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setItems((prev) =>
                                  prev.map((it) =>
                                    it.id === item.id
                                      ? { ...it, correctOptionIndex: oIdx, answerStatus: 'verified' }
                                      : it,
                                  ),
                                )
                              }
                              className={`h-7 w-7 shrink-0 rounded font-bold text-xs ${
                                isSelected
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-white border border-slate-300 text-slate-700 hover:border-blue-500'
                              }`}
                              title={`Mark Option ${letter} as Correct`}
                            >
                              {letter}
                            </button>
                            <input
                              type="text"
                              value={opt}
                              onChange={(e) => {
                                const txt = e.target.value;
                                setItems((prev) =>
                                  prev.map((it) =>
                                    it.id === item.id
                                      ? { ...it, options: it.options.map((o, j) => (j === oIdx ? txt : o)) }
                                      : it,
                                  ),
                                );
                              }}
                              className="flex-1 bg-transparent text-xs text-slate-900 focus:outline-none"
                            />
                          </div>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={item.explanation}
                        onChange={(e) => {
                          const val = e.target.value;
                          setItems((prev) =>
                            prev.map((it) => (it.id === item.id ? { ...it, explanation: val } : it)),
                          );
                        }}
                        placeholder="Explanation (optional, source-grounded)"
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={item.shortcutOrTrick || item.extraExamFact}
                        onChange={(e) => {
                          const val = e.target.value;
                          setItems((prev) =>
                            prev.map((it) => (it.id === item.id ? { ...it, shortcutOrTrick: val } : it)),
                          );
                        }}
                        placeholder="Shortcut / Memory Trick / Exam Fact (optional)"
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {statusMessage && (
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
              <div className="flex items-center justify-between font-semibold">
                <span>{statusMessage}</span>
                {progressPct > 0 && <span className="font-mono tabular-nums">{progressPct}%</span>}
              </div>
              {progressPct > 0 && (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-blue-200">
                  <div className="h-full bg-blue-600 transition-all" style={{ width: `${progressPct}%` }} />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          {step === 'input' ? (
            <>
              <p className="text-[11px] text-slate-500">
                100% deterministic countdown rendering &amp; offline local voice synthesis.
              </p>
              <button
                type="button"
                disabled={parsingBusy || !rawText.trim()}
                onClick={() => void handleParseOrGenerate()}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-blue-600 disabled:opacity-50"
              >
                <ListChecks className="h-4 w-4" />
                <span>{parsingBusy ? 'Processing MCQs...' : 'Review MCQs & Configure'}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={buildingAudio}
                onClick={() => setStep('input')}
                className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                Back to Input
              </button>
              <div className="flex flex-wrap items-center gap-2">
                {buildingAudio ? (
                  <button
                    type="button"
                    onClick={() => {
                      cancelRef.current = true;
                      setBuildingAudio(false);
                      setStatusMessage(null);
                    }}
                    className="min-h-[40px] rounded-lg border border-red-200 bg-red-50 px-4 text-xs font-semibold text-red-700"
                  >
                    Cancel Build
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleBuildMcqProject(true)}
                    className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Skip Voices (Timer SFX Only)
                  </button>
                )}
                <button
                  type="button"
                  disabled={buildingAudio}
                  onClick={() => void handleBuildMcqProject(false)}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-blue-600 disabled:opacity-50"
                >
                  <Mic className="h-4 w-4" />
                  <span>{buildingAudio ? 'Synthesizing Voices...' : 'Generate Voices & Build MCQ Video'}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
