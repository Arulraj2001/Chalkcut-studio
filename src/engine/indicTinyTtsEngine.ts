/**
 * Browser ONNX Neural Runtime for Indic Tiny TTS (Matcha Flow-Matching + 24 kHz Vocos).
 *
 * Runs `sulabhkatiyar/indic-tiny-tts-tamil` (ta_M / ta_F) and `sulabhkatiyar/indic-tiny-tts-hindi` (hi_M / hi_F)
 * 100% locally in the browser using `onnxruntime-web` and OPFS caching.
 * Reuses the shared `vocos-mel-24khz` ONNX graph across Hindi and Tamil models.
 */

import * as ort from 'onnxruntime-web/wasm';
import { fetchBlobWithProgress, getPiperOpfsDir, readOpfsBlob, writeOpfsBlob } from './opfsStorage';

export interface IndicTinyConfig {
  language: 'ta' | 'hi';
  sample_rate: number;
  voices: Record<string, string>;
  mel_stats: [number, number];
  vocab: {
    mode: string;
    add_blank: boolean;
    symbols: string[];
  };
  synthesis: {
    n_timesteps: number;
    temperature: number;
    style: string;
    sentence_pause_s: number;
    length_scale: Record<string, number>;
  };
  ids: {
    language: number;
    speakers: Record<string, number>;
    styles: Record<string, number>;
  };
  vocoder: {
    head: {
      n_fft: number;
      hop_length: number;
      padding: string;
    };
  };
}

interface IndicRuntimeEntry {
  config: IndicTinyConfig;
  textEncoder: ort.InferenceSession;
  flowDecoder: ort.InferenceSession;
  vocoder: ort.InferenceSession;
  tokenMap: Map<string, number>;
}

const ONNX_WASM_BASE = 'https://cdnjs.cloudflare.com/ajax/libs/onnxruntime-web/1.18.0/';
const SHARED_VOCODER_OPFS = 'vocos-mel-24khz.onnx';
const runtimeCache = new Map<string, IndicRuntimeEntry>();

function torchLinspace(start: number, end: number, steps: number): Float32Array {
  const out = new Float32Array(steps);
  if (steps <= 1) {
    if (steps === 1) out[0] = start;
    return out;
  }
  const step = (end - start) / (steps - 1);
  const half = Math.floor(steps / 2);
  for (let i = 0; i < steps; i++) {
    out[i] = i < half ? start + step * i : end - step * (steps - 1 - i);
  }
  return out;
}

function sampleStandardNormal(length: number): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 2) {
    const u1 = Math.max(1e-7, Math.random());
    const u2 = Math.random();
    const mag = Math.sqrt(-2.0 * Math.log(u1));
    const z0 = mag * Math.cos(2.0 * Math.PI * u2);
    const z1 = mag * Math.sin(2.0 * Math.PI * u2);
    out[i] = z0;
    if (i + 1 < length) out[i + 1] = z1;
  }
  return out;
}

/**
 * Exact 1D Complex IFFT for Hermitian-symmetric 1024-pt real spectrum -> time-domain Float64 array.
 * Exported for unit verification against analytic cosine waveforms.
 */
export function irfft1024(real: Float32Array, imag: Float32Array, frameIdx: number, totalFrames: number): Float64Array {
  const N = 1024;
  const re = new Float64Array(N);
  const im = new Float64Array(N);

  const bins = N / 2 + 1; // 513
  for (let k = 0; k < bins; k++) {
    const srcOffset = k * totalFrames + frameIdx;
    const r = real[srcOffset] ?? 0;
    const j = imag[srcOffset] ?? 0;
    re[k] = r;
    im[k] = j;
    if (k > 0 && k < N / 2) {
      re[N - k] = r;
      im[N - k] = -j;
    }
  }

  // Bit-reversal permutation
  let j = 0;
  for (let i = 1; i < N; i++) {
    let bit = N >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      const ti = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = tr;
      im[j] = ti;
    }
  }

  // Iterative Cooley-Tukey radix-2 IFFT (+2*pi/len twiddle sign)
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >> 1;
    const angle = (2 * Math.PI) / len;
    const wLenR = Math.cos(angle);
    const wLenI = Math.sin(angle);
    for (let i = 0; i < N; i += len) {
      let wR = 1.0;
      let wI = 0.0;
      for (let k = 0; k < half; k++) {
        const uR = re[i + k];
        const uI = im[i + k];
        const vR = re[i + k + half] * wR - im[i + k + half] * wI;
        const vI = re[i + k + half] * wI + im[i + k + half] * wR;
        re[i + k] = uR + vR;
        im[i + k] = uI + vI;
        re[i + k + half] = uR - vR;
        im[i + k + half] = uI - vI;
        const nextR = wR * wLenR - wI * wLenI;
        wI = wR * wLenI + wI * wLenR;
        wR = nextR;
      }
    }
  }

  const invN = 1.0 / N;
  for (let i = 0; i < N; i++) {
    re[i] *= invN;
  }
  return re;
}

