/**
 * Pure Float32 Studio Voice Mastering & Male Timbre Sculpting DSP.
 *
 * Designed specifically to lift free lightweight VITS/Piper neural TTS (22.05 kHz)
 * up to clear, crisp, broadcast-ready educational narration:
 *  1. Sub-bass DC / rumble removal (85 Hz Butterworth HPF)
 *  2. Auto-F0 PSOLA pitch-ceiling guard & optional male vocal-tract formant warmth
 *  3. Anti-mud (380 Hz) + Male Chest (135 Hz) + Classroom Presence (2.6 kHz) + De-Esser EQ
 *  4. Subtle harmonic presence exciter for dark/muffled crowdsource voices (e.g., Tamil OpenSLR-65)
 *  5. Excess dead-silence condensation with raised-cosine breath transitions
 *  6. Broadcast 3:1 compressor + active-speech -15.5 dBFS loudness normalization + brickwall limiter
 */

import type { VoiceGender, VoiceLangGroup } from './piperTtsEngine';

export interface VoiceMasteringProfile {
  gender: VoiceGender;
  langGroup: VoiceLangGroup;
  /** Boost clarity around 2.5-5 kHz (higher for dark/muffled models like Tamil VITS). */
  presenceBoostDb: number;
  /** True TD-PSOLA pitch multiplier (<1 deepens fundamental F0 smoothly, e.g. 0.80 drops 150Hz -> 120Hz). */
  pitchShiftRatio: number;
  /** Gently lower vocal-tract formants inside each pitch grain (e.g. 0.94 deepens nasal/female formants). */
  formantShiftRatio: number;
  /** Clamp unnaturally high voiced F0 excursions above this threshold cleanly down. */
  malePitchCeilingHz?: number;
  /** Target active-speech RMS in dBFS (default -15.5 dBFS). */
  targetActiveRmsDb?: number;
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function applyBiquadInPlace(samples: Float32Array, c: BiquadCoeffs): void {
  let z1 = 0;
  let z2 = 0;
  const { b0, b1, b2, a1, a2 } = c;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    samples[i] = y;
  }
}

function makeHighPassCoeffs(fc: number, fs: number, q = 0.7071): BiquadCoeffs {
  const w0 = (2 * Math.PI * Math.min(fc, fs * 0.45)) / fs;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: (1 + cosW) / 2 / a0,
    b1: -(1 + cosW) / a0,
    b2: (1 + cosW) / 2 / a0,
    a1: (-2 * cosW) / a0,
    a2: (1 - alpha) / a0,
  };
}

function makePeakingEqCoeffs(fc: number, fs: number, gainDb: number, q: number): BiquadCoeffs {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * Math.min(fc, fs * 0.45)) / fs;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha / A;
  return {
    b0: (1 + alpha * A) / a0,
    b1: (-2 * cosW) / a0,
    b2: (1 - alpha * A) / a0,
    a1: (-2 * cosW) / a0,
    a2: (1 - alpha / A) / a0,
  };
}

function makeHighShelfCoeffs(fc: number, fs: number, gainDb: number, slope = 0.8): BiquadCoeffs {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * Math.min(fc, fs * 0.45)) / fs;
  const cosW = Math.cos(w0);
  const sinW = Math.sin(w0);
  const alpha = (sinW / 2) * Math.sqrt((A + 1 / A) * (1 / slope - 1) + 2);
  const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
  const a0 = A + 1 - (A - 1) * cosW + twoSqrtAAlpha;
  return {
    b0: (A * (A + 1 + (A - 1) * cosW + twoSqrtAAlpha)) / a0,
    b1: (-2 * A * (A - 1 + (A + 1) * cosW)) / a0,
    b2: (A * (A + 1 + (A - 1) * cosW - twoSqrtAAlpha)) / a0,
    a1: (2 * (A - 1 - (A + 1) * cosW)) / a0,
    a2: (A + 1 - (A - 1) * cosW - twoSqrtAAlpha) / a0,
  };
}

/**
 * YIN fundamental period estimator (avoids octave-doubling errors common in plain autocorrelation).
 */
