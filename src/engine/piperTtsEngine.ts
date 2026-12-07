import { GoogleGenAI } from '@google/genai';
import * as piper from '@mintplex-labs/piper-tts-web';
import type { Progress, VoiceId } from '@mintplex-labs/piper-tts-web';
import {
  changeWavSpeakingSpeed,
  encodeFloat32ToWavBlob,
  synthesizeOfflineCadenceNarration,
} from './audioSynth';

export interface CuratedVoiceModel {
  id: VoiceId;
  label: string;
  language: string;
  languageCode: 'en-US' | 'en-GB' | 'ta-IN' | 'hi-IN';
  quality: 'low' | 'medium' | 'high';
  estimatedSizeMb: number;
  piperSupported: boolean;
  notes: string;
}

export const CURATED_VOICE_MODELS: CuratedVoiceModel[] = [
  {
    id: 'en_US-hfc_female-medium',
    label: 'HFC Female (US English)',
    language: 'English (US)',
    languageCode: 'en-US',
    quality: 'medium',
    estimatedSizeMb: 63,
    piperSupported: true,
    notes: 'Clear, natural educator voice stored locally in OPFS.',
  },
  {
    id: 'en_US-lessac-medium',
    label: 'Lessac (US English)',
    language: 'English (US)',
    languageCode: 'en-US',
    quality: 'medium',
    estimatedSizeMb: 63,
    piperSupported: true,
    notes: 'Balanced studio narration tone for explainers.',
  },
  {
    id: 'en_US-ryan-low',
    label: 'Ryan Compact (US English)',
    language: 'English (US)',
    languageCode: 'en-US',
    quality: 'low',
    estimatedSizeMb: 28,
    piperSupported: true,
    notes: 'Fastest download & lightweight inference for mobile.',
  },
  {
    id: 'en_GB-alba-medium',
    label: 'Alba (UK English)',
    language: 'English (UK)',
    languageCode: 'en-GB',
    quality: 'medium',
    estimatedSizeMb: 63,
    piperSupported: true,
    notes: 'Crisp British English articulation for classroom lessons.',
  },
  {
    id: 'hi_IN-pratham-medium',
    label: 'Hindi Voice Slot (ONNX Ready)',
    language: 'Hindi (हिन्दी)',
    languageCode: 'hi-IN',
    quality: 'medium',
    estimatedSizeMb: 65,
    piperSupported: false,
    notes: 'Architecture ready for custom Piper Hindi ONNX model hosting; supports browser SpeechSynthesis quick preview.',
  },
  {
    id: 'ta_IN-vits-medium',
    label: 'Tamil Voice Slot (ONNX Ready)',
    language: 'Tamil (தமிழ்)',
    languageCode: 'ta-IN',
    quality: 'medium',
    estimatedSizeMb: 65,
    piperSupported: false,
    notes: 'Architecture ready for custom Piper Tamil ONNX model hosting; supports browser SpeechSynthesis quick preview.',
  },
];

export interface TtsProgressEvent {
  phase: 'downloading' | 'synthesizing' | 'done';
  percent: number;
  message: string;
}

export async function listInstalledVoiceIds(): Promise<string[]> {
  try {
    const ids = await piper.stored();
    return Array.isArray(ids) ? ids.map(String) : [];
  } catch {
    return [];
  }
}

export async function downloadVoiceModel(
  voiceId: VoiceId,
  onProgress?: (event: TtsProgressEvent) => void,
): Promise<void> {
  onProgress?.({ phase: 'downloading', percent: 5, message: `Downloading ${voiceId} model to browser storage...` });
  await piper.download(voiceId, (prog: Progress) => {
    const pct = prog.total > 0 ? Math.min(99, Math.round((prog.loaded / prog.total) * 100)) : 25;
    onProgress?.({
      phase: 'downloading',
      percent: pct,
      message: `Downloading voice weights (${pct}%)...`,
    });
  });
  onProgress?.({ phase: 'done', percent: 100, message: 'Voice model installed in OPFS.' });
}

export async function removeVoiceModel(voiceId: VoiceId): Promise<void> {
  await piper.remove(voiceId);
}

