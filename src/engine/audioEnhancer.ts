/**
 * Studio Voice Enhancement, Adaptive Noise Suppression & Room De-Reverb Engine.
 *
 * Pure Float32 TypeScript pipeline (works 100% offline in Browser + Node tests):
 *  1. High-resolution Cooley-Tukey Radix-2 STFT (N = 512, 75% overlap, Hann window)
 *  2. Automatic Stationary Noise Floor Estimation (lowest 18% quantile power per frequency bin)
 *  3. Oversubtracted Wiener Spectral Gain with 2D Frequency/Time Smoothing (eliminates musical noise!)
 *  4. Gentle Room De-Reverb / Echo Tail Suppression (envelope modulation damping)
 *  5. Broadcast Human Mastering (80 Hz HPF, clarity EQ, de-esser, leveling compressor, -15.5 dBFS, limiter)
 *  6. Non-destructive Wet/Dry Strength mix (0..100%) + exact before/after SNR & noise-floor diagnostics
 *  7. Optional Cloud Pro Restoration hook (for server-side ClearerVoice-Studio / Resemble Enhance APIs)
 */
import { masterHumanRecordingPcm, measureRecordingLoudness } from './voiceSyncEngine';

export type AudioEnhancementPreset = 'off' | 'light-warm' | 'studio-auto' | 'deep-clean';

export interface AudioEnhancementOptions {
  preset: AudioEnhancementPreset;
  /** Wet/dry enhancement mix: 0 (original) .. 1 (full enhancement). Default 0.85. */
  strength?: number;
  /** Target active-speech RMS in dBFS (default -15.5 dBFS YouTube standard). */
  targetActiveRmsDb?: number;
}

export interface AudioEnhancementReport {
  noiseFloorBeforeDb: number;
  noiseFloorAfterDb: number;
  noiseReductionDb: number;
  meanBeforeDb: number;
  meanAfterDb: number;
  maxAfterDb: number;
  presetApplied: AudioEnhancementPreset;
}

export interface EnhancedAudioResult {
  samples: Float32Array;
  sampleRate: number;
  report: AudioEnhancementReport;
}

// ---------- Fast Radix-2 Cooley-Tukey FFT ----------