function estimateYinPitchPeriod(
  samples: Float32Array,
  start: number,
  sampleRate: number,
): number | null {
  const halfWin = Math.round(sampleRate * 0.018); // ~400 samples @ 22kHz -> detects down to 60 Hz
  if (start < 0 || start + halfWin * 2 >= samples.length) return null;

  let energy = 0;
  for (let i = 0; i < halfWin; i++) {
    const v = samples[start + i];
    energy += v * v;
  }
  if (Math.sqrt(energy / halfWin) < 0.018) return null;

  const minLag = Math.max(18, Math.floor(sampleRate / 280));
  const maxLag = Math.min(halfWin - 2, Math.floor(sampleRate / 72));
  const diff = new Float32Array(maxLag + 1);

  for (let tau = 1; tau <= maxLag; tau++) {
    let sum = 0;
    for (let i = 0; i < halfWin; i++) {
      const d = samples[start + i] - samples[start + i + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }

  // Cumulative mean normalized difference
  const cmndf = new Float32Array(maxLag + 1);
  cmndf[0] = 1;
  let runningSum = 0;
  let bestLag = -1;
  let bestVal = 1.0;

  for (let tau = 1; tau <= maxLag; tau++) {
    runningSum += diff[tau];
    cmndf[tau] = runningSum > 0 ? (diff[tau] * tau) / runningSum : 1;
    if (tau >= minLag && cmndf[tau] < bestVal) {
      bestVal = cmndf[tau];
      bestLag = tau;
    }
  }

  // Find first dip below 0.22 threshold for fundamental period locking (prevents subharmonic/octave errors)
  for (let tau = minLag; tau < maxLag - 1; tau++) {
    if (cmndf[tau] < 0.22 && cmndf[tau] <= cmndf[tau + 1]) {
      return tau;
    }
  }

  return bestVal < 0.28 && bestLag > 0 ? bestLag : null;
}

/**
 * True Analysis-to-Synthesis TD-PSOLA masculine pitch & formant sculpting:
 *  - Tracks pitch periods `anaMarks` using YIN, then emits synthesis grains at `synMarks`
 *    spaced by `T_syn = T_in / effectiveRatio` over the exact same time span.
 *  - Avoids phase-doubling artifacts and keeps deep voices (already below ceiling with ratio=1) untouched.
 */
export type ProsodicPitchContour =
  | 'neutral'
  | 'question-rise'
  | 'hook-lift'
  | 'emphasis-arch'
  | 'warning-drop'
  | 'list-step'
  | 'clause-continue';

function contourMultiplier(contour: ProsodicPitchContour, progress: number): number {
  const u = Math.max(0, Math.min(1, progress));
  switch (contour) {
    case 'question-rise':
      return u < 0.58 ? 1.0 - 0.015 * u : 0.991 + 0.125 * ((u - 0.58) / 0.42);
    case 'hook-lift':
      return u < 0.35 ? 1.06 - 0.02 * u : 1.053 - 0.065 * ((u - 0.35) / 0.65);
    case 'emphasis-arch':
      return 1.0 + 0.055 * Math.sin(Math.PI * u);
    case 'warning-drop':
      return 0.975 - 0.04 * u;
    case 'list-step':
      return 1.025 - 0.04 * u;
    case 'clause-continue':
      return u > 0.65 ? 1.0 + 0.042 * ((u - 0.65) / 0.35) : 1.0;
    case 'neutral':
    default:
      return 1.0;
  }
}

/**
 * Duration-locked TD-PSOLA pitch/formant shaper (supports static shift, F0 ceiling,
 * and expressive time-varying prosodic intonation curves).
 */
function applyMaleFormantAndPitchGuard(
  input: Float32Array,
  sampleRate: number,
  pitchShiftRatio: number,
  formantShiftRatio: number,
  pitchCeilingHz?: number,
  contour: ProsodicPitchContour = 'neutral',
): Float32Array {
  const hasGlobalPitch = Math.abs(pitchShiftRatio - 1) > 0.015;
  const hasFormant = Math.abs(formantShiftRatio - 1) > 0.015;
  const hasCeiling = typeof pitchCeilingHz === 'number' && pitchCeilingHz > 85;
  const hasContour = contour !== 'neutral';
  if (!hasGlobalPitch && !hasFormant && !hasCeiling && !hasContour) return input;

  // Compute YIN period grid at 10ms resolution
  const gridStep = Math.round(sampleRate * 0.01);
  const gridLen = Math.ceil(input.length / gridStep);
  const periods = new Array<number | null>(gridLen).fill(null);
  let anyActiveWarp = hasGlobalPitch || hasFormant || hasContour;

  for (let g = 0; g < gridLen; g++) {
    const p = estimateYinPitchPeriod(input, g * gridStep, sampleRate);
    periods[g] = p;
    if (p && hasCeiling && sampleRate / p > pitchCeilingHz!) {
      anyActiveWarp = true;
    }
  }
  if (!anyActiveWarp) return input;

  const out = new Float32Array(input.length);
  const norm = new Float32Array(input.length);

  // Process contiguous voiced vs unvoiced islands so duration stays 100% locked
  let g = 0;
  while (g < gridLen) {
    if (periods[g] === null) {
      const startSample = g * gridStep;
      while (g < gridLen && periods[g] === null) g++;
      const endSample = Math.min(input.length, g * gridStep);
      const fade = Math.min(Math.round(sampleRate * 0.008), Math.floor((endSample - startSample) / 3));
      for (let i = startSample; i < endSample; i++) {
        let w = 1;
        if (i - startSample < fade) w = (i - startSample) / Math.max(1, fade);
        else if (endSample - i < fade) w = (endSample - i) / Math.max(1, fade);
        out[i] += input[i] * w;
        norm[i] += w;
      }
      continue;
    }

    const startGrid = g;
    while (g < gridLen && periods[g] !== null) g++;
    const segStart = startGrid * gridStep;
    const segEnd = Math.min(input.length, g * gridStep);

    // Check whether this specific island actually needs pitch/formant modification
    let needsIslandWarp = hasGlobalPitch || hasFormant || hasContour;
    if (!needsIslandWarp && hasCeiling) {
      for (let k = startGrid; k < g; k++) {
        const pk = periods[k];
        if (pk && sampleRate / pk > pitchCeilingHz!) {
          needsIslandWarp = true;
          break;
        }
      }
    }

    if (!needsIslandWarp) {
      const fade = Math.min(Math.round(sampleRate * 0.008), Math.floor((segEnd - segStart) / 3));
      for (let i = segStart; i < segEnd; i++) {
        let w = 1;
        if (i - segStart < fade) w = (i - segStart) / Math.max(1, fade);
        else if (segEnd - i < fade) w = (segEnd - i) / Math.max(1, fade);
        out[i] += input[i] * w;
        norm[i] += w;
      }
      continue;
    }

    // Build analysis pitch marks inside this voiced island
    const anaMarks: number[] = [];
    const anaPeriods: number[] = [];
    let ap = segStart;
    while (ap < segEnd) {
      const gi = Math.min(gridLen - 1, Math.floor(ap / gridStep));
      const pVal = periods[gi] ?? Math.round(sampleRate / 120);
      anaMarks.push(ap);
      anaPeriods.push(pVal);
      ap += pVal;
    }

    // Walk synthesis marks from segStart..segEnd cleanly mapping nearest analysis grain
    let sp = segStart;
    let anaIdx = 0;
    const fRate = hasFormant ? Math.max(0.86, Math.min(1.06, formantShiftRatio)) : 1.0;

    while (sp < segEnd && anaMarks.length > 0) {
      while (anaIdx + 1 < anaMarks.length && Math.abs(anaMarks[anaIdx + 1] - sp) <= Math.abs(anaMarks[anaIdx] - sp)) {
        anaIdx++;
      }
      const centerAna = anaMarks[anaIdx];
      const origP = anaPeriods[anaIdx];
      const origF0 = sampleRate / origP;

      const localContour = hasContour ? contourMultiplier(contour, sp / Math.max(1, input.length - 1)) : 1.0;
      let targetF0 = origF0 * pitchShiftRatio * localContour;
      if (hasCeiling && targetF0 > pitchCeilingHz!) {
        targetF0 = pitchCeilingHz! - Math.min(14, (targetF0 - pitchCeilingHz!) * 0.3);
      }
      targetF0 = Math.max(78, targetF0);
      const synP = Math.max(48, Math.round(sampleRate / targetF0));

      const grainHalf = Math.max(44, Math.round(origP * 1.12));
      const grainLen = grainHalf * 2;
      for (let i = 0; i < grainLen; i++) {
        const dst = sp - grainHalf + i;
        if (dst < 0 || dst >= out.length) continue;
        const srcF = centerAna + (i - grainHalf) * fRate;
        const i0 = Math.floor(srcF);
        const frac = srcF - i0;
        if (i0 < 0 || i0 + 1 >= input.length) continue;
        const s = input[i0] * (1 - frac) + input[i0 + 1] * frac;
        const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (grainLen - 1)));
        out[dst] += s * w;
        norm[dst] += w;
      }

      sp += synP;
    }
  }

  for (let i = 0; i < out.length; i++) {
    out[i] = norm[i] > 0.02 ? out[i] / norm[i] : input[i];
  }
  return out;
}

