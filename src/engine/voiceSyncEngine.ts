import { GoogleGenAI, Type } from '@google/genai';
import type { TtsTimedSegment } from '../types/project';
import { encodeFloat32ToWavBlob } from './audioSynth';

export interface RecordingLoudnessStats {
  meanDb: number;
  maxDb: number;
  activeRmsDb: number;
}

export interface SilenceRange {
  startSec: number;
  endSec: number;
  durationSec: number;
  midSec: number;
}

export interface AudioCutRegion {
  id: string;
  startSec: number;
  endSec: number;
  kind: 'dead-air' | 'retake' | 'manual';
  reason: string;
  enabled: boolean;
}

export interface SlideSyncInput {
  id: string;
  order: number;
  title: string;
  text: string;
  notes?: string;
}

export interface SlideMarker {
  slideId: string;
  order: number;
  startSec: number; // relative to edited audio
  confidence: 'ai' | 'heuristic' | 'manual';
  reason?: string;
}

// ---------- Biquad DSP Helpers (pure Float32, Node + Browser safe) ----------

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function applyBiquad(buf: Float32Array, c: Biquad): void {
  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i < buf.length; i++) {
    const x = buf[i];
    const y = c.b0 * x + z1;
    z1 = c.b1 * x - c.a1 * y + z2;
    z2 = c.b2 * x - c.a2 * y;
    buf[i] = y;
  }
}

function makeHighPass(fc: number, fs: number, q = 0.7071): Biquad {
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

function makePeaking(fc: number, fs: number, gainDb: number, q: number): Biquad {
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

function makeHighShelf(fc: number, fs: number, gainDb: number, slope = 0.75): Biquad {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * Math.min(fc, fs * 0.45)) / fs;
  const cosW = Math.cos(w0);
  const sinW = Math.sin(w0);
  const alpha = (sinW / 2) * Math.sqrt((A + 1 / A) * (1 / slope - 1) + 2);
  const tsa = 2 * Math.sqrt(A) * alpha;
  const a0 = A + 1 - (A - 1) * cosW + tsa;
  return {
    b0: (A * (A + 1 + (A - 1) * cosW + tsa)) / a0,
    b1: (-2 * A * (A - 1 + (A + 1) * cosW)) / a0,
    b2: (A * (A + 1 + (A - 1) * cosW - tsa)) / a0,
    a1: (2 * (A - 1 - (A + 1) * cosW)) / a0,
    a2: (A + 1 - (A - 1) * cosW - tsa) / a0,
  };
}

function toDb(lin: number): number {
  return 20 * Math.log10(Math.max(1e-6, lin));
}

export function measureRecordingLoudness(samples: Float32Array, sampleRate: number): RecordingLoudnessStats {
  if (samples.length === 0) return { meanDb: -96, maxDb: -96, activeRmsDb: -96 };
  let sqSum = 0;
  let maxAbs = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    const abs = Math.abs(v);
    sqSum += v * v;
    if (abs > maxAbs) maxAbs = abs;
  }
  const meanRms = Math.sqrt(sqSum / samples.length);

  // Active-speech RMS excludes quiet room-floor pauses
  const frameLen = Math.max(256, Math.round(sampleRate * 0.03));
  const frameRms: number[] = [];
  for (let start = 0; start < samples.length; start += frameLen) {
    const end = Math.min(samples.length, start + frameLen);
    let s = 0;
    for (let i = start; i < end; i++) s += samples[i] * samples[i];
    frameRms.push(Math.sqrt(s / Math.max(1, end - start)));
  }
  const gate = Math.max(meanRms * 0.45, maxAbs * 0.06, 0.002);
  let actSq = 0;
  let actCnt = 0;
  for (const r of frameRms) {
    if (r >= gate) {
      actSq += r * r;
      actCnt++;
    }
  }
  const activeRms = actCnt > 0 ? Math.sqrt(actSq / actCnt) : meanRms;

  return {
    meanDb: Number(toDb(meanRms).toFixed(1)),
    maxDb: Number(toDb(maxAbs).toFixed(1)),
    activeRmsDb: Number(toDb(activeRms).toFixed(1)),
  };
}

/**
 * Clean studio mastering specifically tuned for HUMAN voice recordings:
 * - Zero pitch shifting / zero formant warping / preserves natural duration 100%
 * - Removes DC & low-end rumble (80 Hz HPF)
 * - Soft de-mud (320 Hz), vocal clarity presence (2.8 kHz), gentle air (6.5 kHz)
 * - Smooth 2.5:1 leveling compressor
 * - Lifts quiet raw mics (even -30 dB mean!) cleanly to YouTube -15.5 dBFS active speech
 * - True-peak soft-knee brickwall limiter at -1.0 dBTP (0.891)
 */
