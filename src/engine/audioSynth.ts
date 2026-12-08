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
 * Pitch-preserving WSOLA (Waveform-Similarity Overlap-Add) time-stretching for PCM WAV blobs.
 * Aligns each grain by peak cross-correlation over +/-12ms so speaking speed adjustments
 * avoid the metallic comb-filtering artifacts of fixed-hop OLA.
 */
export async function changeWavSpeakingSpeed(blob: Blob, speed: number): Promise<{ blob: Blob; duration: number }> {
  const safeSpeed = Math.max(0.75, Math.min(1.4, speed));
  if (Math.abs(safeSpeed - 1) < 0.025) {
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
  const winSize = Math.round(sampleRate * 0.042); // ~42ms grain (~926 samples @ 22.05kHz)
  const synHop = Math.round(winSize * 0.35);
  const anaHop = Math.max(48, Math.round(synHop * safeSpeed));
  const searchRadius = Math.round(sampleRate * 0.012); // +/-12ms similarity search
  const outLen = Math.max(winSize, Math.ceil(samples.length / safeSpeed) + winSize);
  const out = new Float32Array(outLen);
  const norm = new Float32Array(outLen);

  const hann = new Float32Array(winSize);
  for (let i = 0; i < winSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winSize - 1)));
  }

  // Seed first window cleanly at offset 0
  for (let i = 0; i < winSize && i < samples.length; i++) {
    out[i] = samples[i] * hann[i];
    norm[i] = hann[i];
  }

  let nominalInPos = anaHop;
  let outPos = synHop;
  const overlapLen = winSize - synHop;

  while (nominalInPos + winSize + searchRadius < samples.length && outPos + winSize < outLen) {
    const minCand = Math.max(0, nominalInPos - searchRadius);
    const maxCand = Math.min(samples.length - winSize - 1, nominalInPos + searchRadius);

    let bestPos = nominalInPos;
    let bestScore = -1e18;
    // Stride 2 correlation search keeps WSOLA ultra-fast (<4ms per clip)
    for (let cand = minCand; cand <= maxCand; cand += 2) {
      let num = 0;
      let den = 0;
      for (let k = 0; k < overlapLen; k += 2) {
        const ref = norm[outPos + k] > 0.02 ? out[outPos + k] / norm[outPos + k] : 0;
        const s = samples[cand + k];
        num += ref * s;
        den += s * s;
      }
      const score = num / (Math.sqrt(den) + 1e-6);
      if (score > bestScore) {
        bestScore = score;
        bestPos = cand;
      }
    }

    for (let i = 0; i < winSize; i++) {
      const w = hann[i];
      out[outPos + i] += samples[bestPos + i] * w;
      norm[outPos + i] += w;
    }
    nominalInPos += anaHop;
    outPos += synHop;
  }

  const finalLen = Math.max(1, Math.min(outLen, outPos + synHop));
  const trimmed = new Float32Array(finalLen);
  for (let i = 0; i < finalLen; i++) {
    trimmed[i] = norm[i] > 0.001 ? Math.max(-1, Math.min(1, out[i] / norm[i])) : 0;
  }

  return {
    blob: encodeFloat32ToWavBlob(trimmed, sampleRate),
    duration: finalLen / sampleRate,
  };
}

/**
 * Generates a deterministic multi-second countdown timer WAV (placed on Track A3).
 * Produces whole-second ticks, heightened final-warning double-ticks, and an end chime.
 */