/**
 * Applies natural pitch-contour inflection per prosodic beat (rising tails on questions,
 * warm melodic arc on hooks/emphasis, grounded drop on warnings, continuation lift on commas)
 * while keeping utterance duration 100% locked.
 */
export function applyProsodicPitchContour(
  samples: Float32Array,
  sampleRate: number,
  contour: ProsodicPitchContour,
): Float32Array {
  if (contour === 'neutral' || samples.length < Math.round(sampleRate * 0.08)) {
    return samples;
  }
  return applyMaleFormantAndPitchGuard(samples, sampleRate, 1.0, 1.0, undefined, contour);
}

/**
 * Condenses overly long intra-speech digital dead-silence runs (>360ms -> ~190ms)
 * using 10ms raised-cosine crossfades so narration never feels stalled or choppy.
 */
function tightenChoppySilenceRuns(input: Float32Array, sampleRate: number): Float32Array {
  const maxKeepSamples = Math.round(sampleRate * 0.21);
  const triggerSamples = Math.round(sampleRate * 0.36);
  const fadeSamples = Math.round(sampleRate * 0.012);
  const silenceThresh = 0.0065;

  const chunks: Float32Array[] = [];
  let i = 0;
  let lastCopyStart = 0;

  while (i < input.length) {
    if (Math.abs(input[i]) < silenceThresh) {
      const sStart = i;
      while (i < input.length && Math.abs(input[i]) < silenceThresh) i++;
      const sLen = i - sStart;
      // Preserve leading edge <= triggerSamples, trim middle excess in interior gaps
      if (sLen > triggerSamples && sStart > 0 && i < input.length) {
        const keepBefore = sStart + Math.floor(maxKeepSamples * 0.55);
        chunks.push(input.subarray(lastCopyStart, keepBefore));
        const resumeAt = i - Math.floor(maxKeepSamples * 0.45);
        // Crossfade slice across boundary
        const prevSlice = chunks[chunks.length - 1];
        for (let f = 0; f < Math.min(fadeSamples, prevSlice.length); f++) {
          prevSlice[prevSlice.length - 1 - f] *= f / fadeSamples;
        }
        lastCopyStart = Math.max(keepBefore, resumeAt);
      }
    } else {
      i++;
    }
  }

  if (lastCopyStart === 0) return input;
  chunks.push(input.subarray(lastCopyStart));

  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Float32Array(totalLen);
  let cursor = 0;
  for (const c of chunks) {
    out.set(c, cursor);
    cursor += c.length;
  }
  return out;
}

