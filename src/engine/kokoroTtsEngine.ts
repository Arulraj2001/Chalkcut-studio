import { encodeFloat32ToWavBlob } from './audioSynth';
import { getMasteringProfileForVoice, masterNarrationPcm } from './voiceMasteringDsp';
import type { TtsTimedSegment } from '../types/project';

/**
 * Kokoro-82M (Apache 2.0, StyleTTS 2 architecture) running 100% free in the browser
 * via `kokoro-js` + ONNX Runtime Web (WebGPU auto-acceleration with q8 WASM fallback).
 * Zero API keys, zero credit cards, zero server cost, works offline after first download.
 */

export type KokoroVoiceId =
  | 'af_heart'
  | 'af_bella'
  | 'af_aoede'
  | 'af_nova'
  | 'af_nicole'
  | 'am_michael'
  | 'am_adam'
  | 'am_fenrir'
  | 'am_puck'
  | 'bf_emma'
  | 'bm_george'
  | 'bm_daniel';

export interface KokoroVoiceOption {
  id: KokoroVoiceId;
  label: string;
  gender: 'female' | 'male';
  accent: 'US' | 'UK';
  grade: string;
  sampleSentence: string;
  notes: string;
}

export const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';

export const KOKORO_VOICES: KokoroVoiceOption[] = [
  {
    id: 'af_heart',
    label: 'Heart · US Expressive (Female · Grade A)',
    gender: 'female',
    accent: 'US',
    grade: 'A',
    sampleSentence: 'Welcome to ChalkCut Studio! Today we break down this concept clearly step by step.',
    notes: 'Highest-rated Kokoro voice — warm, natural, teacher-ready pacing.',
  },
  {
    id: 'af_bella',
    label: 'Bella · US Warm (Female · Grade A-)',
    gender: 'female',
    accent: 'US',
    grade: 'A-',
    sampleSentence: 'Let us walk through this worked example together carefully.',
    notes: 'Friendly, articulate American female educator voice.',
  },
  {
    id: 'af_aoede',
    label: 'Aoede · US Clear Studio (Female)',
    gender: 'female',
    accent: 'US',
    grade: 'B+',
    sampleSentence: 'Notice how each step flows logically into the final result.',
    notes: 'Balanced studio narration tone ideal for explainers.',
  },
  {
    id: 'af_nova',
    label: 'Nova · US Bright (Female)',
    gender: 'female',
    accent: 'US',
    grade: 'B+',
    sampleSentence: 'Here is a quick shortcut that saves precious time in exams.',
    notes: 'Energetic, crisp delivery great for Shorts & rapid revision.',
  },
  {
    id: 'af_nicole',
    label: 'Nicole · US Calm (Female)',
    gender: 'female',
    accent: 'US',
    grade: 'B',
    sampleSentence: 'Pause and reflect on the difference between both statements.',
    notes: 'Soft, calm tone suited for deep conceptual study.',
  },
  {
    id: 'am_michael',
    label: 'Michael · US Instructor (Male)',
    gender: 'male',
    accent: 'US',
    grade: 'B+',
    sampleSentence: 'Welcome back to class! Focus carefully on this highlighted formula.',
    notes: 'Steady, authoritative male teacher voice.',
  },
  {
    id: 'am_fenrir',
    label: 'Fenrir · US Dynamic (Male)',
    gender: 'male',
    accent: 'US',
    grade: 'B+',
    sampleSentence: 'This single rule appears in almost every exam shift.',
    notes: 'Engaging, energetic male narrator for lecture hooks.',
  },
  {
    id: 'am_adam',
    label: 'Adam · US Classic (Male)',
    gender: 'male',
    accent: 'US',
    grade: 'B',
    sampleSentence: 'Let us compare both methods side by side before solving.',
    notes: 'Clean neutral male narration tone.',
  },
  {
    id: 'am_puck',
    label: 'Puck · US Conversational (Male)',
    gender: 'male',
    accent: 'US',
    grade: 'B+',
    sampleSentence: 'Ready to test your understanding with a practice question?',
    notes: 'Lively conversational tone great for quizzes and intros.',
  },
  {
    id: 'bf_emma',
    label: 'Emma · UK Academic (Female)',
    gender: 'female',
    accent: 'UK',
    grade: 'B-',
    sampleSentence: 'Hello learners! Here is a structured overview of today’s topic.',
    notes: 'Crisp British English classroom articulation.',
  },
  {
    id: 'bm_george',
    label: 'George · UK Documentary (Male)',
    gender: 'male',
    accent: 'UK',
    grade: 'B',
    sampleSentence: 'In this section, we trace the historical evolution in detail.',
    notes: 'Warm British male documentary narrator.',
  },
  {
    id: 'bm_daniel',
    label: 'Daniel · UK Lecture (Male)',
    gender: 'male',
    accent: 'UK',
    grade: 'B',
    sampleSentence: 'Keep these three core formulas locked in for revision.',
    notes: 'Measured British academic delivery.',
  },
];