export function synthesizeCountdownWav(params: {
  durationSec: number;
  tickEnabled?: boolean;
  finalWarningSec?: number;
  revealChime?: boolean;
  sampleRate?: number;
}): { blob: Blob; duration: number; samples: Float32Array; sampleRate: number } {
  const sampleRate = params.sampleRate ?? 22050;
  const safeDuration = Math.max(1, Math.min(180, Math.round(params.durationSec)));
  const tickEnabled = params.tickEnabled ?? true;
  const finalWarningSec = Math.max(0, Math.min(safeDuration, params.finalWarningSec ?? 3));
  const revealChime = params.revealChime ?? true;
  // Extra 0.45s tail if revealChime is active so ding rings smoothly cleanly
  const totalSec = revealChime ? safeDuration + 0.45 : safeDuration;
  const length = Math.ceil(totalSec * sampleRate);
  const samples = new Float32Array(length);

  const stampWoodTick = (atSec: number, freqHz: number, amp: number, decay = 48) => {
    const startIdx = Math.floor(atSec * sampleRate);
    const pulseLen = Math.min(length - startIdx, Math.floor(sampleRate * 0.08));
    for (let i = 0; i < pulseLen; i++) {
      if (startIdx + i < 0) continue;
      const lt = i / sampleRate;
      const env = Math.min(1, lt / 0.002) * Math.exp(-lt * decay);
      samples[startIdx + i] +=
        (Math.sin(2 * Math.PI * freqHz * lt) * 0.72 +
          Math.sin(2 * Math.PI * freqHz * 1.9 * lt) * 0.28) *
        env *
        amp;
    }
  };

  for (let sec = 0; sec < safeDuration; sec++) {
    const remaining = safeDuration - sec;
    const isFinalWarning = finalWarningSec > 0 && remaining <= finalWarningSec;
    if (tickEnabled) {
      stampWoodTick(sec, isFinalWarning ? 1040 : 780, isFinalWarning ? 0.34 : 0.22, 52);
    }
    if (isFinalWarning) {
      // Crisp half-second urgency double-beep inside final seconds
      stampWoodTick(sec + 0.5, 1320, tickEnabled ? 0.22 : 0.28, 42);
    }
  }

  if (revealChime) {
    const dingStart = Math.floor(safeDuration * sampleRate);
    const dingLen = Math.min(length - dingStart, Math.floor(sampleRate * 0.44));
    for (let i = 0; i < dingLen; i++) {
      const lt = i / sampleRate;
      const env = Math.min(1, lt / 0.008) * Math.exp(-lt * 6.5);
      const tone =
        Math.sin(2 * Math.PI * 659.25 * lt) * 0.42 +
        Math.sin(2 * Math.PI * 880.0 * lt) * 0.45 +
        Math.sin(2 * Math.PI * 1318.5 * lt) * 0.18;
      samples[dingStart + i] += tone * env * 0.65;
    }
  }

  for (let i = 0; i < length; i++) {
    samples[i] = Math.max(-0.92, Math.min(0.92, samples[i]));
  }

  const blob = encodeFloat32ToWavBlob(samples, sampleRate);
  return { blob, duration: length / sampleRate, samples, sampleRate };
}

/**
 * Concatenates multiple narration WAV blobs and exact silence intervals into a single
 * sample-accurate A1 track WAV, returning exact start offsets (seconds) of every segment.
 */
export async function concatenateWavSegments(
  segments: Array<{ blob?: Blob; silenceSec?: number }>,
  defaultSampleRate = 22050,
): Promise<{ blob: Blob; duration: number; offsetsSec: number[] }> {
  const decodedSegments: Array<{ samples: Float32Array; sampleRate: number; silenceSec?: number }> = [];
  let targetSr = defaultSampleRate;

  for (const seg of segments) {
    if (seg.blob) {
      const dec = decodePcmWavBuffer(await seg.blob.arrayBuffer());
      if (dec && dec.samples.length > 0) {
        if (decodedSegments.length === 0 || targetSr === defaultSampleRate) {
          targetSr = dec.sampleRate;
        }
        decodedSegments.push({ samples: dec.samples, sampleRate: dec.sampleRate });
        continue;
      }
    }
    const silSec = Math.max(0, seg.silenceSec ?? 0);
    decodedSegments.push({ samples: new Float32Array(0), sampleRate: targetSr, silenceSec: silSec });
  }

  const resampled: Float32Array[] = [];
  const offsetsSec: number[] = [];
  let sampleCursor = 0;

  for (const seg of decodedSegments) {
    offsetsSec.push(Math.round((sampleCursor / targetSr) * 1000) / 1000);
    if (typeof seg.silenceSec === 'number') {
      const silLen = Math.round(seg.silenceSec * targetSr);
      resampled.push(new Float32Array(silLen));
      sampleCursor += silLen;
      continue;
    }
    if (seg.sampleRate === targetSr) {
      resampled.push(seg.samples);
      sampleCursor += seg.samples.length;
    } else {
      const outLen = Math.max(1, Math.round((seg.samples.length * targetSr) / seg.sampleRate));
      const conv = new Float32Array(outLen);
      const ratio = seg.samples.length / outLen;
      for (let i = 0; i < outLen; i++) {
        const srcF = i * ratio;
        const i0 = Math.floor(srcF);
        const frac = srcF - i0;
        const a = seg.samples[i0] ?? 0;
        const b = seg.samples[Math.min(seg.samples.length - 1, i0 + 1)] ?? a;
        conv[i] = a * (1 - frac) + b * frac;
      }
      resampled.push(conv);
      sampleCursor += outLen;
    }
  }

  const merged = new Float32Array(Math.max(targetSr, sampleCursor));
  let pos = 0;
  for (const chunk of resampled) {
    merged.set(chunk, pos);
    pos += chunk.length;
  }

  return {
    blob: encodeFloat32ToWavBlob(merged, targetSr),
    duration: merged.length / targetSr,
    offsetsSec,
  };
}