export function masterHumanRecordingPcm(
  rawSamples: Float32Array,
  sampleRate: number,
  targetActiveRmsDb = -15.5,
): Float32Array {
  if (rawSamples.length < 256) return new Float32Array(rawSamples);

  const out = new Float32Array(rawSamples.length);
  let mean = 0;
  for (let i = 0; i < rawSamples.length; i++) mean += rawSamples[i];
  mean /= rawSamples.length;
  for (let i = 0; i < rawSamples.length; i++) out[i] = rawSamples[i] - mean;

  // Tone cleanup (gentle — respects the speaker's natural timbre)
  applyBiquad(out, makeHighPass(80, sampleRate, 0.7071));
  applyBiquad(out, makePeaking(320, sampleRate, -1.8, 1.0));
  applyBiquad(out, makePeaking(2850, sampleRate, 1.8, 0.9));
  applyBiquad(out, makeHighShelf(6500, sampleRate, 0.8, 0.75));

  // First bring rough signal level up so compressor sees consistent threshold on quiet mics
  const preStats = measureRecordingLoudness(out, sampleRate);
  const preTarget = Math.pow(10, -18.5 / 20);
  const preRms = Math.pow(10, preStats.activeRmsDb / 20);
  const preGain = Math.min(8.0, Math.max(0.5, preTarget / Math.max(1e-5, preRms)));
  for (let i = 0; i < out.length; i++) out[i] *= preGain;

  // Smooth leveling compressor (-20 dBFS, ratio 2.5:1)
  const threshold = Math.pow(10, -20 / 20);
  const atk = Math.exp(-1 / (sampleRate * 0.008));
  const rel = Math.exp(-1 / (sampleRate * 0.14));
  let env = 0;
  for (let i = 0; i < out.length; i++) {
    const abs = Math.abs(out[i]);
    env = abs > env ? atk * env + (1 - atk) * abs : rel * env + (1 - rel) * abs;
    if (env > threshold) {
      const overDb = 20 * Math.log10(env / threshold);
      const reducedDb = overDb / 2.5;
      out[i] *= Math.pow(10, (reducedDb - overDb) / 20);
    }
  }

  // Final active-speech loudness targeting (-15.5 dBFS YouTube standard)
  const postStats = measureRecordingLoudness(out, sampleRate);
  const postRms = Math.pow(10, postStats.activeRmsDb / 20);
  const targetRms = Math.pow(10, targetActiveRmsDb / 20);
  const makeUp = Math.min(4.0, Math.max(0.4, targetRms / Math.max(1e-5, postRms)));

  const ceiling = 0.891; // -1.0 dBTP
  const kneeStart = ceiling * 0.8;
  for (let i = 0; i < out.length; i++) {
    const g = out[i] * makeUp;
    const abs = Math.abs(g);
    if (abs > kneeStart) {
      const sign = g < 0 ? -1 : 1;
      const excess = abs - kneeStart;
      out[i] = sign * Math.min(ceiling, kneeStart + Math.tanh(excess / (ceiling * 0.35)) * (ceiling - kneeStart));
    } else {
      out[i] = g;
    }
  }

  return out;
}

export function computeWaveformPeaks(samples: Float32Array, bucketCount = 900): number[] {
  if (samples.length === 0 || bucketCount <= 0) return [];
  const step = samples.length / bucketCount;
  const peaks = new Array<number>(bucketCount).fill(0);
  let maxPeak = 0.001;
  for (let b = 0; b < bucketCount; b++) {
    const start = Math.floor(b * step);
    const end = Math.min(samples.length, Math.max(start + 1, Math.floor((b + 1) * step)));
    let p = 0;
    for (let i = start; i < end; i++) {
      const a = Math.abs(samples[i]);
      if (a > p) p = a;
    }
    peaks[b] = p;
    if (p > maxPeak) maxPeak = p;
  }
  return peaks.map((v) => Number((v / maxPeak).toFixed(3)));
}

export function detectAcousticSilenceRanges(
  samples: Float32Array,
  sampleRate: number,
  options?: { minSilenceSec?: number; relativeMarginDb?: number; absoluteThresholdDb?: number },
): SilenceRange[] {
  const minSilenceSec = options?.minSilenceSec ?? 0.55;
  const hop = Math.max(256, Math.round(sampleRate * 0.02)); // 20ms windows
  const frameRms: number[] = [];
  for (let i = 0; i < samples.length; i += hop) {
    const end = Math.min(samples.length, i + hop);
    let sq = 0;
    for (let j = i; j < end; j++) sq += samples[j] * samples[j];
    frameRms.push(Math.sqrt(sq / Math.max(1, end - i)));
  }

  const stats = measureRecordingLoudness(samples, sampleRate);
  const autoThreshDb =
    options?.absoluteThresholdDb ?? Math.max(-44, Math.min(-24, stats.activeRmsDb - (options?.relativeMarginDb ?? 16)));
  const thresh = Math.pow(10, autoThreshDb / 20);

  const ranges: SilenceRange[] = [];
  let runStart = -1;
  for (let f = 0; f < frameRms.length; f++) {
    if (frameRms[f] < thresh) {
      if (runStart === -1) runStart = f;
    } else if (runStart !== -1) {
      const sSec = (runStart * hop) / sampleRate;
      const eSec = (f * hop) / sampleRate;
      if (eSec - sSec >= minSilenceSec) {
        ranges.push({
          startSec: Number(sSec.toFixed(3)),
          endSec: Number(eSec.toFixed(3)),
          durationSec: Number((eSec - sSec).toFixed(3)),
          midSec: Number(((sSec + eSec) / 2).toFixed(3)),
        });
      }
      runStart = -1;
    }
  }
  if (runStart !== -1) {
    const sSec = (runStart * hop) / sampleRate;
    const eSec = samples.length / sampleRate;
    if (eSec - sSec >= minSilenceSec) {
      ranges.push({
        startSec: Number(sSec.toFixed(3)),
        endSec: Number(eSec.toFixed(3)),
        durationSec: Number((eSec - sSec).toFixed(3)),
        midSec: Number(((sSec + eSec) / 2).toFixed(3)),
      });
    }
  }
  return ranges;
}

