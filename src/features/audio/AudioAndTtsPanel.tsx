import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  HardDrive,
  Mic,
  Music,
  Play,
  Plus,
  RefreshCw,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  CURATED_VOICE_MODELS,
  downloadVoiceModel,
  generatePiperNarration,
  getVoicesForLanguage,
  listInstalledVoiceIds,
  previewVoiceSample,
  removeVoiceModel,
  stopBrowserSpeech,
  type TtsProgressEvent,
} from '../../engine/piperTtsEngine';
import {
  KOKORO_VOICES,
  previewKokoroVoice,
  resolveKokoroVoice,
  stopKokoroPreviewAudio,
  synthesizeWithKokoro,
} from '../../engine/kokoroTtsEngine';
import { BUILT_IN_AUDIO_PRESETS, synthesizePresetAudio } from '../../engine/audioSynth';
import { useActiveProject, useEditorStore } from '../../store/useEditorStore';
import { framesToSeconds } from '../../engine/timelineMath';
import type { TtsTimedSegment } from '../../types/project';
import { ConfirmActionButton } from '../../components/ConfirmActionButton';
import { VoiceEnhancerStudio } from './VoiceEnhancerStudio';

export const AudioAndTtsPanel: React.FC = () => {
  const project = useActiveProject();
  const activeSceneId = useEditorStore((s) => s.activeSceneId);
  const currentFrame = useEditorStore((s) => s.currentFrame);
  const editorMode = useEditorStore((s) => s.editorMode);
  const saveGeneratedAudioAsset = useEditorStore((s) => s.saveGeneratedAudioAsset);
  const addAssetAsClip = useEditorStore((s) => s.addAssetAsClip);
  const updateClip = useEditorStore((s) => s.updateClip);
  const pushToast = useEditorStore((s) => s.pushToast);

  const [subTab, setSubTab] = useState<'tts' | 'enhance' | 'voices' | 'library'>('tts');
  const [ttsProvider, setTtsProvider] = useState<'kokoro' | 'piper'>('kokoro');
  const [kokoroVoiceId, setKokoroVoiceId] = useState<string>(KOKORO_VOICES[0].id);
  const [kokoroSpeed, setKokoroSpeed] = useState<number>(1.0);
  const [narrationText, setNarrationText] = useState(
    'Welcome to this lesson. Today we explore how every visual step connects together clearly.',
  );
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>(CURATED_VOICE_MODELS[0].id);
  const [autoPreviewOnSelect, setAutoPreviewOnSelect] = useState<boolean>(true);
  const [previewPlaying, setPreviewPlaying] = useState<boolean>(false);
  const [missingOsPreviewVoice, setMissingOsPreviewVoice] = useState<boolean>(false);
  const [loadingNeuralPreview, setLoadingNeuralPreview] = useState<boolean>(false);
  const [installedVoices, setInstalledVoices] = useState<string[]>([]);
  const [progressEvent, setProgressEvent] = useState<TtsProgressEvent | null>(null);
  const [busyVoiceId, setBusyVoiceId] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [generatedAudio, setGeneratedAudio] = useState<{
    blob: Blob;
    url: string;
    duration: number;
    engine: 'piper-onnx' | 'synthesized-fallback' | 'gemini-cloud-tts' | 'kokoro-onnx' | 'human-recording';
    text: string;
    voiceId: string;
    segments?: TtsTimedSegment[];
  } | null>(null);

  const generatedUrlRef = useRef<string | null>(null);

  useEffect(() => {
    void listInstalledVoiceIds().then(setInstalledVoices);
    return () => {
      stopBrowserSpeech();
      stopKokoroPreviewAudio();
      if (generatedUrlRef.current) {
        URL.revokeObjectURL(generatedUrlRef.current);
      }
    };
  }, []);

  const handleInstallVoice = async (voiceId: string) => {
    setBusyVoiceId(voiceId);
    setWarning(null);
    try {
      await downloadVoiceModel(voiceId, setProgressEvent);
      const updated = await listInstalledVoiceIds();
      setInstalledVoices(updated);
      pushToast('success', `Voice model "${voiceId}" installed locally in OPFS.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to download voice model.';
      setWarning(msg);
      pushToast('error', msg);
    } finally {
      setBusyVoiceId(null);
      setProgressEvent(null);
    }
  };

  const handleRemoveVoice = async (voiceId: string) => {
    setBusyVoiceId(voiceId);
    try {
      await removeVoiceModel(voiceId);
      const updated = await listInstalledVoiceIds();
      setInstalledVoices(updated);
      pushToast('info', `Removed voice model "${voiceId}" from local storage.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to remove voice model.');
    } finally {
      setBusyVoiceId(null);
    }
  };

  const handleGenerateNarration = async () => {
    if (!narrationText.trim()) {
      setWarning('Please type narration text first.');
      return;
    }
    setGenerating(true);
    setWarning(null);
    try {
      if (ttsProvider === 'kokoro') {
        const result = await synthesizeWithKokoro(narrationText, {
          voiceId: kokoroVoiceId,
          speed: kokoroSpeed,
          onProgress: (ev) =>
            setProgressEvent({
              phase: ev.phase === 'initializing' ? 'synthesizing' : ev.phase,
              message: ev.message,
              percent: ev.percent,
            }),
        });
        if (generatedUrlRef.current) URL.revokeObjectURL(generatedUrlRef.current);
        const url = URL.createObjectURL(result.blob);
        generatedUrlRef.current = url;
        setGeneratedAudio({
          blob: result.blob,
          url,
          duration: result.duration,
          engine: 'kokoro-onnx',
          text: narrationText.trim(),
          voiceId: kokoroVoiceId,
          segments: result.segments,
        });
        pushToast('success', `Generated ${result.duration.toFixed(1)}s Kokoro-82M HD audio (${result.device.toUpperCase()}).`);
        return;
      }

      const result = await generatePiperNarration(narrationText, selectedVoiceId, setProgressEvent);
      if (generatedUrlRef.current) URL.revokeObjectURL(generatedUrlRef.current);
      const url = URL.createObjectURL(result.blob);
      generatedUrlRef.current = url;

      setGeneratedAudio({
        blob: result.blob,
        url,
        duration: result.duration,
        engine: result.engine,
        text: narrationText.trim(),
        voiceId: selectedVoiceId,
        segments: result.segments,
      });

      if (result.warning) {
        setWarning(result.warning);
      } else {
        pushToast('success', `Generated ${result.duration.toFixed(1)}s local narration audio.`);
      }
      const updated = await listInstalledVoiceIds();
      setInstalledVoices(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Speech generation failed.';
      setWarning(msg);
      pushToast('error', msg);
    } finally {
      setGenerating(false);
      setProgressEvent(null);
    }
  };

  const handleAddNarrationToTimeline = async () => {
    if (!generatedAudio || !project) return;
    const shortTitle = generatedAudio.text.slice(0, 26).replace(/\s+/g, ' ');
    const asset = await saveGeneratedAudioAsset(
      generatedAudio.blob,
      `Narration: ${shortTitle}`,
      'narration',
      generatedAudio.duration,
    );
    const activeScene = project.scenes.find((s) => s.id === activeSceneId);
    const startTime =
      editorMode === 'timeline'
        ? framesToSeconds(currentFrame, project.settings.fps)
        : (activeScene?.startTime ?? 0);

    addAssetAsClip(asset, { trackId: 'A1', startTime });
    // Attach TTS metadata so user knows what script generated the clip
    const newestClip = useEditorStore.getState().selectedClipIds[0];
    if (newestClip) {
      updateClip(
        newestClip,
        {
          ttsMeta: {
            text: generatedAudio.text,
            voiceId: generatedAudio.voiceId,
            engine: generatedAudio.engine,
            generatedAt: Date.now(),
            segments: generatedAudio.segments,
          },
        },
        false,
      );
    }
  };

  const handleDownloadGeneratedWav = () => {
    if (!generatedAudio) return;
    const a = document.createElement('a');
    a.href = generatedAudio.url;
    a.download = `narration-${Date.now()}.wav`;
    a.click();
  };

  const handleAddBuiltInAudio = async (presetId: (typeof BUILT_IN_AUDIO_PRESETS)[number]['id']) => {
    const preset = BUILT_IN_AUDIO_PRESETS.find((p) => p.id === presetId);
    if (!preset || !project) return;
    const { blob, duration } = synthesizePresetAudio(presetId);
    const asset = await saveGeneratedAudioAsset(blob, preset.name, preset.category, duration);
    const activeScene = project.scenes.find((s) => s.id === activeSceneId);
    const startTime =
      editorMode === 'timeline'
        ? framesToSeconds(currentFrame, project.settings.fps)
        : (activeScene?.startTime ?? 0);
    addAssetAsClip(asset, {
      trackId: preset.category === 'music' ? 'A2' : 'A3',
      startTime,
    });
  };

  const selectedVoiceSpec = CURATED_VOICE_MODELS.find((v) => v.id === selectedVoiceId);

  return (
    <div className="flex h-full flex-col space-y-3">
      {/* Sub-navigation */}
      <div className="grid grid-cols-4 gap-1 rounded-lg bg-slate-100 p-1">
        {(
          [
            ['tts', 'TTS'],
            ['enhance', 'Enhance'],
            ['voices', 'Voices'],
            ['library', 'SFX'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setSubTab(k)}
            className={`min-h-[34px] rounded-md text-xs font-semibold transition-colors ${
              subTab === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* VOICE ENHANCER TAB */}
      {subTab === 'enhance' && <VoiceEnhancerStudio />}

      {/* TTS TAB (Kokoro-82M Free HD OR Local Piper / Indic-Tiny) */}
      {subTab === 'tts' && (
        <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setTtsProvider('kokoro')}
              className={`min-h-[32px] rounded-md text-[11px] font-bold transition ${
                ttsProvider === 'kokoro' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
              }`}
            >
              Kokoro-82M (Free HD)
            </button>
            <button
              type="button"
              onClick={() => setTtsProvider('piper')}
              className={`min-h-[32px] rounded-md text-[11px] font-bold transition ${
                ttsProvider === 'piper' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Piper / Tamil Indic
            </button>
          </div>

          {ttsProvider === 'kokoro' ? (() => {
            const kVoice = resolveKokoroVoice(kokoroVoiceId);
            return (
              <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-emerald-950">Kokoro-82M · 100% Free Local</span>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                    No Key · No Card
                  </span>
                </div>
                <select
                  aria-label="Kokoro HD Voice"
                  value={kokoroVoiceId}
                  onChange={(e) => setKokoroVoiceId(e.target.value)}
                  className="w-full min-h-[38px] rounded-lg border border-emerald-200 bg-white px-2.5 text-xs text-slate-900"
                >
                  <optgroup label="US English (Female)">
                    {KOKORO_VOICES.filter((v) => v.accent === 'US' && v.gender === 'female').map((v) => (
                      <option key={v.id} value={v.id}>{v.label}</option>
                    ))}
                  </optgroup>
                  <optgroup label="US English (Male)">
                    {KOKORO_VOICES.filter((v) => v.accent === 'US' && v.gender === 'male').map((v) => (
                      <option key={v.id} value={v.id}>{v.label}</option>
                    ))}
                  </optgroup>
                  <optgroup label="UK English (Male & Female)">
                    {KOKORO_VOICES.filter((v) => v.accent === 'UK').map((v) => (
                      <option key={v.id} value={v.id}>{v.label}</option>
                    ))}
                  </optgroup>
                </select>
                <label className="block text-[10px] font-semibold text-slate-700">
                  Pace: <span className="font-mono">{kokoroSpeed.toFixed(2)}×</span>
                  <input
                    type="range" min={0.7} max={1.5} step={0.05}
                    value={kokoroSpeed}
                    onChange={(e) => setKokoroSpeed(Number(e.target.value))}
                    className="mt-1 w-full accent-emerald-600"
                  />
                </label>
                <p className="text-[10px] text-emerald-900/80 leading-snug">
                  {kVoice.notes} First run caches ~86 MB locally (WebGPU auto, WASM fallback). For <strong>Tamil / Hindi</strong> offline switch to <strong>Piper / Tamil Indic</strong>, or use our free Colab <strong>IndicF5</strong> notebook for voice cloning.
                </p>
              </div>
            );
          })() : (
          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="tts-voice-select" className="block text-xs font-semibold text-slate-700">
                Local Neural Voice Model ({CURATED_VOICE_MODELS.length})
              </label>
              <label className="inline-flex items-center gap-1 text-[10px] text-slate-500 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPreviewOnSelect}
                  onChange={(e) => setAutoPreviewOnSelect(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>Preview on select</span>
              </label>
            </div>
            <select
              id="tts-voice-select"
              value={selectedVoiceId}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedVoiceId(nextId);
                setMissingOsPreviewVoice(false);
                if (autoPreviewOnSelect) {
                  setPreviewPlaying(true);
                  void previewVoiceSample({
                    voiceId: nextId,
                    onEnded: () => setPreviewPlaying(false),
                  }).then((res) => {
                    if (res.source === 'missing-os-voice') {
                      setMissingOsPreviewVoice(true);
                      setWarning(
                        `${res.label}: Browser OS has no matching ${res.missingGender === 'male' ? 'Male' : 'Female'} preview voice. Use "Load & Play Neural Voice" below or click Generate Speech.`,
                      );
                    } else {
                      setMissingOsPreviewVoice(false);
                      setWarning(null);
                    }
                  });
                }
              }}
              className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900"
            >
              {(
                [
                  ['en', 'English (US / UK / IN · Male & Female)'],
                  ['hi', 'Hindi · हिन्दी (Male & Female)'],
                  ['ta', 'Tamil · தமிழ் (Male & Female)'],
                ] as const
              ).map(([grp, grpLabel]) => (
                <optgroup key={grp} label={grpLabel}>
                  {getVoicesForLanguage(grp).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label} {installedVoices.includes(v.id) ? '(Installed)' : `(~${v.estimatedSizeMb} MB)`}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {selectedVoiceSpec && (
              <p className="mt-1 text-[11px] text-slate-500">{selectedVoiceSpec.notes}</p>
            )}
          </div>
          )}

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="tts-narration-input" className="block text-xs font-semibold text-slate-700">
                Narration Script
              </label>
              <div className="flex items-center gap-1.5">
                {narrationText.trim() && (
                  <ConfirmActionButton
                    label="Clear"
                    confirmLabel="Clear?"
                    onConfirm={() => setNarrationText('')}
                  />
                )}
                {generatedAudio && (
                  <ConfirmActionButton
                    label="Clear Audio"
                    confirmLabel="Remove?"
                    onConfirm={() => {
                      if (generatedUrlRef.current) {
                        URL.revokeObjectURL(generatedUrlRef.current);
                        generatedUrlRef.current = null;
                      }
                      setGeneratedAudio(null);
                    }}
                  />
                )}
              </div>
            </div>
            <textarea
              id="tts-narration-input"
              rows={4}
              value={narrationText}
              onChange={(e) => setNarrationText(e.target.value)}
              placeholder="Enter educational narration text..."
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerateNarration()}
              className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {generating ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Mic className="h-3.5 w-3.5" />}
              <span>{generatedAudio ? 'Regenerate WAV' : 'Generate Speech'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPreviewPlaying(true);
                setMissingOsPreviewVoice(false);
                if (ttsProvider === 'kokoro') {
                  void previewKokoroVoice({
                    voiceId: kokoroVoiceId,
                    speed: kokoroSpeed,
                    customText: narrationText.slice(0, 140),
                    onProgress: (ev) =>
                      setProgressEvent({
                        phase: ev.phase === 'initializing' ? 'synthesizing' : ev.phase,
                        message: ev.message,
                        percent: ev.percent,
                      }),
                    onEnded: () => {
                      setPreviewPlaying(false);
                      setProgressEvent(null);
                    },
                  }).catch((err) => {
                    setPreviewPlaying(false);
                    setProgressEvent(null);
                    setWarning(err instanceof Error ? err.message : 'Kokoro preview failed.');
                  });
                  return;
                }
                void previewVoiceSample({
                  voiceId: selectedVoiceId,
                  customText: narrationText,
                  onEnded: () => setPreviewPlaying(false),
                }).then((res) => {
                  if (res.source === 'missing-os-voice') {
                    setMissingOsPreviewVoice(true);
                    setWarning(
                      `${res.label}: Browser OS has no matching ${res.missingGender === 'male' ? 'Male' : 'Female'} preview voice. Use "Load & Play Neural Voice" below or click Generate Speech.`,
                    );
                  } else {
                    setMissingOsPreviewVoice(false);
                    setWarning(null);
                  }
                });
              }}
              title="Preview voice (uses neural ONNX if cached, or OS SpeechSynthesis)"
              aria-label="Preview voice"
              className={`inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg border ${
                previewPlaying
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Play className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                stopBrowserSpeech();
                stopKokoroPreviewAudio();
                setPreviewPlaying(false);
              }}
              title="Stop voice preview"
              aria-label="Stop browser voice preview"
              className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            >
              <Square className="h-3.5 w-3.5" />
            </button>
          </div>

          {progressEvent && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-2.5 text-xs text-blue-900">
              <div className="flex items-center justify-between font-medium">
                <span>{progressEvent.message}</span>
                <span className="font-mono tabular-nums">{progressEvent.percent}%</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-blue-200">
                <div
                  className="h-full bg-blue-600 transition-all"
                  style={{ width: `${progressEvent.percent}%` }}
                />
              </div>
            </div>
          )}

          {warning && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900 leading-relaxed space-y-1.5">
              <p>{warning}</p>
              {missingOsPreviewVoice && (
                <button
                  type="button"
                  disabled={loadingNeuralPreview}
                  onClick={() => {
                    setLoadingNeuralPreview(true);
                    setPreviewPlaying(true);
                    void previewVoiceSample({
                      voiceId: selectedVoiceId,
                      customText: narrationText,
                      allowDownload: true,
                      onProgress: setProgressEvent,
                      onEnded: () => setPreviewPlaying(false),
                    })
                      .then(() => {
                        setMissingOsPreviewVoice(false);
                        setWarning(null);
                        return listInstalledVoiceIds().then(setInstalledVoices);
                      })
                      .catch((err) => {
                        setPreviewPlaying(false);
                        setWarning(err instanceof Error ? err.message : 'Unable to download neural voice.');
                      })
                      .finally(() => {
                        setLoadingNeuralPreview(false);
                        setProgressEvent(null);
                      });
                  }}
                  className="font-semibold underline text-blue-700 hover:text-blue-900 disabled:opacity-50"
                >
                  {loadingNeuralPreview ? 'Downloading neural voice...' : 'Load & Play Neural Voice'}
                </button>
              )}
            </div>
          )}

          {generatedAudio && (
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-900">Generated Narration WAV</span>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {generatedAudio.duration.toFixed(1)}s
                </span>
              </div>
              <audio src={generatedAudio.url} controls className="w-full h-9" />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleAddNarrationToTimeline()}
                  className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-blue-600 transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add to Track A1</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadGeneratedWav}
                  aria-label="Download generated narration WAV"
                  title="Download .wav file"
                  className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                >
                  <Download className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VOICE MODEL MANAGER TAB */}
      {subTab === 'voices' && (
        <div className="flex-1 overflow-y-auto space-y-2.5 pr-0.5">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600 leading-relaxed">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
              <HardDrive className="h-3.5 w-3.5 text-blue-600" />
              <span>Local ONNX Voice Cache (OPFS)</span>
            </div>
            <p className="mt-1">
              Voice models download only when you click Install (~60–73 MB each) and stay cached
              locally in your browser for offline speech synthesis.
            </p>
          </div>

          {CURATED_VOICE_MODELS.map((voice) => {
            const isInstalled = installedVoices.includes(voice.id);
            const isBusy = busyVoiceId === voice.id;
            return (
              <div key={voice.id} className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900">{voice.label}</p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {voice.language} · {voice.quality} · ~{voice.estimatedSizeMb} MB
                    </p>
                  </div>
                  {voice.piperSupported ? (
                    isInstalled ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRemoveVoice(voice.id)}
                        aria-label={`Remove ${voice.label}`}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-slate-200 px-2 text-[11px] font-medium text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Remove</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleInstallVoice(voice.id)}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-md bg-blue-600 px-2.5 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        <Download className="h-3 w-3" />
                        <span>{isBusy ? 'Installing...' : 'Install'}</span>
                      </button>
                    )
                  ) : (
                    <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                      Model Ready
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-slate-500">{voice.notes}</p>
              </div>
            );
          })}
        </div>
      )}

      {/* BUILT-IN ROYALTY-FREE PROCEDURAL SFX & BACKGROUND MUSIC */}
      {subTab === 'library' && (
        <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
          <p className="text-[11px] text-slate-500">
            Instant local WAV audio synthesized in your browser—ready for A2 (Music) and A3 (SFX) tracks.
          </p>
          {BUILT_IN_AUDIO_PRESETS.map((preset) => (
            <div
              key={preset.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-2.5"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  {preset.category === 'music' ? (
                    <Music className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                  )}
                  <p className="truncate text-xs font-bold text-slate-900">{preset.name}</p>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                  {preset.category === 'music' ? 'Track A2 · Loopable' : 'Track A3 · SFX'} ·{' '}
                  {preset.duration.toFixed(1)}s
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleAddBuiltInAudio(preset.id)}
                className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-md bg-slate-900 px-2.5 text-[11px] font-semibold text-white hover:bg-blue-600 transition-colors"
              >
                <Plus className="h-3 w-3" />
                <span>Add</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
