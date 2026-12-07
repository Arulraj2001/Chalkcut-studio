/**
 * Pure client-side PCM 16-bit WAV encoder and procedural educational audio generator.
 * Produces genuine downloadable/playable audio/wav Blobs with zero network dependencies.
 */

export function encodeFloat32ToWavBlob(samples: Float32Array, sampleRate = 22050): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export type BuiltInAudioPresetId =
  | 'sfx-chime'
  | 'sfx-correct'
  | 'sfx-whoosh'
  | 'sfx-pop'
  | 'music-study-pad'
  | 'music-calm-pulse';

export interface BuiltInAudioPreset {
  id: BuiltInAudioPresetId;
  name: string;
  category: 'sfx' | 'music';
  duration: number;
  description: string;
}

export const BUILT_IN_AUDIO_PRESETS: BuiltInAudioPreset[] = [
  { id: 'sfx-chime', name: 'Lesson Bell Chime', category: 'sfx', duration: 1.4, description: 'Clean harmonic bell for slide transitions' },
  { id: 'sfx-correct', name: 'Quiz Correct Ding', category: 'sfx', duration: 1.1, description: 'Bright major-third confirmation tone' },
  { id: 'sfx-whoosh', name: 'Soft Slide Whoosh', category: 'sfx', duration: 0.7, description: 'Filtered airy transition sweep' },
  { id: 'sfx-pop', name: 'Element Pop', category: 'sfx', duration: 0.35, description: 'Crisp UI pop for callout reveals' },
  { id: 'music-study-pad', name: 'Warm Study Pad (Loop)', category: 'music', duration: 8.0, description: 'Gentle Cmaj7 ambient chord progression' },
  { id: 'music-calm-pulse', name: 'Focus Marimba Pulse', category: 'music', duration: 6.0, description: 'Soft rhythmic pulse for math/science explainers' },
];

export function synthesizePresetAudio(presetId: BuiltInAudioPresetId): { blob: Blob; duration: number } {
  const sampleRate = 22050;
  const preset = BUILT_IN_AUDIO_PRESETS.find((p) => p.id === presetId) ?? BUILT_IN_AUDIO_PRESETS[0];
  const length = Math.floor(sampleRate * preset.duration);
  const samples = new Float32Array(length);

  switch (presetId) {
    case 'sfx-chime': {
      const freqs = [523.25, 659.25, 1046.5];
      for (let i = 0; i < length; i++) {
        const t = i / sampleRate;
        const env = Math.min(1, t / 0.015) * Math.exp(-t * 3.2);
        let val = 0;
        freqs.forEach((f, idx) => {
          val += Math.sin(2 * Math.PI * f * t) * (0.45 / (idx + 1));
        });
        samples[i] = val * env;
      }
      break;
    }
    case 'sfx-correct': {
      for (let i = 0; i < length; i++) {
        const t = i / sampleRate;
        const note1 = t < 0.25 ? Math.sin(2 * Math.PI * 587.33 * t) * Math.exp(-t * 6) : 0;
        const note2 = t >= 0.14 ? Math.sin(2 * Math.PI * 880 * (t - 0.14)) * Math.exp(-(t - 0.14) * 4.2) : 0;
        samples[i] = (note1 * 0.45 + note2 * 0.55) * Math.min(1, t / 0.01);
      }
      break;
    }
    case 'sfx-whoosh': {
      let prev = 0;
      for (let i = 0; i < length; i++) {
        const t = i / sampleRate;
        const p = t / preset.duration;
        const env = Math.sin(Math.PI * p);
        const noise = (Math.random() * 2 - 1) * 0.35;
        // Simple low-pass smoothing
        const alpha = 0.05 + 0.18 * env;
        prev = prev + alpha * (noise - prev);
        samples[i] = prev * env * 1.4;
      }
      break;
    }
    case 'sfx-pop': {
      for (let i = 0; i < length; i++) {
        const t = i / sampleRate;
        const freq = 260 + 520 * Math.exp(-t * 28);
        const env = Math.min(1, t / 0.006) * Math.exp(-t * 16);
        samples[i] = Math.sin(2 * Math.PI * freq * t) * env * 0.65;
      }
      break;
    }
    case 'music-study-pad': {
      const chords = [
        [261.63, 329.63, 392.0, 493.88], // Cmaj7
        [220.0, 261.63, 329.63, 392.0], // Am7
        [174.61, 220.0, 261.63, 329.63], // Fmaj7
        [196.0, 246.94, 293.66, 392.0], // G6
      ];
      for (let i = 0; i < length; i++) {
        const t = i / sampleRate;
        const chordIdx = Math.min(chords.length - 1, Math.floor(t / 2));
        const localT = t % 2;
        const chordEnv = Math.min(1, localT / 0.25) * Math.min(1, (2 - localT) / 0.25);
        const notes = chords[chordIdx];
        let val = 0;
        for (const f of notes) {
          val += Math.sin(2 * Math.PI * f * t) * 0.14;
        }
        const masterFade = Math.min(1, t / 0.2) * Math.min(1, (preset.duration - t) / 0.2);
        samples[i] = val * (0.4 + 0.6 * chordEnv) * masterFade;
      }
      break;
    }
    case 'music-calm-pulse': {
      const scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25];
      const pattern = [0, 2, 3, 5, 3, 2, 1, 3, 4, 3, 2, 0];
      const stepDur = preset.duration / pattern.length;
      for (let i = 0; i < length; i++) {
        const t = i / sampleRate;
        const step = Math.min(pattern.length - 1, Math.floor(t / stepDur));
        const localT = t - step * stepDur;
        const freq = scale[pattern[step]];
        const env = Math.min(1, localT / 0.015) * Math.exp(-localT * 6.5);
        const bass = Math.sin(2 * Math.PI * 130.81 * t) * 0.12;
        samples[i] = (Math.sin(2 * Math.PI * freq * t) * env * 0.36 + bass) * 0.85;
      }
      break;
    }
  }

  return {
    blob: encodeFloat32ToWavBlob(samples, sampleRate),
    duration: preset.duration,
  };
}