function vocosIstft(
  real: Float32Array,
  imag: Float32Array,
  frames: number,
  nFft = 1024,
  hop = 256,
  padding = 'center',
): Float32Array {
  if (frames <= 0) return new Float32Array(0);
  const window = new Float64Array(nFft);
  const winSq = new Float64Array(nFft);
  for (let i = 0; i < nFft; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / nFft);
    window[i] = w;
    winSq[i] = w * w;
  }

  const total = nFft + hop * (frames - 1);
  const y = new Float64Array(total);
  const env = new Float64Array(total);

  for (let t = 0; t < frames; t++) {
    const timeFrame = irfft1024(real, imag, t, frames);
    const base = t * hop;
    for (let i = 0; i < nFft; i++) {
      y[base + i] += timeFrame[i] * window[i];
      env[base + i] += winSq[i];
    }
  }

  const pad = padding === 'center' ? Math.floor(nFft / 2) : Math.floor((nFft - hop) / 2);
  const outLen = Math.max(0, total - 2 * pad);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const denom = env[pad + i];
    out[i] = denom > 1e-11 ? Math.max(-1, Math.min(1, y[pad + i] / denom)) : 0;
  }
  return out;
}

async function fetchModelPartWithProgress(
  url: string,
  label: string,
  onProgress?: (pct: number, msg: string) => void,
): Promise<Blob> {
  return fetchBlobWithProgress(url, (loaded, total) => {
    if (total > 0) {
      const pct = Math.min(95, Math.round((loaded / total) * 100));
      onProgress?.(pct, `Downloading ${label} (${pct}%)...`);
    }
  });
}

export async function isIndicTinyModelCached(repo: string): Promise<boolean> {
  const safeKey = repo.replace(/[^a-z0-9_-]+/gi, '_');
  const [enc, flow, voc] = await Promise.all([
    readOpfsBlob(`${safeKey}__text_encoder.onnx`),
    readOpfsBlob(`${safeKey}__flow_decoder.onnx`),
    readOpfsBlob(SHARED_VOCODER_OPFS),
  ]);
  return Boolean(enc && flow && voc);
}

export async function removeIndicTinyModel(repo: string): Promise<void> {
  runtimeCache.delete(repo);
  const safeKey = repo.replace(/[^a-z0-9_-]+/gi, '_');
  const dir = await getPiperOpfsDir(false);
  if (!dir) return;
  for (const fname of [
    `${safeKey}__config.json`,
    `${safeKey}__text_encoder.onnx`,
    `${safeKey}__flow_decoder.onnx`,
  ]) {
    await dir.removeEntry(fname).catch(() => undefined);
  }
}

export async function ensureIndicTinyCached(
  repo: string,
  label: string,
  onProgress?: (phase: 'downloading' | 'synthesizing', pct: number, msg: string) => void,
): Promise<{
  configBlob: Blob;
  encoderBlob: Blob;
  flowBlob: Blob;
  vocoderBlob: Blob;
}> {
  const baseUrl = `https://huggingface.co/${repo}/resolve/main`;
  const safeKey = repo.replace(/[^a-z0-9_-]+/gi, '_');

  let configBlob = await readOpfsBlob(`${safeKey}__config.json`);
  if (!configBlob) {
    configBlob = await fetchModelPartWithProgress(`${baseUrl}/config.json`, `${label} config`);
    await writeOpfsBlob(`${safeKey}__config.json`, configBlob);
  }

  let encoderBlob = await readOpfsBlob(`${safeKey}__text_encoder.onnx`);
  if (!encoderBlob) {
    onProgress?.('downloading', 5, `Downloading ${label} acoustic encoder (17 MB)...`);
    encoderBlob = await fetchModelPartWithProgress(`${baseUrl}/onnx/text_encoder.onnx`, `${label} encoder`, (p, m) =>
      onProgress?.('downloading', Math.round(p * 0.25), m),
    );
    await writeOpfsBlob(`${safeKey}__text_encoder.onnx`, encoderBlob);
  }

  let flowBlob = await readOpfsBlob(`${safeKey}__flow_decoder.onnx`);
  if (!flowBlob) {
    onProgress?.('downloading', 30, `Downloading ${label} flow decoder (19 MB)...`);
    flowBlob = await fetchModelPartWithProgress(`${baseUrl}/onnx/flow_decoder.onnx`, `${label} decoder`, (p, m) =>
      onProgress?.('downloading', 25 + Math.round(p * 0.25), m),
    );
    await writeOpfsBlob(`${safeKey}__flow_decoder.onnx`, flowBlob);
  }

  let vocoderBlob = await readOpfsBlob(SHARED_VOCODER_OPFS);
  if (!vocoderBlob) {
    onProgress?.('downloading', 55, `Downloading shared 24kHz Vocos neural vocoder (54 MB, cached once)...`);
    vocoderBlob = await fetchModelPartWithProgress(`${baseUrl}/onnx/vocoder.onnx`, '24kHz Vocos vocoder', (p, m) =>
      onProgress?.('downloading', 50 + Math.round(p * 0.45), m),
    );
    await writeOpfsBlob(SHARED_VOCODER_OPFS, vocoderBlob);
  }

  return { configBlob, encoderBlob, flowBlob, vocoderBlob };
}