/**
 * Computes active-speech RMS excluding silent pauses so pauses don't distort loudness targeting.
 */
function measureActiveSpeechRms(samples: Float32Array, sampleRate: number): number {
  const frameLen = Math.max(128, Math.round(sampleRate * 0.025));
  const activePowers: number[] = [];
  for (let start = 0; start + frameLen <= samples.length; start += frameLen) {
    let p = 0;
    for (let j = 0; j < frameLen; j++) {
      const x = samples[start + j];
      p += x * x;
    }
    const rms = Math.sqrt(p / frameLen);
    if (rms > 0.015) activePowers.push(p / frameLen);
  }
  if (activePowers.length === 0) return 0.08;
  const avgPower = activePowers.reduce((a, b) => a + b, 0) / activePowers.length;
  return Math.sqrt(avgPower);
}

/**
 * Full studio vocal mastering chain on mono Float32 PCM.
 */
export function masterNarrationPcm(
  rawSamples: Float32Array,
  sampleRate: number,
  profile: VoiceMasteringProfile,
): Float32Array {
  if (rawSamples.length < 256) return rawSamples;

  // 1. Copy & DC offset removal
  const work = new Float32Array(rawSamples.length);
  let mean = 0;
  for (let i = 0; i < rawSamples.length; i++) mean += rawSamples[i];
  mean /= rawSamples.length;
  for (let i = 0; i < rawSamples.length; i++) work[i] = rawSamples[i] - mean;

  // 2. Masculine formant warmth & F0 ceiling guard (for male voices before EQ)
  const sculpted =
    profile.gender === 'male'
      ? applyMaleFormantAndPitchGuard(
          work,
          sampleRate,
          profile.pitchShiftRatio,
          profile.formantShiftRatio,
          profile.malePitchCeilingHz,
        )
      : work;

  // 3. Remove sub-bass rumble & boxiness, boost male chest + vocal consonant presence, smooth Nyquist hiss
  applyBiquadInPlace(sculpted, makeHighPassCoeffs(85, sampleRate, 0.707));
  applyBiquadInPlace(sculpted, makePeakingEqCoeffs(390, sampleRate, -2.4, 1.05));
  if (profile.gender === 'male') {
    const chestBoostDb = profile.langGroup === 'ta' ? 3.2 : 2.1;
    applyBiquadInPlace(sculpted, makePeakingEqCoeffs(138, sampleRate, chestBoostDb, 0.85));
  }
  if (profile.presenceBoostDb > 0.1) {
    applyBiquadInPlace(sculpted, makePeakingEqCoeffs(2650, sampleRate, profile.presenceBoostDb, 0.9));
    applyBiquadInPlace(sculpted, makeHighShelfCoeffs(4800, sampleRate, profile.presenceBoostDb * 0.65, 0.75));
  }
  // Gentle de-esser cut to keep 22.05 kHz VITS crisp without brittle buzz
  applyBiquadInPlace(sculpted, makePeakingEqCoeffs(7400, sampleRate, -2.2, 1.35));

  // 4. Subtle harmonic exciter on dark/muffled voices (like Tamil OpenSLR-65)
  if (profile.presenceBoostDb >= 3.0) {
    const blend = 0.14;
    let prev = 0;
    for (let i = 0; i < sculpted.length; i++) {
      const hp = sculpted[i] - prev * 0.88;
      prev = sculpted[i];
      const sat = Math.tanh(hp * 2.4) / 2.4;
      sculpted[i] = sculpted[i] * (1 - blend) + (sculpted[i] + sat * 0.45) * blend;
    }
  }

  // 5. Tighten excessive choppy dead-silence gaps
  const compact = tightenChoppySilenceRuns(sculpted, sampleRate);

  // 6. Soft broadcast compressor (threshold -19 dBFS, ratio 2.8:1) + -15.5 dBFS active normalization + limiter
  const threshold = Math.pow(10, -19 / 20);
  const atk = Math.exp(-1 / (sampleRate * 0.006));
  const rel = Math.exp(-1 / (sampleRate * 0.11));
  let env = 0;
  for (let i = 0; i < compact.length; i++) {
    const abs = Math.abs(compact[i]);
    env = abs > env ? atk * env + (1 - atk) * abs : rel * env + (1 - rel) * abs;
    if (env > threshold) {
      const overDb = 20 * Math.log10(env / threshold);
      const reducedDb = overDb / 2.8;
      const gain = Math.pow(10, (reducedDb - overDb) / 20);
      compact[i] *= gain;
    }
  }

  const targetRms = Math.pow(10, (profile.targetActiveRmsDb ?? -15.5) / 20);
  const currentActiveRms = measureActiveSpeechRms(compact, sampleRate);
  const makeUpGain = Math.min(4.2, Math.max(0.45, targetRms / Math.max(1e-4, currentActiveRms)));

  // Soft-knee brickwall limiter at -1.2 dBTP (0.871)
  const ceiling = 0.871;
  for (let i = 0; i < compact.length; i++) {
    const g = compact[i] * makeUpGain;
    if (Math.abs(g) > ceiling * 0.82) {
      const sign = g < 0 ? -1 : 1;
      const excess = Math.abs(g) - ceiling * 0.82;
      const limited = ceiling * 0.82 + Math.tanh(excess / (ceiling * 0.35)) * (ceiling * 0.18);
      compact[i] = sign * Math.min(ceiling, limited);
    } else {
      compact[i] = g;
    }
  }

  return compact;
}