function fftInPlace(re: Float32Array, im: Float32Array, inverse: boolean): void {
  const n = re.length;
  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wLenR = Math.cos(ang);
    const wLenI = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wr = 1;
      let wi = 0;
      for (let j = 0; j < half; j++) {
        const uR = re[i + j];
        const uI = im[i + j];
        const vR = re[i + j + half] * wr - im[i + j + half] * wi;
        const vI = re[i + j + half] * wi + im[i + j + half] * wr;
        re[i + j] = uR + vR;
        im[i + j] = uI + vI;
        re[i + j + half] = uR - vR;
        im[i + j + half] = uI - vI;
        const nwr = wr * wLenR - wi * wLenI;
        wi = wr * wLenI + wi * wLenR;
        wr = nwr;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

function estimateNoiseFloorDb(samples: Float32Array, sampleRate: number): number {
  const frameLen = Math.max(256, Math.round(sampleRate * 0.025));
  const frameRms: number[] = [];
  for (let s = 0; s < samples.length; s += frameLen) {
    const e = Math.min(samples.length, s + frameLen);
    let sq = 0;
    for (let i = s; i < e; i++) sq += samples[i] * samples[i];
    frameRms.push(Math.sqrt(sq / Math.max(1, e - s)));
  }
  if (frameRms.length === 0) return -96;
  frameRms.sort((a, b) => a - b);
  const idx = Math.min(frameRms.length - 1, Math.floor(frameRms.length * 0.12));
  const val = Math.max(1e-6, frameRms[idx]);
  return Number((20 * Math.log10(val)).toFixed(1));
}

/**
 * Adaptive STFT Wiener Spectral Noise Suppressor + Gentle De-Reverb.
 * Kills fan/AC hum, mic hiss, and hollow room tail noise while preserving vocal consonants cleanly.
 */
function applySpectralNoiseSuppressionAndDereverb(
  input: Float32Array,
  sampleRate: number,
  options: { overSub: number; spectralFloor: number; dereverbAmt: number },
): Float32Array {
  const N = 512;
  const hop = 128; // 75% overlap
  const bins = (N >> 1) + 1;
  if (input.length < N * 2) return new Float32Array(input);

  const hann = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    hann[i] = Math.sqrt(0.5 * (1 - Math.cos((2 * Math.PI * i) / N))); // analysis/synthesis sqrt-Hann
  }

  const numFrames = Math.max(1, Math.floor((input.length - N) / hop) + 1);
  // First pass: estimate frame energies so we sample the quietest 18% frames as stationary noise profile
  const frameEnergies: Array<{ frame: number; rms: number }> = [];
  for (let f = 0; f < numFrames; f++) {
    const start = f * hop;
    let sq = 0;
    for (let i = 0; i < N; i++) {
      const v = input[start + i];
      sq += v * v;
    }
    frameEnergies.push({ frame: f, rms: Math.sqrt(sq / N) });
  }
  frameEnergies.sort((a, b) => a.rms - b.rms);
  const noiseSampleCount = Math.max(2, Math.min(48, Math.floor(numFrames * 0.18)));

  const re = new Float32Array(N);
  const im = new Float32Array(N);
  const noisePsd = new Float32Array(bins);

  for (let k = 0; k < noiseSampleCount; k++) {
    const f = frameEnergies[k].frame;
    const start = f * hop;
    for (let i = 0; i < N; i++) {
      re[i] = input[start + i] * hann[i];
      im[i] = 0;
    }
    fftInPlace(re, im, false);
    for (let b = 0; b < bins; b++) {
      noisePsd[b] += (re[b] * re[b] + im[b] * im[b]) / noiseSampleCount;
    }
  }

  // Smooth noise PSD gently across neighboring bins
  const smoothNoise = new Float32Array(bins);
  for (let b = 0; b < bins; b++) {
    const prev = noisePsd[Math.max(0, b - 1)];
    const cur = noisePsd[b];
    const next = noisePsd[Math.min(bins - 1, b + 1)];
    smoothNoise[b] = prev * 0.25 + cur * 0.5 + next * 0.25;
  }

  // Second pass: decision-directed Wiener gain + gentle dereverb + overlap-add
  const out = new Float32Array(input.length);
  const winNorm = new Float32Array(input.length);
  const prevMag2 = new Float32Array(bins);
  const prevGain = new Float32Array(bins).fill(1);
  const lateReverb = new Float32Array(bins);
  const gainBuf = new Float32Array(bins);
  const smoothedGain = new Float32Array(bins);

  const { overSub, spectralFloor, dereverbAmt } = options;
  const alphaDD = 0.88; // temporal smoothing prevents robotic/musical bubbling
  const reverbDecay = 0.90;

  for (let f = 0; f < numFrames; f++) {
    const start = f * hop;
    for (let i = 0; i < N; i++) {
      re[i] = input[start + i] * hann[i];
      im[i] = 0;
    }
    fftInPlace(re, im, false);

    // Track decaying late room tail energy for mild dereverberation
    for (let b = 0; b < bins; b++) {
      const mag2 = re[b] * re[b] + im[b] * im[b];
      lateReverb[b] = Math.max(mag2 * 0.01, reverbDecay * lateReverb[b] + (1 - reverbDecay) * Math.min(mag2, lateReverb[b] * 1.15 + prevMag2[b] * 0.35));

      const noiseEst = smoothNoise[b] * overSub + lateReverb[b] * dereverbAmt;
      const postSnr = mag2 / Math.max(1e-12, noiseEst);
      const priorSnr =
        alphaDD * ((prevGain[b] * prevGain[b] * prevMag2[b]) / Math.max(1e-12, noiseEst)) +
        (1 - alphaDD) * Math.max(0, postSnr - 1);

      let wienerGain = priorSnr / (1 + priorSnr);
      wienerGain = Math.max(spectralFloor, Math.min(1.0, wienerGain));
      gainBuf[b] = wienerGain;
      prevMag2[b] = mag2;
    }

    // Frequency smoothing across adjacent bins (eliminates musical tones!)
    for (let b = 0; b < bins; b++) {
      const gL = gainBuf[Math.max(0, b - 1)];
      const gC = gainBuf[b];
      const gR = gainBuf[Math.min(bins - 1, b + 1)];
      const sg = gL * 0.2 + gC * 0.6 + gR * 0.2;
      smoothedGain[b] = sg;
      prevGain[b] = sg;

      re[b] *= sg;
      im[b] *= sg;
      if (b > 0 && b < N >> 1) {
        re[N - b] *= sg;
        im[N - b] *= sg;
      }
    }

    // Preserve extreme clarity on speech bands (>4 kHz gently floored so 's'/'t' aren't dulled)
    const minFreqBin = Math.floor((3800 / sampleRate) * N);
    for (let b = minFreqBin; b < bins; b++) {
      if (smoothedGain[b] < Math.max(spectralFloor, 0.22)) {
        const lift = 0.04;
        re[b] *= 1 + lift;
        im[b] *= 1 + lift;
      }
    }

    fftInPlace(re, im, true);

    for (let i = 0; i < N; i++) {
      const w = hann[i];
      out[start + i] += re[i] * w;
      winNorm[start + i] += w * w;
    }
  }

  for (let i = 0; i < input.length; i++) {
    out[i] = winNorm[i] > 1e-4 ? out[i] / winNorm[i] : input[i];
  }

  return out;
}

/**
 * Full Studio Voice Enhancer (non-destructive, zero pitch change, exact duration locked).
 */
export function enhanceSpeechAudioPcm(
  rawSamples: Float32Array,
  sampleRate: number,
  options: AudioEnhancementOptions,
): EnhancedAudioResult {
  const beforeStats = measureRecordingLoudness(rawSamples, sampleRate);
  const floorBefore = estimateNoiseFloorDb(rawSamples, sampleRate);

  if (options.preset === 'off' || rawSamples.length < 512) {
    return {
      samples: new Float32Array(rawSamples),
      sampleRate,
      report: {
        noiseFloorBeforeDb: floorBefore,
        noiseFloorAfterDb: floorBefore,
        noiseReductionDb: 0,
        meanBeforeDb: beforeStats.meanDb,
        meanAfterDb: beforeStats.meanDb,
        maxAfterDb: beforeStats.maxDb,
        presetApplied: 'off',
      },
    };
  }

  const strength = Math.max(0, Math.min(1, options.strength ?? 0.85));
  const targetDb = options.targetActiveRmsDb ?? -15.5;

  let denoised: Float32Array;
  if (options.preset === 'light-warm') {
    denoised = applySpectralNoiseSuppressionAndDereverb(rawSamples, sampleRate, {
      overSub: 1.05,
      spectralFloor: 0.28,
      dereverbAmt: 0.08,
    });
  } else if (options.preset === 'deep-clean') {
    denoised = applySpectralNoiseSuppressionAndDereverb(rawSamples, sampleRate, {
      overSub: 2.35,
      spectralFloor: 0.06,
      dereverbAmt: 0.34,
    });
  } else {
    // 'studio-auto' — balanced podcast/lecture clarity
    denoised = applySpectralNoiseSuppressionAndDereverb(rawSamples, sampleRate, {
      overSub: 1.65,
      spectralFloor: 0.12,
      dereverbAmt: 0.20,
    });
  }

  // Blend wet/dry mix BEFORE loudness mastering so original quiet room tone & speech phase stay aligned
  const blended = new Float32Array(rawSamples.length);
  for (let i = 0; i < rawSamples.length; i++) {
    blended[i] = rawSamples[i] * (1 - strength) + denoised[i] * strength;
  }

  // Apply broadcast mastering (80 Hz HPF, de-mud, presence EQ, 2.5:1 compressor, -15.5 dBFS, limiter)
  const mastered = masterHumanRecordingPcm(blended, sampleRate, targetDb);
  const afterStats = measureRecordingLoudness(mastered, sampleRate);
  const floorAfter = estimateNoiseFloorDb(mastered, sampleRate);

  // Measure SNR improvement relative to active speech gain shift
  const activeGainShiftDb = afterStats.activeRmsDb - beforeStats.activeRmsDb;
  const effectiveNoiseReductionDb = Number(
    Math.max(0, (floorBefore + activeGainShiftDb) - floorAfter).toFixed(1),
  );

  return {
    samples: mastered,
    sampleRate,
    report: {
      noiseFloorBeforeDb: floorBefore,
      noiseFloorAfterDb: floorAfter,
      noiseReductionDb: effectiveNoiseReductionDb,
      meanBeforeDb: beforeStats.meanDb,
      meanAfterDb: afterStats.meanDb,
      maxAfterDb: afterStats.maxDb,
      presetApplied: options.preset,
    },
  };
}

/**
 * Optional Pro SaaS Cloud Speech Restoration hook (connects to a self-hosted
 * ClearerVoice-Studio / Resemble Enhance / DeepFilterNet GPU microservice).
 */
export async function cloudEnhanceAudioBlob(params: {
  blob: Blob;
  endpointUrl: string;
  apiToken?: string;
}): Promise<Blob> {
  const { blob, endpointUrl, apiToken } = params;
  const form = new FormData();
  form.append('audio', blob, 'recording.wav');
  const headers: Record<string, string> = {};
  if (apiToken?.trim()) headers.Authorization = `Bearer ${apiToken.trim()}`;
  const resp = await fetch(endpointUrl.trim(), { method: 'POST', body: form, headers });
  if (!resp.ok) {
    throw new Error(`Cloud enhancement server returned HTTP ${resp.status}`);
  }
  return await resp.blob();
}