/**
 * Generates an honest, rhythmic cadence placeholder WAV only when Piper ONNX weights
 * cannot be fetched (for example, completely offline without a pre-installed voice model).
 */
export function synthesizeOfflineCadenceNarration(text: string): { blob: Blob; duration: number } {
  const sampleRate = 22050;
  const words = text.trim().split(/\s+/).filter(Boolean);
  const duration = Math.max(1.5, Math.min(20, words.length * 0.42));
  const length = Math.floor(sampleRate * duration);
  const samples = new Float32Array(length);

  const wordStep = duration / Math.max(1, words.length);
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const wordIdx = Math.min(words.length - 1, Math.floor(t / wordStep));
    const localT = t - wordIdx * wordStep;
    const word = words[wordIdx] ?? 'a';
    const baseFreq = 165 + ((word.charCodeAt(0) % 9) * 14);
    const active = localT < wordStep * 0.72;
    const env = active
      ? Math.min(1, localT / 0.03) * Math.min(1, (wordStep * 0.72 - localT) / 0.04)
      : 0;
    // Soft vowel-like harmonic blend
    const wave =
      Math.sin(2 * Math.PI * baseFreq * t) * 0.32 +
      Math.sin(2 * Math.PI * baseFreq * 2 * t) * 0.14 +
      Math.sin(2 * Math.PI * baseFreq * 3 * t) * 0.06;
    samples[i] = wave * env;
  }

  return {
    blob: encodeFloat32ToWavBlob(samples, sampleRate),
    duration,
  };
}

/**
 * Parses an uncompressed 16-bit PCM WAV buffer into Float32 mono samples + sampleRate.
 */
export function decodePcmWavBuffer(buffer: ArrayBuffer): { samples: Float32Array; sampleRate: number } | null {
  if (buffer.byteLength < 44) return null;
  const view = new DataView(buffer);
  const riff = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  const wave = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
  if (riff !== 'RIFF' || wave !== 'WAVE') return null;

  let sampleRate = 22050;
  let numChannels = 1;
  let bitsPerSample = 16;
  let offset = 12;

  while (offset + 8 <= buffer.byteLength) {
    const chunkId = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3),
    );
    const chunkSize = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;

    if (chunkId === 'fmt ' && chunkSize >= 16) {
      numChannels = view.getUint16(dataStart + 2, true);
      sampleRate = view.getUint32(dataStart + 4, true);
      bitsPerSample = view.getUint16(dataStart + 14, true);
    } else if (chunkId === 'data' && bitsPerSample === 16) {
      const totalSamples = Math.floor(Math.min(chunkSize, buffer.byteLength - dataStart) / (2 * numChannels));
      const out = new Float32Array(totalSamples);
      for (let i = 0; i < totalSamples; i++) {
        let sum = 0;
        for (let ch = 0; ch < numChannels; ch++) {
          sum += view.getInt16(dataStart + (i * numChannels + ch) * 2, true) / 32768;
        }
        out[i] = sum / numChannels;
      }
      return { samples: out, sampleRate };
    }
    offset = dataStart + chunkSize + (chunkSize % 2);
  }
  return null;
}

/**
 * Pitch-preserving Hann-windowed Overlap-Add (OLA) time-stretching for PCM WAV blobs.
 */
export async function changeWavSpeakingSpeed(blob: Blob, speed: number): Promise<{ blob: Blob; duration: number }> {
  const safeSpeed = Math.max(0.75, Math.min(1.4, speed));
  if (Math.abs(safeSpeed - 1) < 0.03) {
    const buf = await blob.arrayBuffer();
    const decoded = decodePcmWavBuffer(buf);
    return {
      blob,
      duration: decoded ? decoded.samples.length / decoded.sampleRate : 3,
    };
  }

  const buf = await blob.arrayBuffer();
  const decoded = decodePcmWavBuffer(buf);
  if (!decoded || decoded.samples.length < 1024) {
    return { blob, duration: 3 };
  }

  const { samples, sampleRate } = decoded;
  const winSize = 1024;
  const synHop = 256;
  const anaHop = Math.max(64, Math.round(synHop * safeSpeed));
  const outLen = Math.max(winSize, Math.ceil((samples.length / safeSpeed)) + winSize);
  const out = new Float32Array(outLen);
  const norm = new Float32Array(outLen);

  const hann = new Float32Array(winSize);
  for (let i = 0; i < winSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winSize - 1)));
  }

  let inPos = 0;
  let outPos = 0;
  while (inPos + winSize < samples.length && outPos + winSize < outLen) {
    for (let i = 0; i < winSize; i++) {
      const w = hann[i];
      out[outPos + i] += samples[inPos + i] * w;
      norm[outPos + i] += w;
    }
    inPos += anaHop;
    outPos += synHop;
  }

  const finalLen = Math.max(1, Math.min(outLen, outPos));
  const trimmed = new Float32Array(finalLen);
  for (let i = 0; i < finalLen; i++) {
    trimmed[i] = norm[i] > 0.001 ? Math.max(-1, Math.min(1, out[i] / norm[i])) : 0;
  }

  return {
    blob: encodeFloat32ToWavBlob(trimmed, sampleRate),
    duration: finalLen / sampleRate,
  };
}