export async function measureWavBlobDuration(blob: Blob): Promise<number> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<number>((resolve) => {
      const audio = new Audio();
      audio.preload = 'metadata';
      audio.onloadedmetadata = () => {
        resolve(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 3);
      };
      audio.onerror = () => resolve(3);
      audio.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function generatePiperNarration(
  text: string,
  voiceId: VoiceId,
  onProgress?: (event: TtsProgressEvent) => void,
  options?: {
    speakingSpeed?: number;
    cloudApiKey?: string;
    cloudVoiceName?: string;
  },
): Promise<{
  blob: Blob;
  duration: number;
  engine: 'piper-onnx' | 'synthesized-fallback' | 'gemini-cloud-tts';
  warning?: string;
}> {
  const cleanText = text.trim();
  if (!cleanText) {
    throw new Error('Enter narration text before generating audio.');
  }
  const speed = options?.speakingSpeed ?? 1;

  // Optional Cloud Documentary / Multilingual TTS (only when user explicitly provides an API key)
  if (options?.cloudApiKey?.trim()) {
    try {
      onProgress?.({ phase: 'synthesizing', percent: 25, message: 'Synthesizing cloud voiceover via Gemini TTS...' });
      const ai = new GoogleGenAI({ apiKey: options.cloudApiKey.trim() });
      const resp = await ai.models.generateContent({
        model: 'gemini-2.5-flash-preview-tts',
        contents: [{ parts: [{ text: cleanText }] }],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: options.cloudVoiceName || 'Kore',
              },
            },
          },
        },
      });
      const inline = resp.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
      if (inline?.data) {
        const binStr = atob(inline.data);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
        const sampleCount = Math.floor(bytes.length / 2);
        const samples = new Float32Array(sampleCount);
        const view = new DataView(bytes.buffer);
        for (let i = 0; i < sampleCount; i++) {
          samples[i] = view.getInt16(i * 2, true) / 32768;
        }
        const baseWav = encodeFloat32ToWavBlob(samples, 24000);
        const stretched = await changeWavSpeakingSpeed(baseWav, speed);
        const duration = await measureWavBlobDuration(stretched.blob);
        onProgress?.({ phase: 'done', percent: 100, message: 'Cloud narration audio ready.' });
        return {
          blob: stretched.blob,
          duration,
          engine: 'gemini-cloud-tts',
        };
      }
    } catch (cloudErr) {
      const reason = cloudErr instanceof Error ? cloudErr.message : 'Cloud TTS failed';
      // Fall through to local Piper TTS gracefully with a clear notice
      onProgress?.({ phase: 'synthesizing', percent: 10, message: `Cloud TTS unavailable (${reason}), falling back to local Piper...` });
    }
  }

  const voiceSpec = CURATED_VOICE_MODELS.find((v) => v.id === voiceId);
  if (voiceSpec && !voiceSpec.piperSupported) {
    const fallback = synthesizeOfflineCadenceNarration(cleanText);
    const stretched = await changeWavSpeakingSpeed(fallback.blob, speed);
    return {
      blob: stretched.blob,
      duration: stretched.duration,
      engine: 'synthesized-fallback',
      warning: `${voiceSpec.language} ONNX voice weights are not bundled on the default Hugging Face mirror yet. Generated a timed audio track placeholder so you can sync scenes, enter an optional Gemini API key for cloud HI/TA voices, or upload a recorded .wav/.mp3 narration.`,
    };
  }

  try {
    onProgress?.({ phase: 'synthesizing', percent: 15, message: 'Loading Piper ONNX Runtime Web...' });
    const rawWavBlob = await piper.predict(
      {
        text: cleanText,
        voiceId,
      },
      (prog: Progress) => {
        const pct = prog.total > 0 ? Math.min(95, Math.round((prog.loaded / prog.total) * 100)) : 50;
        onProgress?.({
          phase: prog.url.includes('inference') ? 'synthesizing' : 'downloading',
          percent: pct,
          message: prog.url.includes('inference')
            ? `Synthesizing neural speech locally (${pct}%)...`
            : `Fetching voice model (${pct}%)...`,
        });
      },
    );
    const stretched = await changeWavSpeakingSpeed(rawWavBlob, speed);
    const duration = await measureWavBlobDuration(stretched.blob);
    onProgress?.({ phase: 'done', percent: 100, message: 'Narration audio ready.' });
    return {
      blob: stretched.blob,
      duration,
      engine: 'piper-onnx',
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Unable to fetch Piper ONNX/WASM runtime';
    const fallback = synthesizeOfflineCadenceNarration(cleanText);
    const stretched = await changeWavSpeakingSpeed(fallback.blob, speed);
    return {
      blob: stretched.blob,
      duration: stretched.duration,
      engine: 'synthesized-fallback',
      warning: `Piper ONNX model could not load in this environment (${reason}). Generated a local timed WAV track so you can still test timeline sync & export. Install a Piper voice when online or upload your own voice recording.`,
    };
  }
}

export function previewWithBrowserSpeech(
  text: string,
  lang = 'en-US',
  onEnded?: () => void,
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onEnded?.();
    return false;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = lang;
  utterance.rate = 1;
  if (onEnded) {
    utterance.onend = onEnded;
    utterance.onerror = onEnded;
  }
  window.speechSynthesis.speak(utterance);
  return true;
}

export function stopBrowserSpeech(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}