async function getIndicRuntime(
  repo: string,
  label: string,
  onProgress?: (phase: 'downloading' | 'synthesizing', pct: number, msg: string) => void,
): Promise<IndicRuntimeEntry> {
  const cached = runtimeCache.get(repo);
  if (cached) return cached;

  if (ort.env?.wasm) {
    ort.env.wasm.wasmPaths = ONNX_WASM_BASE;
    const canThread = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
    ort.env.wasm.numThreads = canThread ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  }

  const { configBlob, encoderBlob, flowBlob, vocoderBlob } = await ensureIndicTinyCached(
    repo,
    label,
    onProgress,
  );
  const config = JSON.parse(await configBlob.text()) as IndicTinyConfig;
  const tokenMap = new Map<string, number>();
  config.vocab.symbols.forEach((sym, idx) => tokenMap.set(sym, idx));

  onProgress?.('synthesizing', 42, `Initializing ${label} 24kHz neural graphs...`);
  const [textEncoder, flowDecoder, vocoder] = await Promise.all([
    ort.InferenceSession.create(await encoderBlob.arrayBuffer(), { executionProviders: ['wasm'] }),
    ort.InferenceSession.create(await flowBlob.arrayBuffer(), { executionProviders: ['wasm'] }),
    ort.InferenceSession.create(await vocoderBlob.arrayBuffer(), { executionProviders: ['wasm'] }),
  ]);

  const entry: IndicRuntimeEntry = { config, textEncoder, flowDecoder, vocoder, tokenMap };
  runtimeCache.set(repo, entry);
  return entry;
}

function encodeChars(text: string, config: IndicTinyConfig, tokenMap: Map<string, number>): number[] {
  const normalized = text.normalize('NFC').trim();
  const ids: number[] = [];
  for (const ch of normalized) {
    const mapped = tokenMap.get(`c:${ch}`) ?? tokenMap.get('c: ') ?? 1;
    ids.push(mapped);
  }
  if (ids.length === 0) return [];
  if (!config.vocab.add_blank) return ids;

  const blanked = new Array<number>(2 * ids.length + 1).fill(0);
  for (let i = 0; i < ids.length; i++) {
    blanked[2 * i + 1] = ids[i];
  }
  return blanked;
}

/**
 * Synthesizes a single prosodic chunk via Matcha CFM + 24 kHz Vocos ONNX.
 */
