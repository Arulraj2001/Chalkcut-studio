import React, { useEffect, useRef, useState } from 'react';
import { Download, Loader2, Plus, Sparkles, Upload } from 'lucide-react';
import { encodeFloat32ToWavBlob } from '../../engine/audioSynth';
import {
  enhanceSpeechAudioPcm,
  type AudioEnhancementPreset,
  type AudioEnhancementReport,
} from '../../engine/audioEnhancer';
import { decodeAudioFileToMonoPcm } from '../../engine/voiceSyncEngine';
import { ConfirmActionButton } from '../../components/ConfirmActionButton';
import { useEditorStore } from '../../store/useEditorStore';

export const VoiceEnhancerStudio: React.FC = () => {
  const saveGeneratedAudioAsset = useEditorStore((s) => s.saveGeneratedAudioAsset);
  const addAssetAsClip = useEditorStore((s) => s.addAssetAsClip);
  const pushToast = useEditorStore((s) => s.pushToast);

  const [fileName, setFileName] = useState('');
  const [rawSamples, setRawSamples] = useState<Float32Array | null>(null);
  const [sampleRate, setSampleRate] = useState(24000);
  const [rawUrl, setRawUrl] = useState<string | null>(null);
  const [enhancedUrl, setEnhancedUrl] = useState<string | null>(null);
  const [enhancedBlob, setEnhancedBlob] = useState<Blob | null>(null);
  const [enhancedDuration, setEnhancedDuration] = useState(0);
  const [preset, setPreset] = useState<AudioEnhancementPreset>('studio-auto');
  const [strengthPct, setStrengthPct] = useState(85);
  const [report, setReport] = useState<AudioEnhancementReport | null>(null);
  const [busy, setBusy] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const urlsRef = useRef<string[]>([]);

  useEffect(() => {
    return () => {
      urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const clearAll = () => {
    urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    urlsRef.current = [];
    setFileName('');
    setRawSamples(null);
    setRawUrl(null);
    setEnhancedUrl(null);
    setEnhancedBlob(null);
    setReport(null);
    setEnhancedDuration(0);
  };

  const runEnhance = async (samples: Float32Array, sr: number, p: AudioEnhancementPreset, strPct: number) => {
    setBusy(true);
    await new Promise((r) => setTimeout(r, 15));
    try {
      const res = enhanceSpeechAudioPcm(samples, sr, { preset: p, strength: strPct / 100 });
      const blob = encodeFloat32ToWavBlob(res.samples, sr);
      const url = URL.createObjectURL(blob);
      urlsRef.current.push(url);
      setEnhancedBlob(blob);
      setEnhancedUrl(url);
      setEnhancedDuration(res.samples.length / sr);
      setReport(res.report);
    } finally {
      setBusy(false);
    }
  };

  const handleFile = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    try {
      const decoded = await decodeAudioFileToMonoPcm(file, 24000);
      const rawWav = encodeFloat32ToWavBlob(decoded.samples, decoded.sampleRate);
      const rUrl = URL.createObjectURL(rawWav);
      urlsRef.current.push(rUrl);
      setFileName(file.name);
      setRawSamples(decoded.samples);
      setSampleRate(decoded.sampleRate);
      setRawUrl(rUrl);
      await runEnhance(decoded.samples, decoded.sampleRate, preset, strengthPct);
      pushToast('success', `Enhanced "${file.name}" locally.`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to decode audio.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddToTimeline = async () => {
    if (!enhancedBlob) return;
    const label = `${fileName.replace(/\.[^.]+$/, '') || 'Voice'} (Enhanced)`;
    const asset = await saveGeneratedAudioAsset(enhancedBlob, label, 'narration', enhancedDuration);
    addAssetAsClip(asset, { trackId: 'A1' });
    pushToast('success', `Added "${label}" to track A1.`);
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 space-y-1">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 font-bold text-indigo-950">
            <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
            Studio Voice Enhancer
          </span>
          {rawSamples && (
            <ConfirmActionButton label="Reset" confirmLabel="Clear?" icon="reset" onConfirm={clearAll} />
          )}
        </div>
        <p className="text-[11px] text-indigo-900/80 leading-relaxed">
          Adaptive STFT Wiener noise suppression, gentle room dereverb, clarity EQ, leveling compression &amp; -15.5 dBFS loudness boost — 100% private &amp; offline.
        </p>
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-3 font-semibold text-white hover:bg-indigo-600 disabled:opacity-50"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
        <span>{rawSamples ? `Replace (${fileName.slice(0, 18)})` : 'Upload Audio to Enhance'}</span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="audio/*,.m4a,.mp3,.wav,.aac,.ogg,.webm"
        onChange={(e) => {
          void handleFile(e.target.files?.[0] ?? null);
          e.target.value = '';
        }}
        className="hidden"
      />

      <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
        <label className="block space-y-1">
          <span className="font-semibold text-slate-700">Enhancement Profile</span>
          <select
            value={preset}
            onChange={(e) => {
              const p = e.target.value as AudioEnhancementPreset;
              setPreset(p);
              if (rawSamples) void runEnhance(rawSamples, sampleRate, p, strengthPct);
            }}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium"
          >
            <option value="studio-auto">Studio Auto (Noise + Echo + Master)</option>
            <option value="deep-clean">Deep Clean (Heavy Fan / Street Noise)</option>
            <option value="light-warm">Light Warm (Gentle Polish Only)</option>
            <option value="off">Off (Bypass / Original)</option>
          </select>
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between font-semibold text-slate-700">
            <span>Strength (Wet / Dry)</span>
            <span className="font-mono">{strengthPct}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={strengthPct}
            onChange={(e) => setStrengthPct(Number(e.target.value))}
            onMouseUp={() => {
              if (rawSamples) void runEnhance(rawSamples, sampleRate, preset, strengthPct);
            }}
            onTouchEnd={() => {
              if (rawSamples) void runEnhance(rawSamples, sampleRate, preset, strengthPct);
            }}
            className="w-full accent-indigo-600"
          />
        </label>
      </div>

      {report && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 space-y-1 text-[11px] text-emerald-900 tabular-nums">
          <div className="font-bold">Enhancement Report</div>
          <div>
            Noise floor reduced: <strong>-{report.noiseReductionDb.toFixed(1)} dB</strong>
          </div>
          <div>
            Loudness: {report.meanBeforeDb} dB → <strong>{report.meanAfterDb} dB</strong> (Peak {report.maxAfterDb} dB)
          </div>
        </div>
      )}

      {rawUrl && enhancedUrl && (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">A — Original Raw</p>
            <audio src={rawUrl} controls className="w-full h-8" />
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-700 mb-1">B — Studio Enhanced</p>
            <audio src={enhancedUrl} controls className="w-full h-8" />
          </div>
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => void handleAddToTimeline()}
              className="flex-1 min-h-[36px] inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-700 px-2.5 font-semibold text-white hover:bg-emerald-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add to A1</span>
            </button>
            <a
              href={enhancedUrl}
              download={`${fileName.replace(/\.[^.]+$/, '') || 'audio'}_enhanced.wav`}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>WAV</span>
            </a>
          </div>
        </div>
      )}
    </div>
  );
};