export function getMasteringProfileForVoice(params: {
  voiceId: string;
  gender: VoiceGender;
  langGroup: VoiceLangGroup;
}): VoiceMasteringProfile {
  const { voiceId, gender, langGroup } = params;

  if (langGroup === 'ta') {
    const isIndicTiny = voiceId.includes('indic_tiny');
    const isValluvar = voiceId.includes('Valluvar');
    const isGoogleCrowdsource = voiceId.includes('google-medium');
    return {
      gender,
      langGroup,
      // Indic-Tiny & Valluvar are bright natively; Crowdsource OpenSLR-65 gets extra presence lift
      presenceBoostDb: isIndicTiny ? 2.6 : isValluvar ? 3.0 : gender === 'male' ? 4.4 : 3.2,
      // ValluvarNeural outputs ~150 Hz natively -> deepen smoothly to ~118 Hz male baritone
      pitchShiftRatio: gender === 'male' && isValluvar ? 0.78 : 1.0,
      formantShiftRatio: gender === 'male' && isGoogleCrowdsource ? 0.93 : 1.0,
      malePitchCeilingHz: gender === 'male' ? 142 : undefined,
      targetActiveRmsDb: -15.2,
    };
  }

  if (langGroup === 'hi') {
    const isRohan = voiceId.includes('rohan');
    const isIndicTiny = voiceId.includes('indic_tiny');
    return {
      gender,
      langGroup,
      presenceBoostDb: 2.8,
      // Indic-Tiny Hindi hi_M averages ~154 Hz and Rohan ~140 Hz -> tune into clean 114-122 Hz baritone
      pitchShiftRatio: gender === 'male' ? (isIndicTiny ? 0.78 : isRohan ? 0.84 : 1.0) : 1.0,
      formantShiftRatio: gender === 'male' && (isRohan || isIndicTiny) ? 0.95 : 1.0,
      malePitchCeilingHz: gender === 'male' ? 144 : undefined,
      targetActiveRmsDb: -15.5,
    };
  }

  if (langGroup === 'en' && (voiceId.includes('en_IN') || voiceId.includes('kusal'))) {
    return {
      gender,
      langGroup,
      // Give Indian-English voices crisp consonant presence for student intelligibility
      presenceBoostDb: 3.1,
      pitchShiftRatio: 1.0,
      formantShiftRatio: 1.0,
      malePitchCeilingHz: gender === 'male' ? 148 : undefined,
      targetActiveRmsDb: -15.3,
    };
  }

  return {
    gender,
    langGroup,
    presenceBoostDb: 2.4,
    pitchShiftRatio: 1.0,
    formantShiftRatio: 1.0,
    malePitchCeilingHz: gender === 'male' ? 158 : undefined,
    targetActiveRmsDb: -15.5,
  };
}