export interface KokoroProgressEvent {
  phase: 'downloading' | 'initializing' | 'synthesizing' | 'done';
  percent: number;
  message: string;
}

export function resolveKokoroVoice(voiceId: string): KokoroVoiceOption {
  return KOKORO_VOICES.find((v) => v.id === voiceId) ?? KOKORO_VOICES[0];
}

export function splitKokoroChunks(text: string, maxChars = 320): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];
  const sentences = clean.split(/(?<=[.!?।])\s+/);
  const out: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if (buf && `${buf} ${s}`.length > maxChars) {
      out.push(buf.trim());
      buf = s;
    } else {
      buf = buf ? `${buf} ${s}` : s;
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

function buildProportionalSegments(text: string, durationSec: number, offsetSec = 0): TtsTimedSegment[] {
  const clauses = text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?।;,:])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (clauses.length === 0) return [];
  const weights = clauses.map((c) => Math.max(6, c.length));
  const total = weights.reduce((a, b) => a + b, 0);
  let cursor = offsetSec;
  return clauses.map((clause, i) => {
    const share = (weights[i] / total) * durationSec;
    const startOffsetSec = Number(cursor.toFixed(3));
    const endOffsetSec = Number(
      (i === clauses.length - 1 ? offsetSec + durationSec : Math.max(startOffsetSec + 0.15, cursor + share)).toFixed(3),
    );
    cursor += share;
    return { text: clause, startOffsetSec, endOffsetSec };
  });
}

let cachedKokoroInstance: {
  generate: (text: string, opts?: { voice?: KokoroVoiceId; speed?: number }) => Promise<{ audio: Float32Array; sampling_rate: number }>;
} | null = null;
let cachedDevice: 'webgpu' | 'wasm' = 'wasm';
let activeKokoroPreviewAudio: HTMLAudioElement | null = null;

export function getActiveKokoroDevice(): 'webgpu' | 'wasm' | null {
  return cachedKokoroInstance ? cachedDevice : null;
}