export function buildDeadAirCutSuggestions(
  silences: SilenceRange[],
  options?: { triggerSec?: number; keepPaddingSec?: number },
): AudioCutRegion[] {
  const triggerSec = options?.triggerSec ?? 1.25;
  const keepPad = options?.keepPaddingSec ?? 0.35; // keep natural 0.7s breath pause
  const cuts: AudioCutRegion[] = [];
  silences.forEach((s, idx) => {
    if (s.durationSec >= triggerSec) {
      const cutStart = s.startSec + keepPad;
      const cutEnd = s.endSec - keepPad;
      if (cutEnd - cutStart >= 0.35) {
        cuts.push({
          id: `cut_deadair_${idx}_${Math.round(cutStart * 100)}`,
          startSec: Number(cutStart.toFixed(3)),
          endSec: Number(cutEnd.toFixed(3)),
          kind: 'dead-air',
          reason: `Long silence (${s.durationSec.toFixed(1)}s pause → trim to ${(keepPad * 2).toFixed(1)}s)`,
          enabled: true,
        });
      }
    }
  });
  return cuts;
}

export function normalizeCutRegions(cuts: AudioCutRegion[], totalDurationSec: number): Array<{ startSec: number; endSec: number }> {
  const active = cuts
    .filter((c) => c.enabled && c.endSec > c.startSec + 0.05)
    .map((c) => ({
      startSec: Math.max(0, Math.min(totalDurationSec, c.startSec)),
      endSec: Math.max(0, Math.min(totalDurationSec, c.endSec)),
    }))
    .filter((c) => c.endSec > c.startSec + 0.05)
    .sort((a, b) => a.startSec - b.startSec);

  const merged: Array<{ startSec: number; endSec: number }> = [];
  for (const r of active) {
    const prev = merged[merged.length - 1];
    if (prev && r.startSec <= prev.endSec + 0.02) {
      prev.endSec = Math.max(prev.endSec, r.endSec);
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

export function mapOriginalTimeToEditedTime(timeSec: number, cuts: AudioCutRegion[], totalDurationSec = Infinity): number {
  const merged = normalizeCutRegions(cuts, totalDurationSec);
  let removedBefore = 0;
  for (const c of merged) {
    if (timeSec <= c.startSec) break;
    if (timeSec >= c.endSec) {
      removedBefore += c.endSec - c.startSec;
    } else {
      // inside a cut region -> snap cleanly to start of cut
      removedBefore += timeSec - c.startSec;
      break;
    }
  }
  return Number(Math.max(0, timeSec - removedBefore).toFixed(3));
}

export function applyAudioCutsToPcm(
  samples: Float32Array,
  sampleRate: number,
  cuts: AudioCutRegion[],
): Float32Array {
  const totalSec = samples.length / sampleRate;
  const merged = normalizeCutRegions(cuts, totalSec);
  if (merged.length === 0) return samples;

  const fadeSamples = Math.round(sampleRate * 0.012);
  const keptSlices: Float32Array[] = [];
  let cursor = 0;

  for (const c of merged) {
    const sIdx = Math.max(cursor, Math.round(c.startSec * sampleRate));
    const eIdx = Math.min(samples.length, Math.round(c.endSec * sampleRate));
    if (sIdx > cursor) {
      const slice = samples.slice(cursor, sIdx);
      if (cursor > 0) {
        const f = Math.min(fadeSamples, Math.floor(slice.length / 2));
        for (let i = 0; i < f; i++) slice[i] *= i / Math.max(1, f);
      }
      const fOut = Math.min(fadeSamples, Math.floor(slice.length / 2));
      for (let i = 0; i < fOut; i++) slice[slice.length - 1 - i] *= i / Math.max(1, fOut);
      keptSlices.push(slice);
    }
    cursor = Math.max(cursor, eIdx);
  }

  if (cursor < samples.length) {
    const tail = samples.slice(cursor);
    const f = Math.min(fadeSamples, Math.floor(tail.length / 2));
    for (let i = 0; i < f; i++) tail[i] *= i / Math.max(1, f);
    keptSlices.push(tail);
  }

  const totalLen = keptSlices.reduce((sum, s) => sum + s.length, 0);
  const out = new Float32Array(totalLen);
  let pos = 0;
  for (const s of keptSlices) {
    out.set(s, pos);
    pos += s.length;
  }
  return out;
}

export function remapSegmentsThroughCuts(
  segments: TtsTimedSegment[],
  cuts: AudioCutRegion[],
  totalDurationSec: number,
): TtsTimedSegment[] {
  const merged = normalizeCutRegions(cuts, totalDurationSec);
  const out: TtsTimedSegment[] = [];
  for (const seg of segments) {
    // Skip segments wholly inside a cut
    const fullyCut = merged.some((c) => seg.startOffsetSec >= c.startSec - 0.02 && seg.endOffsetSec <= c.endSec + 0.02);
    if (fullyCut) continue;
    const ns = mapOriginalTimeToEditedTime(seg.startOffsetSec, cuts, totalDurationSec);
    const ne = mapOriginalTimeToEditedTime(seg.endOffsetSec, cuts, totalDurationSec);
    if (ne - ns >= 0.12) {
      out.push({ text: seg.text, startOffsetSec: ns, endOffsetSec: ne });
    }
  }
  return out;
}

// ---------- Retake / Stumble Detection ----------

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'is', 'are', 'for', 'on', 'with',
  'as', 'at', 'by', 'from', 'it', 'that', 'this', 'be', 'we', 'our', 'you', 'your',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function contentTokens(text: string): string[] {
  return tokenize(text).filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

/**
 * Flags restarted/stumbled phrases in consecutive transcript segments (default unchecked=false
 * so the user reviews & confirms each suggested retake cut before trimming).
 */
export function detectRetakeCandidates(segments: TtsTimedSegment[]): AudioCutRegion[] {
  const cuts: AudioCutRegion[] = [];
  for (let i = 0; i < segments.length - 1; i++) {
    const a = segments[i];
    const b = segments[i + 1];
    const gap = b.startOffsetSec - a.endOffsetSec;
    if (gap > 3.5) continue;

    const aToks = tokenize(a.text);
    const bToks = tokenize(b.text);
    if (aToks.length < 2 || bToks.length < 2) continue;

    // 1. Check shared opening prefix (classic retake: "Before you clicking this..." -> "Before you clicking off this...")
    const checkLen = Math.min(4, aToks.length, bToks.length);
    let prefixMatch = 0;
    for (let k = 0; k < checkLen; k++) {
      if (aToks[k] === bToks[k]) prefixMatch++;
      else break;
    }

    // 2. Check high token overlap (short false start repeated inside next clause)
    const bSet = new Set(bToks);
    const sharedCount = aToks.filter((t) => bSet.has(t)).length;
    const overlapRatio = sharedCount / aToks.length;

    const isRestart =
      (prefixMatch >= 3 && bToks.length >= aToks.length - 1) ||
      (prefixMatch >= 2 && aToks.length <= 6 && overlapRatio >= 0.6) ||
      (aToks.length <= 7 && overlapRatio >= 0.78 && bToks.length >= aToks.length);

    if (isRestart) {
      cuts.push({
        id: `cut_retake_${i}_${Math.round(a.startOffsetSec * 100)}`,
        startSec: Number(Math.max(0, a.startOffsetSec - 0.04).toFixed(3)),
        endSec: Number(Math.max(a.startOffsetSec + 0.2, b.startOffsetSec - 0.04).toFixed(3)),
        kind: 'retake',
        reason: `Possible retake: "${a.text.slice(0, 42)}" → restarted with "${b.text.slice(0, 42)}"`,
        enabled: false, // user reviews & opts in safely
      });
    }
  }
  return cuts;
}

// ---------- Slide-to-Audio Alignment ----------

function snapToNearestSilence(targetSec: number, silences: SilenceRange[], maxShiftSec = 1.6): number {
  let best = targetSec;
  let bestDist = maxShiftSec;
  for (const s of silences) {
    const dist = Math.abs(s.midSec - targetSec);
    if (dist < bestDist) {
      bestDist = dist;
      best = s.midSec;
    }
  }
  return Number(best.toFixed(3));
}

/**
 * Instant offline draft alignment proportional to slide text + notes length,
 * snapped cleanly onto real acoustic silence valleys.
 */
export function estimateSlideTimingsByWeight(
  slides: SlideSyncInput[],
  silences: SilenceRange[],
  totalDurationSec: number,
): SlideMarker[] {
  if (slides.length === 0) return [];
  const weights = slides.map((s) => {
    const combined = `${s.title} ${s.text} ${s.notes ?? ''}`.trim();
    const words = combined.split(/\s+/).filter(Boolean).length;
    return Math.max(8, Math.min(120, words));
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  const markers: SlideMarker[] = [];
  let cursor = 0;

  slides.forEach((s, idx) => {
    if (idx === 0) {
      markers.push({
        slideId: s.id,
        order: idx,
        startSec: 0,
        confidence: 'heuristic',
        reason: 'Deck opening',
      });
    } else {
      const ideal = (cursor / totalWeight) * totalDurationSec;
      const minBound = markers[idx - 1].startSec + 2.0;
      const maxBound = Math.max(minBound, totalDurationSec - (slides.length - idx) * 1.5);
      const snapped = snapToNearestSilence(ideal, silences, Math.min(3.5, totalDurationSec / slides.length * 0.45));
      markers.push({
        slideId: s.id,
        order: idx,
        startSec: Number(Math.max(minBound, Math.min(maxBound, snapped)).toFixed(3)),
        confidence: 'heuristic',
        reason: 'Weighted draft + silence snap',
      });
    }
    cursor += weights[idx];
  });
  return markers;
}

/**
 * Strictly monotonic DP sequence aligner: matches Slide 0..N-1 to timestamped transcript chunks
 * using title-boosted token overlap, then snaps every slide cut to the nearest acoustic silence valley.
 */
export function alignSlidesToTranscript(
  slides: SlideSyncInput[],
  transcript: TtsTimedSegment[],
  silences: SilenceRange[],
  totalDurationSec: number,
): SlideMarker[] {
  if (slides.length === 0) return [];
  if (transcript.length === 0 || slides.length === 1) {
    return estimateSlideTimingsByWeight(slides, silences, totalDurationSec);
  }

  const N = slides.length;
  const M = transcript.length;

  const slideTitleTokens = slides.map((s) => new Set(contentTokens(s.title)));
  const slideBodyTokens = slides.map((s) => new Set(contentTokens(`${s.text} ${s.notes ?? ''}`)));
  const segTokens = transcript.map((seg) => contentTokens(seg.text));

  // Score matrix: how strongly segment j signals the start of slide i
  const scoreMat: number[][] = Array.from({ length: N }, (_, i) => {
    const tSet = slideTitleTokens[i];
    const bSet = slideBodyTokens[i];
    const expectedJ = (i / Math.max(1, N)) * M;
    return Array.from({ length: M }, (_, j) => {
      const toks = segTokens[j];
      if (toks.length === 0) return -0.5;
      let s = 0;
      const seen = new Set<string>();
      for (const tok of toks) {
        if (seen.has(tok)) continue;
        seen.add(tok);
        if (tSet.has(tok)) s += 3.2;
        else if (bSet.has(tok)) s += 1.4;
      }
      // Also look ahead 1 segment so a slide transition split across two brief lines still scores strongly
      if (j + 1 < M) {
        for (const tok of segTokens[j + 1]) {
          if (seen.has(tok)) continue;
          seen.add(tok);
          if (tSet.has(tok)) s += 1.6;
          else if (bSet.has(tok)) s += 0.6;
        }
      }
      // Soft prior toward proportional order so ambiguous slides stay nicely distributed
      const normDist = Math.abs(j - expectedJ) / Math.max(1, M);
      const prior = -1.2 * normDist;
      return s + prior;
    });
  });

  // Dynamic programming enforcing strictly monotonic start indices: start[0] = 0, start[i] > start[i-1] (when M >= N)
  const NEG_INF = -1e9;
  const dp: number[][] = Array.from({ length: N }, () => new Array<number>(M).fill(NEG_INF));
  const parent: number[][] = Array.from({ length: N }, () => new Array<number>(M).fill(-1));
  dp[0][0] = scoreMat[0][0];

  const strictInc = M >= N;
  for (let i = 1; i < N; i++) {
    for (let j = strictInc ? i : 0; j < M; j++) {
      let bestPrev = NEG_INF;
      let bestK = -1;
      const maxK = strictInc ? j - 1 : j;
      for (let k = Math.max(0, strictInc ? i - 1 : 0); k <= maxK; k++) {
        if (dp[i - 1][k] > bestPrev) {
          bestPrev = dp[i - 1][k];
          bestK = k;
        }
      }
      if (bestK !== -1) {
        dp[i][j] = bestPrev + scoreMat[i][j];
        parent[i][j] = bestK;
      }
    }
  }

  // Backtrack optimal monotonically increasing segment start index for each slide
  let bestEndJ = Math.max(0, strictInc ? N - 1 : 0);
  for (let j = bestEndJ + 1; j < M; j++) {
    if (dp[N - 1][j] > dp[N - 1][bestEndJ]) bestEndJ = j;
  }
  const chosenJ = new Array<number>(N).fill(0);
  chosenJ[N - 1] = bestEndJ;
  for (let i = N - 1; i >= 1; i--) {
    chosenJ[i - 1] = Math.max(0, parent[i][chosenJ[i]]);
  }

  const markers: SlideMarker[] = [];
  for (let i = 0; i < N; i++) {
    if (i === 0) {
      markers.push({ slideId: slides[i].id, order: 0, startSec: 0, confidence: 'ai', reason: 'Deck opening' });
      continue;
    }
    const seg = transcript[chosenJ[i]];
    const rawStart = seg ? seg.startOffsetSec : (i / N) * totalDurationSec;
    const minBound = markers[i - 1].startSec + 1.2;
    const maxBound = Math.max(minBound, totalDurationSec - (N - i) * 1.0);
    const snapped = snapToNearestSilence(rawStart, silences, 1.4);
    const rawScore = scoreMat[i][chosenJ[i]];
    markers.push({
      slideId: slides[i].id,
      order: i,
      startSec: Number(Math.max(minBound, Math.min(maxBound, snapped)).toFixed(3)),
      confidence: rawScore >= 1.5 ? 'ai' : 'heuristic',
      reason: seg ? `Matched "${seg.text.slice(0, 44)}"` : 'Sequence estimate',
    });
  }

  return markers;
}

// ---------- Browser Audio Decoding + Gemini Multimodal Transcription ----------

export async function decodeAudioFileToMonoPcm(
  file: Blob,
  targetSampleRate = 24000,
): Promise<{ samples: Float32Array; sampleRate: number; durationSec: number }> {
  const arrBuf = await file.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrBuf.slice(0));
    const channels = decoded.numberOfChannels;
    const length = decoded.length;
    const mono = new Float32Array(length);
    for (let c = 0; c < channels; c++) {
      const ch = decoded.getChannelData(c);
      for (let i = 0; i < length; i++) mono[i] += ch[i] / channels;
    }

    if (decoded.sampleRate === targetSampleRate) {
      return { samples: mono, sampleRate: targetSampleRate, durationSec: length / targetSampleRate };
    }

    // Linear resample to targetSampleRate for compact memory & fast mastering
    const outLen = Math.max(1, Math.round((length * targetSampleRate) / decoded.sampleRate));
    const resampled = new Float32Array(outLen);
    const ratio = decoded.sampleRate / targetSampleRate;
    for (let i = 0; i < outLen; i++) {
      const src = i * ratio;
      const i0 = Math.floor(src);
      const frac = src - i0;
      const s0 = mono[Math.min(length - 1, i0)];
      const s1 = mono[Math.min(length - 1, i0 + 1)];
      resampled[i] = s0 + (s1 - s0) * frac;
    }
    return { samples: resampled, sampleRate: targetSampleRate, durationSec: outLen / targetSampleRate };
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

function downsampleForTranscription(samples: Float32Array, sampleRate: number, outRate = 12000): Float32Array {
  if (sampleRate <= outRate) return samples;
  const outLen = Math.max(1, Math.round((samples.length * outRate) / sampleRate));
  const out = new Float32Array(outLen);
  const ratio = sampleRate / outRate;
  for (let i = 0; i < outLen; i++) {
    out[i] = samples[Math.min(samples.length - 1, Math.floor(i * ratio))];
  }
  return out;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(new Error('Failed to encode audio chunk'));
    reader.readAsDataURL(blob);
  });
}

export async function transcribeAudioWithGemini(params: {
  samples: Float32Array;
  sampleRate: number;
  apiKey: string;
  slideTitles?: string[];
  onProgress?: (pct: number, message: string) => void;
}): Promise<TtsTimedSegment[]> {
  const { samples, sampleRate, apiKey, slideTitles, onProgress } = params;
  const key = apiKey.trim();
  if (!key) throw new Error('Enter your Gemini API key for AI audio transcription.');

  const ai = new GoogleGenAI({ apiKey: key });
  const totalSec = samples.length / sampleRate;
  const chunkSec = 180; // 3-min chunks at 12kHz mono = ~4.3 MB WAV (~5.7 MB base64), well within Gemini inline limits
  const numChunks = Math.max(1, Math.ceil(totalSec / chunkSec));
  const allSegments: TtsTimedSegment[] = [];

  for (let c = 0; c < numChunks; c++) {
    const startSec = c * chunkSec;
    const endSec = Math.min(totalSec, (c + 1) * chunkSec);
    onProgress?.(Math.round((c / numChunks) * 88) + 5, `Transcribing audio part ${c + 1} of ${numChunks}...`);

    const sIdx = Math.round(startSec * sampleRate);
    const eIdx = Math.min(samples.length, Math.round(endSec * sampleRate));
    const slice = samples.subarray(sIdx, eIdx);
    const compact = downsampleForTranscription(slice, sampleRate, 12000);
    const wavBlob = encodeFloat32ToWavBlob(compact, 12000);
    const b64 = await blobToBase64(wavBlob);

    const contextHint =
      slideTitles && slideTitles.length > 0
        ? `Slide deck topics for spelling reference: ${slideTitles.slice(0, 25).join(' | ')}`
        : '';

    const resp = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [
        {
          parts: [
            { inlineData: { mimeType: 'audio/wav', data: b64 } },
            {
              text: `Transcribe this educational voiceover accurately into short sentence/clause segments with timestamps relative to the START of this audio clip (0.0 to ${(endSec - startSec).toFixed(1)} seconds). Keep natural restarts/retakes verbatim if spoken so they can be reviewed and trimmed. ${contextHint}`,
            },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            segments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  startSec: { type: Type.NUMBER },
                  endSec: { type: Type.NUMBER },
                  text: { type: Type.STRING },
                },
                required: ['startSec', 'endSec', 'text'],
              },
            },
          },
          required: ['segments'],
        },
      },
    });

    const txt = resp.text?.trim();
    if (!txt) continue;
    const parsed = JSON.parse(txt) as { segments?: Array<{ startSec: number; endSec: number; text: string }> };
    const chunkDur = endSec - startSec;
    for (const seg of parsed.segments ?? []) {
      const cleanTxt = (seg.text || '').trim();
      if (!cleanTxt) continue;
      const rs = Math.max(0, Math.min(chunkDur - 0.1, Number(seg.startSec) || 0));
      const re = Math.max(rs + 0.15, Math.min(chunkDur, Number(seg.endSec) || rs + 1.5));
      allSegments.push({
        text: cleanTxt,
        startOffsetSec: Number((startSec + rs).toFixed(3)),
        endOffsetSec: Number((startSec + re).toFixed(3)),
      });
    }
  }

  onProgress?.(100, `Transcribed ${allSegments.length} timestamped segments.`);
  return allSegments;
}