export async function synthesizeIndicTinyChunk(params: {
  repo: string;
  voiceKey: 'male' | 'female';
  label: string;
  text: string;
  speed: number;
  onProgress?: (phase: 'downloading' | 'synthesizing', pct: number, msg: string) => void;
}): Promise<{ samples: Float32Array; sampleRate: number }> {
  const { repo, voiceKey, label, text, speed, onProgress } = params;
  const runtime = await getIndicRuntime(repo, label, onProgress);
  const { config, textEncoder, flowDecoder, vocoder, tokenMap } = runtime;

  const ids = encodeChars(text, config, tokenMap);
  if (ids.length === 0) {
    return { samples: new Float32Array(0), sampleRate: config.sample_rate || 24000 };
  }

  const spkName = config.voices[voiceKey] ?? config.voices.male ?? Object.values(config.voices)[0];
  const spkId = config.ids.speakers[spkName] ?? 0;
  const langId = config.ids.language ?? 0;
  const styleId = config.ids.styles[config.synthesis.style || 'read'] ?? 0;
  const baseLengthScale = config.synthesis.length_scale[spkName] ?? 1.0;
  const effectiveLengthScale = baseLengthScale / Math.max(0.75, Math.min(1.4, speed));

  const encOut = await textEncoder.run({
    tokens: new ort.Tensor('int64', BigInt64Array.from(ids.map((v) => BigInt(v))), [1, ids.length]),
    token_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    language: new ort.Tensor('int64', BigInt64Array.from([BigInt(langId)]), [1]),
    speaker: new ort.Tensor('int64', BigInt64Array.from([BigInt(spkId)]), [1]),
    style: new ort.Tensor('int64', BigInt64Array.from([BigInt(styleId)]), [1]),
  });

  const muX = encOut.mu_x.data as Float32Array;
  const muShape = encOut.mu_x.dims; // [1, C=100, Tx]
  const channels = muShape[1] || 100;
  const tx = muShape[2] || ids.length;
  const logw = encOut.logw.data as Float32Array;
  const condTensor = encOut.cond;

  // Compute monotonic phoneme/character frame alignment (w_ceil = ceil(exp(logw)) * length_scale)
  const wCeil = new Float32Array(tx);
  let totalDur = 0;
  for (let i = 0; i < tx; i++) {
    const dur = Math.ceil(Math.exp(logw[i])) * effectiveLengthScale;
    wCeil[i] = dur;
    totalDur += dur;
  }
  const yLen = Math.max(1, Math.floor(totalDur));
  if (yLen < 4) {
    return { samples: new Float32Array(0), sampleRate: config.sample_rate || 24000 };
  }
  const frameMultiple = 2;
  const yPad = Math.ceil(yLen / frameMultiple) * frameMultiple;

  const cum = new Float64Array(tx);
  let acc = 0;
  for (let i = 0; i < tx; i++) {
    acc += wCeil[i];
    cum[i] = acc;
  }

  const muY = new Float32Array(channels * yPad);
  const yMask = new Float32Array(yPad);
  let tokPtr = 0;
  for (let j = 0; j < yPad; j++) {
    while (tokPtr < tx - 1 && cum[tokPtr] <= j) {
      tokPtr++;
    }
    const valid = j < yLen && j < cum[tx - 1];
    yMask[j] = valid ? 1.0 : 0.0;
    if (valid) {
      for (let c = 0; c < channels; c++) {
        muY[c * yPad + j] = muX[c * tx + tokPtr];
      }
    }
  }

  const temp = config.synthesis.temperature || 0.667;
  let x = sampleStandardNormal(channels * yPad);
  for (let i = 0; i < x.length; i++) x[i] *= temp;

  const maskTensor = new ort.Tensor('float32', yMask, [1, 1, yPad]);
  const muTensor = new ort.Tensor('float32', muY, [1, channels, yPad]);
  const steps = Math.max(2, config.synthesis.n_timesteps || 4);
  const tSpan = torchLinspace(0.0, 1.0, steps + 1);

  for (let step = 0; step < steps; step++) {
    const tVal = tSpan[step];
    const dt = tSpan[step + 1] - tVal;
    const xTensor = new ort.Tensor('float32', x, [1, channels, yPad]);
    const tTensor = new ort.Tensor('float32', new Float32Array([tVal]), [1]);
    const decOut = await flowDecoder.run({
      x: xTensor,
      mask: maskTensor,
      mu: muTensor,
      t: tTensor,
      cond: condTensor,
    });
    const vel = decOut.v.data as Float32Array;
    const nextX = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) {
      nextX[i] = x[i] + dt * vel[i];
    }
    x = nextX;
  }

  // Slice valid frames [:, :, :yLen] & de-normalize log-mel
  const [melMean, melStd] = config.mel_stats;
  const mel = new Float32Array(channels * yLen);
  for (let c = 0; c < channels; c++) {
    for (let j = 0; j < yLen; j++) {
      mel[c * yLen + j] = x[c * yPad + j] * melStd + melMean;
    }
  }

  const vocOut = await vocoder.run({
    mel: new ort.Tensor('float32', mel, [1, channels, yLen]),
  });
  const real = vocOut.real.data as Float32Array;
  const imag = vocOut.imag.data as Float32Array;
  const samples = vocosIstft(
    real,
    imag,
    yLen,
    config.vocoder?.head?.n_fft || 1024,
    config.vocoder?.head?.hop_length || 256,
    config.vocoder?.head?.padding || 'center',
  );

  return { samples, sampleRate: config.sample_rate || 24000 };
}