async function detectWebGpuSupport(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as unknown as { gpu?: { requestAdapter?: () => Promise<unknown> } };
  if (!nav.gpu?.requestAdapter) return false;
  try {
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function loadKokoroInstance(onProgress?: (ev: KokoroProgressEvent) => void) {
  if (cachedKokoroInstance) return cachedKokoroInstance;

  onProgress?.({ phase: 'downloading', percent: 5, message: 'Loading Kokoro-82M HD engine (~86 MB cached once)...' });
  const { KokoroTTS } = await import('kokoro-js');
  const hasWebGpu = await detectWebGpuSupport();
  const deviceToTry: Array<'webgpu' | 'wasm'> = hasWebGpu ? ['webgpu', 'wasm'] : ['wasm'];

  let lastErr: unknown;
  for (const device of deviceToTry) {
    try {
      onProgress?.({
        phase: 'initializing',
        percent: 12,
        message: `Initializing Kokoro-82M on ${device === 'webgpu' ? 'WebGPU (fast)' : 'WASM CPU'}...`,
      });
      const instance = await KokoroTTS.from_pretrained(KOKORO_MODEL_ID, {
        dtype: device === 'webgpu' ? 'fp32' : 'q8',
        device,
        progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
          if (typeof info.progress === 'number') {
            const pct = Math.min(92, Math.max(8, Math.round(info.progress)));
            onProgress?.({
              phase: 'downloading',
              percent: pct,
              message: `Caching Kokoro-82M${info.file ? ` (${info.file.split('/').pop()})` : ''} ${pct}%...`,
            });
          }
        },
      });
      cachedKokoroInstance = instance as unknown as typeof cachedKokoroInstance;
      cachedDevice = device;
      return cachedKokoroInstance!;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Failed to load Kokoro-82M browser model.');
}

export function stopKokoroPreviewAudio(): void {
  if (activeKokoroPreviewAudio) {
    activeKokoroPreviewAudio.pause();
    activeKokoroPreviewAudio.currentTime = 0;
    activeKokoroPreviewAudio = null;
  }
}

/** Synthesizes crisp 24 kHz WAV narration completely offline/free in the browser via Kokoro-82M. */
export async function synthesizeWithKokoro(
  text: string,
  options: {
    voiceId: string;
    speed?: number;
    onProgress?: (ev: KokoroProgressEvent) => void;
  },
): Promise<{
  blob: Blob;
  duration: number;
  engine: 'kokoro-onnx';
  segments: TtsTimedSegment[];
  device: 'webgpu' | 'wasm';
}> {
  const voice = resolveKokoroVoice(options.voiceId);
  const speed = Math.max(0.65, Math.min(1.6, options.speed ?? 1));
  const chunks = splitKokoroChunks(text, 320);
  if (chunks.length === 0) {
    throw new Error('Enter narration text before generating Kokoro speech.');
  }

  const tts = await loadKokoroInstance(options.onProgress);
  const pcmParts: Float32Array[] = [];
  const segments: TtsTimedSegment[] = [];
  let sampleRate = 24000;
  let cursorSec = 0;
  const pauseSamples = Math.round(sampleRate * 0.16);

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    options.onProgress?.({
      phase: 'synthesizing',
      percent: Math.round(25 + ((i + 0.5) / chunks.length) * 70),
      message: `Synthesizing ${voice.label.split('·')[0].trim()} (${i + 1}/${chunks.length}) on ${cachedDevice.toUpperCase()}...`,
    });
    const out = await tts.generate(chunk, { voice: voice.id, speed });
    sampleRate = out.sampling_rate || 24000;
    const raw = out.audio instanceof Float32Array ? out.audio : new Float32Array(out.audio);
    const chunkDur = raw.length / sampleRate;
    segments.push(...buildProportionalSegments(chunk, chunkDur, cursorSec));
    pcmParts.push(raw);
    if (i < chunks.length - 1) {
      pcmParts.push(new Float32Array(pauseSamples));
      cursorSec += chunkDur + pauseSamples / sampleRate;
    } else {
      cursorSec += chunkDur;
    }
  }

  const totalLen = pcmParts.reduce((s, p) => s + p.length, 0);
  const merged = new Float32Array(totalLen);
  let pos = 0;
  for (const part of pcmParts) {
    merged.set(part, pos);
    pos += part.length;
  }

  const mastered = masterNarrationPcm(
    merged,
    sampleRate,
    getMasteringProfileForVoice({ voiceId: voice.id, gender: voice.gender, langGroup: 'en' }),
  );
  const blob = encodeFloat32ToWavBlob(mastered, sampleRate);
  const duration = mastered.length / sampleRate;

  options.onProgress?.({ phase: 'done', percent: 100, message: `${voice.label.split('·')[0].trim()} HD audio ready.` });
  return {
    blob,
    duration,
    engine: 'kokoro-onnx',
    segments,
    device: cachedDevice,
  };
}

export async function previewKokoroVoice(options: {
  voiceId: string;
  speed?: number;
  customText?: string;
  onProgress?: (ev: KokoroProgressEvent) => void;
  onEnded?: () => void;
}): Promise<void> {
  stopKokoroPreviewAudio();
  const voice = resolveKokoroVoice(options.voiceId);
  const text = (options.customText || voice.sampleSentence).trim().slice(0, 160);
  const res = await synthesizeWithKokoro(text, options);
  const url = URL.createObjectURL(res.blob);
  const audio = new Audio(url);
  activeKokoroPreviewAudio = audio;
  const cleanup = () => {
    activeKokoroPreviewAudio = null;
    URL.revokeObjectURL(url);
    options.onEnded?.();
  };
  audio.onended = cleanup;
  audio.onerror = cleanup;
  await audio.play();
}