// ---------- Per-Slide Bulk Matching, Head/Tail Trimming & Stitching ----------

export interface NamedAudioItem {
  id: string;
  name: string;
}

export interface BulkAudioMatchResult<T extends NamedAudioItem> {
  assignedBySlideId: Record<string, T | undefined>;
  matchReasonBySlideId: Record<string, 'number' | 'keyword' | 'order' | 'missing'>;
  unmatchedFiles: T[];
  missingSlideIds: string[];
}

/**
 * Extracts an intentional 1-based slide number from common recording filenames:
 * - "1.m4a", "02.mp3", "10_intro.wav"
 * - "slide_3.wav", "Slide-12.m4a", "page 05.mp3", "p7.wav"
 * - "Recording (12).m4a", "Audio (4).ogg"
 * Ignores years or out-of-range integers (> maxSlide).
 */
export function extractSlideNumberFromFileName(fileName: string, maxSlide: number): number | null {
  const stem = fileName.replace(/\.[^.]+$/, '').trim();
  if (!stem || maxSlide < 1) return null;

  const isValid = (n: number) => Number.isInteger(n) && n >= 1 && n <= maxSlide;

  // 1. Explicit slide/page/part prefix: "slide_3", "page-10", "s04", "p2"
  const explicit = stem.match(/(?:^|[\s._-])(?:slide|page|part|scene|s|p)[\s._-]*0*(\d{1,4})(?:$|[\s._-])/i);
  if (explicit) {
    const n = parseInt(explicit[1], 10);
    if (isValid(n)) return n;
  }

  // 2. Pure number or leading number: "1", "02", "03_intro", "12-roadmap"
  const leading = stem.match(/^0*(\d{1,4})(?:$|[\s._-])/);
  if (leading) {
    const n = parseInt(leading[1], 10);
    if (isValid(n)) return n;
  }

  // 3. Parenthesized recorder index: "Recording (12)"
  const paren = stem.match(/\(0*(\d{1,4})\)\s*$/);
  if (paren) {
    const n = parseInt(paren[1], 10);
    if (isValid(n)) return n;
  }

  // 4. Trailing standalone number: "intro_2", "topic 5"
  const trailing = stem.match(/[\s._-]0*(\d{1,4})$/);
  if (trailing) {
    const n = parseInt(trailing[1], 10);
    if (isValid(n)) return n;
  }

  return null;
}

function naturalAudioCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Matches bulk-uploaded audio clips to slides using 3 deterministic passes:
 *  1. Exact slide number extracted from filename (`1.m4a`, `slide_2.wav`, `Recording (3).m4a`)
 *  2. Filename keyword overlap against slide title/text (when unnumbered, e.g. `roadmap.m4a`)
 *  3. Natural filename order filling remaining empty slides
 */
export function matchBulkAudioFilesToSlides<T extends NamedAudioItem>(
  files: T[],
  slides: SlideSyncInput[],
): BulkAudioMatchResult<T> {
  const assignedBySlideId: Record<string, T | undefined> = {};
  const matchReasonBySlideId: Record<string, 'number' | 'keyword' | 'order' | 'missing'> = {};
  const usedFileIds = new Set<string>();
  const sortedFiles = [...files].sort((a, b) => naturalAudioCompare(a.name, b.name));

  // Pass 1: Explicit/leading/trailing slide number
  for (const f of sortedFiles) {
    const num = extractSlideNumberFromFileName(f.name, slides.length);
    if (num !== null) {
      const targetSlide = slides[num - 1];
      if (targetSlide && !assignedBySlideId[targetSlide.id]) {
        assignedBySlideId[targetSlide.id] = f;
        matchReasonBySlideId[targetSlide.id] = 'number';
        usedFileIds.add(f.id);
      }
    }
  }

  // Pass 2: Keyword overlap against slide title/text for remaining unnumbered files
  const remainingKeywordFiles = sortedFiles.filter((f) => !usedFileIds.has(f.id));
  for (const f of remainingKeywordFiles) {
    const stem = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    const fToks = contentTokens(stem);
    if (fToks.length === 0) continue;

    let bestSlide: SlideSyncInput | null = null;
    let bestScore = 0;
    for (const s of slides) {
      if (assignedBySlideId[s.id]) continue;
      const tSet = new Set(contentTokens(s.title));
      const bSet = new Set(contentTokens(`${s.text} ${s.notes ?? ''}`));
      let score = 0;
      for (const tok of fToks) {
        if (tSet.has(tok)) score += 3;
        else if (bSet.has(tok)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestSlide = s;
      }
    }
    if (bestSlide && bestScore >= 2) {
      assignedBySlideId[bestSlide.id] = f;
      matchReasonBySlideId[bestSlide.id] = 'keyword';
      usedFileIds.add(f.id);
    }
  }

  // Pass 3: Natural filename order fill for any remaining slides & clips
  const leftoverFiles = sortedFiles.filter((f) => !usedFileIds.has(f.id));
  let leftoverIdx = 0;
  for (const s of slides) {
    if (assignedBySlideId[s.id]) continue;
    if (leftoverIdx < leftoverFiles.length) {
      const f = leftoverFiles[leftoverIdx++];
      assignedBySlideId[s.id] = f;
      matchReasonBySlideId[s.id] = 'order';
      usedFileIds.add(f.id);
    } else {
      matchReasonBySlideId[s.id] = 'missing';
    }
  }

  const unmatchedFiles = sortedFiles.filter((f) => !usedFileIds.has(f.id));
  const missingSlideIds = slides.filter((s) => !assignedBySlideId[s.id]).map((s) => s.id);
  return { assignedBySlideId, matchReasonBySlideId, unmatchedFiles, missingSlideIds };
}

/**
 * Trims awkward click/dead-air silence at the very beginning and end of a per-slide clip
 * while keeping smooth fade padding (default 80ms) and preserving the speech interior 100%.
 */
export function trimHeadTailSilencePcm(
  samples: Float32Array,
  sampleRate: number,
  options?: { padSec?: number; relativeMarginDb?: number },
): Float32Array {
  if (samples.length < Math.round(sampleRate * 0.25)) return samples;
  const padSamples = Math.round((options?.padSec ?? 0.08) * sampleRate);
  const hop = Math.max(128, Math.round(sampleRate * 0.015));
  const stats = measureRecordingLoudness(samples, sampleRate);
  const threshDb = Math.max(-46, Math.min(-24, stats.activeRmsDb - (options?.relativeMarginDb ?? 18)));
  const thresh = Math.pow(10, threshDb / 20);

  let firstActive = 0;
  let foundStart = false;
  for (let i = 0; i < samples.length; i += hop) {
    const end = Math.min(samples.length, i + hop);
    let sq = 0;
    for (let j = i; j < end; j++) sq += samples[j] * samples[j];
    if (Math.sqrt(sq / Math.max(1, end - i)) >= thresh) {
      firstActive = i;
      foundStart = true;
      break;
    }
  }
  if (!foundStart) return samples;

  let lastActive = samples.length;
  for (let i = Math.max(firstActive, samples.length - hop); i >= firstActive; i -= hop) {
    const end = Math.min(samples.length, i + hop);
    let sq = 0;
    for (let j = i; j < end; j++) sq += samples[j] * samples[j];
    if (Math.sqrt(sq / Math.max(1, end - i)) >= thresh) {
      lastActive = end;
      break;
    }
  }

  const startIdx = Math.max(0, firstActive - padSamples);
  const endIdx = Math.min(samples.length, lastActive + padSamples);
  if (endIdx - startIdx < Math.round(sampleRate * 0.15)) return samples;

  const sliced = samples.slice(startIdx, endIdx);
  const fade = Math.min(Math.round(sampleRate * 0.01), Math.floor(sliced.length / 4));
  for (let i = 0; i < fade; i++) {
    const w = i / Math.max(1, fade);
    sliced[i] *= w;
    sliced[sliced.length - 1 - i] *= w;
  }
  return sliced;
}

export interface PerSlideAudioStitchItem {
  slideId: string;
  order: number;
  samples: Float32Array | null; // null = silent slide hold
  silentHoldSec?: number;
}

export function concatenatePerSlideAudioWithGaps(
  items: PerSlideAudioStitchItem[],
  sampleRate: number,
  gapSec = 0.5,
): {
  samples: Float32Array;
  totalDurationSec: number;
  markers: SlideMarker[];
} {
  const safeGapSamples = Math.max(0, Math.round(gapSec * sampleRate));
  const chunks: Float32Array[] = [];
  const markers: SlideMarker[] = [];
  let cursorSamples = 0;

  items.forEach((item, idx) => {
    const startSec = Number((cursorSamples / sampleRate).toFixed(3));
    markers.push({
      slideId: item.slideId,
      order: item.order,
      startSec,
      confidence: 'manual',
      reason: item.samples ? 'Per-slide clip' : `Silent hold (${item.silentHoldSec ?? 4}s)`,
    });

    if (item.samples && item.samples.length > 0) {
      chunks.push(item.samples);
      cursorSamples += item.samples.length;
    } else {
      const holdLen = Math.max(Math.round(sampleRate * 1.0), Math.round((item.silentHoldSec ?? 4) * sampleRate));
      chunks.push(new Float32Array(holdLen));
      cursorSamples += holdLen;
    }

    if (idx < items.length - 1 && safeGapSamples > 0) {
      chunks.push(new Float32Array(safeGapSamples));
      cursorSamples += safeGapSamples;
    }
  });

  const merged = new Float32Array(cursorSamples);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.length;
  }

  return {
    samples: merged,
    totalDurationSec: cursorSamples / sampleRate,
    markers,
  };
}
