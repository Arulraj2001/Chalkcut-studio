import { GoogleGenAI } from '@google/genai';
import * as ort from 'onnxruntime-web/wasm';
import {
  changeWavSpeakingSpeed,
  decodePcmWavBuffer,
  encodeFloat32ToWavBlob,
  synthesizeOfflineCadenceNarration,
} from './audioSynth';
import {
  ensureIndicTinyCached,
  isIndicTinyModelCached,
  removeIndicTinyModel,
  synthesizeIndicTinyChunk,
} from './indicTinyTtsEngine';
import { fetchBlobWithProgress, getPiperOpfsDir, readOpfsBlob, writeOpfsBlob } from './opfsStorage';
import { buildProsodicBeats } from './ttsTextNormalizer';
import {
  applyProsodicPitchContour,
  getMasteringProfileForVoice,
  masterNarrationPcm,
} from './voiceMasteringDsp';
import type { TtsTimedSegment } from '../types/project';

export type VoiceGender = 'female' | 'male';
export type VoiceLangGroup = 'en' | 'hi' | 'ta';

export interface CuratedVoiceModel {
  id: string;
  modelKey: string;
  onnxPath: string;
  /** Optional direct URL override when hosted outside HuggingFace rhasspy/piper-voices. */
  onnxUrl?: string;
  configUrl?: string;
  /** Synthesis architecture ('piper' VITS 22.05kHz or 'indic-tiny' Matcha+Vocos 24kHz HD). */
  backend?: 'piper' | 'indic-tiny';
  indicRepo?: string;
  indicVoiceKey?: 'male' | 'female';
  speakerId: number;
  label: string;
  gender: VoiceGender;
  langGroup: VoiceLangGroup;
  language: string;
  languageCode: 'en-US' | 'en-GB' | 'en-IN' | 'hi-IN' | 'ta-IN';
  quality: 'low' | 'medium' | 'high';
  estimatedSizeMb: number;
  piperSupported: boolean;
  /** Optional stabilized VITS inference overrides for cleaner cadence & natural emphasis. */
  noiseScaleOverride?: number;
  noiseWOverride?: number;
  lengthScaleOverride?: number;
  /** Distinct Gemini Cloud TTS persona name when optional Gemini Cloud TTS key is enabled. */
  geminiVoiceName?: string;
  sampleSentence: string;
  notes: string;
}

const HF_PIPER_BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/main';
const ONNX_WASM_BASE = 'https://cdnjs.cloudflare.com/ajax/libs/onnxruntime-web/1.18.0/';
const PIPER_LOCAL_BASE = '/piper-wasm/piper_phonemize';
const PIPER_WASM_MIRRORS = [
  'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize',
  'https://unpkg.com/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize',
];

export const CURATED_VOICE_MODELS: CuratedVoiceModel[] = [
  // --- ENGLISH (US, UK & AUTHENTIC INDIAN ENGLISH FEMALE & MALE) ---
  {
    id: 'en_US-hfc_female-medium',
    modelKey: 'en_US-hfc_female-medium',
    onnxPath: 'en/en_US/hfc_female/medium/en_US-hfc_female-medium.onnx',
    speakerId: 0,
    label: 'HFC Female · US English (Female)',
    gender: 'female',
    langGroup: 'en',
    language: 'English (US)',
    languageCode: 'en-US',
    quality: 'medium',
    estimatedSizeMb: 60,
    piperSupported: true,
    sampleSentence: 'Welcome to ChalkCut Studio. Today we break down this topic clearly.',
    notes: 'Warm, articulate female educator voice cached locally in OPFS.',
  },
  {
    id: 'en_IN-vctk_p248-female',
    modelKey: 'en_GB-vctk-medium',
    onnxPath: 'en/en_GB/vctk/medium/en_GB-vctk-medium.onnx',
    speakerId: 87,
    label: 'Priya · Indian English Studio (Female)',
    gender: 'female',
    langGroup: 'en',
    language: 'English (IN)',
    languageCode: 'en-IN',
    quality: 'medium',
    estimatedSizeMb: 73,
    piperSupported: true,
    noiseScaleOverride: 0.60,
    noiseWOverride: 0.60,
    geminiVoiceName: 'Kore',
    sampleSentence: 'Namaste students! Today we will learn this concept clearly step by step.',
    notes: 'Authentic Indian-English female speaker (VCTK p248). Shares one 73 MB ONNX file with Vikram Male.',
  },
  {
    id: 'en_IN-l2arctic_svbi-female',
    modelKey: 'en_US-l2arctic-medium',
    onnxPath: 'en/en_US/l2arctic/medium/en_US-l2arctic-medium.onnx',
    speakerId: 2,
    label: 'Ananya · Indian English Warm (Female)',
    gender: 'female',
    langGroup: 'en',
    language: 'English (IN)',
    languageCode: 'en-IN',
    quality: 'medium',
    estimatedSizeMb: 73,
    piperSupported: true,
    noiseScaleOverride: 0.60,
    noiseWOverride: 0.60,
    geminiVoiceName: 'Aoede',
    sampleSentence: 'Let us carefully review the key formula and solved example together.',
    notes: 'Natural Hindi-L1 Indian English female teacher voice (L2-ARCTIC SVBI). Clear Indian syllable cadence.',
  },
  {
    id: 'en_IN-l2arctic_tni-female',
    modelKey: 'en_US-l2arctic-medium',
    onnxPath: 'en/en_US/l2arctic/medium/en_US-l2arctic-medium.onnx',
    speakerId: 9,
    label: 'Kavya · Indian English Classroom (Female)',
    gender: 'female',
    langGroup: 'en',
    language: 'English (IN)',
    languageCode: 'en-IN',
    quality: 'medium',
    estimatedSizeMb: 73,
    piperSupported: true,
    noiseScaleOverride: 0.60,
    noiseWOverride: 0.60,
    geminiVoiceName: 'Leda',
    sampleSentence: 'Notice the difference between both statements before choosing the correct option.',
    notes: 'Measured Indian-English female classroom voice (L2-ARCTIC TNI). Shares one model with Ananya, Arjun & Rohan.',
  },
  {
    id: 'en_US-lessac-medium',
    modelKey: 'en_US-lessac-medium',
    onnxPath: 'en/en_US/lessac/medium/en_US-lessac-medium.onnx',
    speakerId: 0,
    label: 'Lessac · US Studio (Female)',
    gender: 'female',
    langGroup: 'en',
    language: 'English (US)',
    languageCode: 'en-US',
    quality: 'medium',
    estimatedSizeMb: 60,
    piperSupported: true,
    sampleSentence: 'Welcome! Notice how each concept builds naturally onto the next.',
    notes: 'Balanced studio narration tone ideal for explainers and tutorials.',
  },
  {
    id: 'en_US-amy-medium',
    modelKey: 'en_US-amy-medium',
    onnxPath: 'en/en_US/amy/medium/en_US-amy-medium.onnx',
    speakerId: 0,
    label: 'Amy · US Friendly (Female)',
    gender: 'female',
    langGroup: 'en',
    language: 'English (US)',
    languageCode: 'en-US',
    quality: 'medium',
    estimatedSizeMb: 60,
    piperSupported: true,
    sampleSentence: 'Let us walk through this visual example together step by step.',
    notes: 'Bright, approachable female classroom tone.',
  },
  {
    id: 'en_GB-alba-medium',
    modelKey: 'en_GB-alba-medium',
    onnxPath: 'en/en_GB/alba/medium/en_GB-alba-medium.onnx',
    speakerId: 0,
    label: 'Alba · UK English (Female)',
    gender: 'female',
    langGroup: 'en',
    language: 'English (UK)',
    languageCode: 'en-GB',
    quality: 'medium',
    estimatedSizeMb: 60,
    piperSupported: true,
    sampleSentence: 'Hello learners! Here is a clear visual overview of key principles.',
    notes: 'Crisp British English articulation for academic lessons.',
  },
  {
    id: 'en_US-hfc_male-medium',
    modelKey: 'en_US-hfc_male-medium',
    onnxPath: 'en/en_US/hfc_male/medium/en_US-hfc_male-medium.onnx',
    speakerId: 0,
    label: 'HFC Male · US English (Male)',
    gender: 'male',
    langGroup: 'en',
    language: 'English (US)',
    languageCode: 'en-US',
    quality: 'medium',
    estimatedSizeMb: 60,
    piperSupported: true,
    noiseScaleOverride: 0.60,
    noiseWOverride: 0.62,
    geminiVoiceName: 'Orus',
    sampleSentence: 'Welcome back to class! Focus carefully on the highlighted steps.',
    notes: 'Clear, steady male instructor voice for long lessons.',
  },
  {
    id: 'en_US-joe-medium',
    modelKey: 'en_US-joe-medium',
    onnxPath: 'en/en_US/joe/medium/en_US-joe-medium.onnx',
    speakerId: 0,
    label: 'Joe · US Deep Tone (Male)',
    gender: 'male',
    langGroup: 'en',
    language: 'English (US)',
    languageCode: 'en-US',
    quality: 'medium',
    estimatedSizeMb: 60,
    piperSupported: true,
    noiseScaleOverride: 0.60,
    noiseWOverride: 0.60,
    geminiVoiceName: 'Charon',
    sampleSentence: 'In this section, we compare core formulas and problem shortcuts.',
    notes: 'Deep documentary-style US male voice (~93 Hz).',
  },
  {
    id: 'en_US-ryan-medium',
    modelKey: 'en_US-ryan-medium',
    onnxPath: 'en/en_US/ryan/medium/en_US-ryan-medium.onnx',
    speakerId: 0,
    label: 'Ryan · US Light Tenor (Male)',
    gender: 'male',
    langGroup: 'en',
    language: 'English (US)',
    languageCode: 'en-US',
    quality: 'medium',
    estimatedSizeMb: 60,
    piperSupported: true,
    noiseScaleOverride: 0.60,
    noiseWOverride: 0.60,
    geminiVoiceName: 'Puck',
    sampleSentence: 'Let us test our understanding with a quick practice question.',
    notes: 'Higher-pitched conversational US male voice (~162 Hz); pick Joe or HFC Male for a deeper baritone.',
  },
  {
    id: 'en_US-kusal-medium',
    modelKey: 'en_US-kusal-medium',
    onnxPath: 'en/en_US/kusal/medium/en_US-kusal-medium.onnx',
    speakerId: 0,
    label: 'Kusal · Indian English (Male)',
    gender: 'male',
    langGroup: 'en',
    language: 'English (IN)',
    languageCode: 'en-IN',
    quality: 'medium',
    estimatedSizeMb: 60,
    piperSupported: true,
    noiseScaleOverride: 0.60,
    noiseWOverride: 0.60,
    geminiVoiceName: 'Orus',
    sampleSentence: 'Hello students! Let us solve this reasoning and aptitude problem cleanly.',
    notes: 'Natural Indian-English accent tailored for competitive exam coaching (~111 Hz).',
  },
  {
    id: 'en_IN-vctk_p251-male',
    modelKey: 'en_GB-vctk-medium',
    onnxPath: 'en/en_GB/vctk/medium/en_GB-vctk-medium.onnx',
    speakerId: 92,
    label: 'Vikram · Indian English Studio (Male)',
    gender: 'male',
    langGroup: 'en',
    language: 'English (IN)',
    languageCode: 'en-IN',
    quality: 'medium',
    estimatedSizeMb: 73,
    piperSupported: true,
    noiseScaleOverride: 0.60,
    noiseWOverride: 0.60,
    geminiVoiceName: 'Charon',
    sampleSentence: 'Welcome back to class! Let us crack this exam question with a fast shortcut.',
    notes: 'Authentic Indian-English male narrator (VCTK p251). Shares the VCTK ONNX file with Priya Female.',
  },
  {
    id: 'en_IN-l2arctic_rrbi-male',
    modelKey: 'en_US-l2arctic-medium',
    onnxPath: 'en/en_US/l2arctic/medium/en_US-l2arctic-medium.onnx',
    speakerId: 19,
    label: 'Arjun · Indian English Clear (Male)',
    gender: 'male',
    langGroup: 'en',
    language: 'English (IN)',
    languageCode: 'en-IN',
    quality: 'medium',
    estimatedSizeMb: 73,
    piperSupported: true,
    noiseScaleOverride: 0.60,
    noiseWOverride: 0.60,
    geminiVoiceName: 'Orus',
    sampleSentence: 'First, identify the given values and apply the ratio formula directly.',
    notes: 'Clear Hindi-L1 Indian English male coaching voice (L2-ARCTIC RRBI). Easy for Indian students to follow.',
  },
  {
    id: 'en_IN-l2arctic_asi-male',
    modelKey: 'en_US-l2arctic-medium',
    onnxPath: 'en/en_US/l2arctic/medium/en_US-l2arctic-medium.onnx',
    speakerId: 10,
    label: 'Rohan · Indian English Deep (Male)',
    gender: 'male',
    langGroup: 'en',
    language: 'English (IN)',
    languageCode: 'en-IN',
    quality: 'medium',
    estimatedSizeMb: 73,
    piperSupported: true,
    noiseScaleOverride: 0.60,
    noiseWOverride: 0.60,
    geminiVoiceName: 'Fenrir',
    sampleSentence: 'Pay close attention to this rule so you never lose marks on tricky options.',
    notes: 'Steady Indian-English male educator voice (L2-ARCTIC ASI). Shares L2-ARCTIC weights with Arjun, Ananya & Kavya.',
  },
  {
    id: 'en_GB-alan-medium',
    modelKey: 'en_GB-alan-medium',
    onnxPath: 'en/en_GB/alan/medium/en_GB-alan-medium.onnx',
    speakerId: 0,
    label: 'Alan · UK English (Male)',
    gender: 'male',
    langGroup: 'en',
    language: 'English (UK)',
    languageCode: 'en-GB',
    quality: 'medium',
    estimatedSizeMb: 60,
    piperSupported: true,
    noiseScaleOverride: 0.60,
    noiseWOverride: 0.60,
    geminiVoiceName: 'Fenrir',
    sampleSentence: 'Today we examine historical milestones along this timeline.',
    notes: 'Measured British male narrator (~100 Hz).',
  },

  // --- HINDI (24kHz INDIC STUDIO + PIPER NEURAL ONNX) ---
  {
    id: 'hi_IN-indic_tiny-male',
    modelKey: 'sulabhkatiyar_indic_tiny_tts_hindi',
    onnxPath: 'indic-tiny-tts-hindi/hi_M',
    backend: 'indic-tiny',
    indicRepo: 'sulabhkatiyar/indic-tiny-tts-hindi',
    indicVoiceKey: 'male',
    speakerId: 3,
    label: 'Aarav · हिन्दी Studio HD 24kHz (Male)',
    gender: 'male',
    langGroup: 'hi',
    language: 'Hindi (हिन्दी)',
    languageCode: 'hi-IN',
    quality: 'high',
    estimatedSizeMb: 37,
    piperSupported: true,
    geminiVoiceName: 'Orus',
    sampleSentence: 'नमस्ते विद्यार्थियों, आज हम कंप्यूटर और तर्कशक्ति के मुख्य सिद्धांत विस्तार से समझेंगे।',
    notes: '24kHz Indic-Tiny Matcha+Vocos neural Hindi male (1.6% CER, shares one 54 MB Vocos vocoder across Hindi & Tamil).',
  },
  {
    id: 'hi_IN-pratham-medium',
    modelKey: 'hi_IN-pratham-medium',
    onnxPath: 'hi/hi_IN/pratham/medium/hi_IN-pratham-medium.onnx',
    speakerId: 0,
    label: 'Pratham · हिन्दी Deep (Male)',
    gender: 'male',
    langGroup: 'hi',
    language: 'Hindi (हिन्दी)',
    languageCode: 'hi-IN',
    quality: 'medium',
    estimatedSizeMb: 61,
    piperSupported: true,
    noiseScaleOverride: 0.60,
    noiseWOverride: 0.60,
    lengthScaleOverride: 1.04,
    geminiVoiceName: 'Charon',
    sampleSentence: 'नमस्ते विद्यार्थियों, आज के पाठ में आपका स्वागत है।',
    notes: 'Clear native Hindi baritone (~103 Hz) tuned with stabilized cadence & classroom EQ.',
  },
  {
    id: 'hi_IN-rohan-medium',
    modelKey: 'hi_IN-rohan-medium',
    onnxPath: 'hi/hi_IN/rohan/medium/hi_IN-rohan-medium.onnx',
    speakerId: 0,
    label: 'Rohan · हिन्दी Balanced (Male)',
    gender: 'male',
    langGroup: 'hi',
    language: 'Hindi (हिन्दी)',
    languageCode: 'hi-IN',
    quality: 'medium',
    estimatedSizeMb: 60,
    piperSupported: true,
    noiseScaleOverride: 0.46,
    noiseWOverride: 0.28,
    lengthScaleOverride: 1.03,
    geminiVoiceName: 'Puck',
    sampleSentence: 'आइए इस महत्वपूर्ण विषय को आसान चरणों में समझते हैं।',
    notes: 'Natural Hindi male voice with PSOLA pitch-ceiling guard preventing high-pitch spikes.',
  },
  {
    id: 'hi_IN-indic_tiny-female',
    modelKey: 'sulabhkatiyar_indic_tiny_tts_hindi',
    onnxPath: 'indic-tiny-tts-hindi/hi_F',
    backend: 'indic-tiny',
    indicRepo: 'sulabhkatiyar/indic-tiny-tts-hindi',
    indicVoiceKey: 'female',
    speakerId: 2,
    label: 'Ananya · हिन्दी Studio HD 24kHz (Female)',
    gender: 'female',
    langGroup: 'hi',
    language: 'Hindi (हिन्दी)',
    languageCode: 'hi-IN',
    quality: 'high',
    estimatedSizeMb: 37,
    piperSupported: true,
    geminiVoiceName: 'Aoede',
    sampleSentence: 'नमस्ते, इस महत्वपूर्ण अध्याय के हर चरण को स्पष्ट रूप से देखें।',
    notes: '24kHz Indic-Tiny Matcha+Vocos neural Hindi female speaker.',
  },
  {
    id: 'hi_IN-priyamvada-medium',
    modelKey: 'hi_IN-priyamvada-medium',
    onnxPath: 'hi/hi_IN/priyamvada/medium/hi_IN-priyamvada-medium.onnx',
    speakerId: 0,
    label: 'Priyamvada · हिन्दी (Female)',
    gender: 'female',
    langGroup: 'hi',
    language: 'Hindi (हिन्दी)',
    languageCode: 'hi-IN',
    quality: 'medium',
    estimatedSizeMb: 61,
    piperSupported: true,
    noiseScaleOverride: 0.60,
    noiseWOverride: 0.60,
    geminiVoiceName: 'Kore',
    sampleSentence: 'नमस्ते, इस अध्याय के मुख्य बिंदुओं को ध्यान से देखें।',
    notes: 'Clear native Hindi female neural ONNX model stored in OPFS.',
  },

  // --- TAMIL (24kHz INDIC STUDIO + NATIVE VALLUVAR + MULTI-SPEAKER ONNX) ---
  {
    id: 'ta_IN-google-medium#s0',
    modelKey: 'ta_IN-google-medium',
    onnxPath: 'ta/ta_IN/google/medium/ta_IN-google-medium.onnx',
    speakerId: 0,
    label: 'Kavitha · தமிழ் (Female)',
    gender: 'female',
    langGroup: 'ta',
    language: 'Tamil (தமிழ்)',
    languageCode: 'ta-IN',
    quality: 'medium',
    estimatedSizeMb: 73,
    piperSupported: true,
    noiseScaleOverride: 0.42,
    noiseWOverride: 0.30,
    geminiVoiceName: 'Kore',
    sampleSentence: 'வணக்கம் மாணவர்களே, இன்றைய பாடத்தை எளிமையாகக் கற்றுக்கொள்வோம்.',
    notes: 'Native Tamil female neural voice with classroom clarity mastering.',
  },
  {
    id: 'ta_IN-indic_tiny-female',
    modelKey: 'sulabhkatiyar_indic_tiny_tts_tamil',
    onnxPath: 'indic-tiny-tts-tamil/ta_F',
    backend: 'indic-tiny',
    indicRepo: 'sulabhkatiyar/indic-tiny-tts-tamil',
    indicVoiceKey: 'female',
    speakerId: 14,
    label: 'Nila · தமிழ் Studio HD 24kHz (Female)',
    gender: 'female',
    langGroup: 'ta',
    language: 'Tamil (தமிழ்)',
    languageCode: 'ta-IN',
    quality: 'high',
    estimatedSizeMb: 37,
    piperSupported: true,
    geminiVoiceName: 'Aoede',
    sampleSentence: 'வணக்கம் மாணவர்களே, இன்றைய பாடத்தின் முக்கிய கருத்துக்களைப் பார்ப்போம்.',
    notes: '24kHz Indic-Tiny Matcha+Vocos neural Tamil female (2.0% CER clarity).',
  },
  {
    id: 'ta_IN-google-medium#s5',
    modelKey: 'ta_IN-google-medium',
    onnxPath: 'ta/ta_IN/google/medium/ta_IN-google-medium.onnx',
    speakerId: 5,
    label: 'Meera · தமிழ் (Female 2)',
    gender: 'female',
    langGroup: 'ta',
    language: 'Tamil (தமிழ்)',
    languageCode: 'ta-IN',
    quality: 'medium',
    estimatedSizeMb: 73,
    piperSupported: true,
    noiseScaleOverride: 0.42,
    noiseWOverride: 0.30,
    geminiVoiceName: 'Aoede',
    sampleSentence: 'இந்தப் பகுதியில் உள்ள முக்கிய குறிப்புகளைப் பார்ப்போம்.',
    notes: 'Warm Tamil female alternate neural speaker.',
  },
  {
    id: 'ta_IN-indic_tiny-male',
    modelKey: 'sulabhkatiyar_indic_tiny_tts_tamil',
    onnxPath: 'indic-tiny-tts-tamil/ta_M',
    backend: 'indic-tiny',
    indicRepo: 'sulabhkatiyar/indic-tiny-tts-tamil',
    indicVoiceKey: 'male',
    speakerId: 15,
    label: 'Surya · தமிழ் Studio HD 24kHz (Male)',
    gender: 'male',
    langGroup: 'ta',
    language: 'Tamil (தமிழ்)',
    languageCode: 'ta-IN',
    quality: 'high',
    estimatedSizeMb: 37,
    piperSupported: true,
    geminiVoiceName: 'Charon',
    sampleSentence: 'வணக்கம் மாணவர்களே, இன்று நாம் கணினி மற்றும் முக்கிய பாடங்களைத் தெளிவாகக் கற்றுக்கொள்வோம்.',
    notes: 'Recommended native Tamil Male 24kHz Matcha+Vocos voice (2.0% CER, natural inflection & clean timbre).',
  },
  {
    id: 'ta_IN-ValluvarNeural-medium',
    modelKey: 'ta_IN-ValluvarNeural-medium',
    onnxPath: 'ta/ta_IN/valluvar/medium/ta_IN-ValluvarNeural-medium.onnx',
    onnxUrl: 'https://huggingface.co/Jeyaram-K/piper-tamil-voices/resolve/main/ta_IN-ValluvarNeural-medium/ta_IN-ValluvarNeural-medium.onnx',
    configUrl: 'https://huggingface.co/Jeyaram-K/piper-tamil-voices/resolve/main/ta_IN-ValluvarNeural-medium/ta_IN-ValluvarNeural-medium.onnx.json',
    speakerId: 0,
    label: 'Valluvar Neural · தமிழ் (Male)',
    gender: 'male',
    langGroup: 'ta',
    language: 'Tamil (தமிழ்)',
    languageCode: 'ta-IN',
    quality: 'medium',
    estimatedSizeMb: 61,
    piperSupported: true,
    noiseScaleOverride: 0.46,
    noiseWOverride: 0.36,
    lengthScaleOverride: 1.03,
    geminiVoiceName: 'Orus',
    sampleSentence: 'வணக்கம், இந்தப் பாடத்தின் முக்கிய கருத்துக்களை கவனமாகப் புரிந்துகொள்வோம்.',
    notes: 'Dedicated Tamil Male Piper ONNX model trained on Valluvar Neural speech + vocal mastering.',
  },
  {
    id: 'ta_IN-google-medium#s39',
    modelKey: 'ta_IN-google-medium',
    onnxPath: 'ta/ta_IN/google/medium/ta_IN-google-medium.onnx',
    speakerId: 39,
    label: 'Arjun · தமிழ் Deep (Male)',
    gender: 'male',
    langGroup: 'ta',
    language: 'Tamil (தமிழ்)',
    languageCode: 'ta-IN',
    quality: 'medium',
    estimatedSizeMb: 73,
    piperSupported: true,
    noiseScaleOverride: 0.40,
    noiseWOverride: 0.28,
    lengthScaleOverride: 1.05,
    geminiVoiceName: 'Fenrir',
    sampleSentence: 'வணக்கம், இந்த முக்கியமான தலைப்பை தெளிவாகப் புரிந்துகொள்வோம்.',
    notes: 'Deep Tamil male (~105 Hz) enhanced with masculine formant sculpting & presence EQ.',
  },
  {
    id: 'ta_IN-google-medium#s37',
    modelKey: 'ta_IN-google-medium',
    onnxPath: 'ta/ta_IN/google/medium/ta_IN-google-medium.onnx',
    speakerId: 37,
    label: 'Karthik · தமிழ் (Male 2)',
    gender: 'male',
    langGroup: 'ta',
    language: 'Tamil (தமிழ்)',
    languageCode: 'ta-IN',
    quality: 'medium',
    estimatedSizeMb: 73,
    piperSupported: true,
    noiseScaleOverride: 0.40,
    noiseWOverride: 0.28,
    lengthScaleOverride: 1.05,
    geminiVoiceName: 'Puck',
    sampleSentence: 'அடுத்த உதாரணத்தையும் பயிற்சி கேள்வியையும் கவனியுங்கள்.',
    notes: 'Measured Tamil male alternate (~119 Hz) with presence EQ & loudness mastering.',
  },
];

const LEGACY_VOICE_ALIASES: Record<string, string> = {
  'en_US-ryan-low': 'en_US-ryan-medium',
  'ta_IN-vits-medium': 'ta_IN-google-medium#s0',
  'ta_IN-google-medium#s23': 'ta_IN-google-medium#s39',
  'ta_IN-google-medium#s27': 'ta_IN-google-medium#s37',
};

export function resolveVoiceModel(voiceId: string): CuratedVoiceModel {
  const mappedId = LEGACY_VOICE_ALIASES[voiceId] ?? voiceId;
  return (
    CURATED_VOICE_MODELS.find((v) => v.id === mappedId) ??
    CURATED_VOICE_MODELS.find((v) => v.modelKey === mappedId) ??
    CURATED_VOICE_MODELS[0]
  );
}

export function getVoicesForLanguage(lang?: VoiceLangGroup): CuratedVoiceModel[] {
  if (!lang) return CURATED_VOICE_MODELS;
  return CURATED_VOICE_MODELS.filter((v) => v.langGroup === lang);
}

export interface TtsProgressEvent {
  phase: 'downloading' | 'synthesizing' | 'done';
  percent: number;
  message: string;
}

interface PiperModelConfig {
  audio: { sample_rate: number };
  espeak: { voice: string };
  inference: { noise_scale: number; length_scale: number; noise_w: number };
  speaker_id_map?: Record<string, number>;
}

type PiperPhonemizeFactory = (opts: {
  print: (data: string) => void;
  printErr: (msg: string) => void;
  locateFile: (url: string) => string;
}) => Promise<{ callMain: (args: string[]) => void }>;

// Cache loaded ONNX sessions per modelKey (never overwrite different voices with a singleton!)
const sessionCache = new Map<string, { session: ort.InferenceSession; config: PiperModelConfig }>();
const previewAudioCache = new Map<string, string>();
let activePreviewAudio: HTMLAudioElement | null = null;
let phonemizerPromise: Promise<PiperPhonemizeFactory> | null = null;

async function ensureModelCached(
  spec: CuratedVoiceModel,
  onProgress?: (event: TtsProgressEvent) => void,
): Promise<{ modelBlob: Blob; configBlob: Blob }> {
  const onnxFile = `${spec.modelKey}.onnx`;
  const jsonFile = `${spec.modelKey}.onnx.json`;
  const modelUrl = spec.onnxUrl ?? `${HF_PIPER_BASE}/${spec.onnxPath}`;
  const configUrl = spec.configUrl ?? `${modelUrl}.json`;

  let configBlob = await readOpfsBlob(jsonFile);
  if (!configBlob) {
    configBlob = await fetchBlobWithProgress(configUrl);
    await writeOpfsBlob(jsonFile, configBlob);
  }

  let modelBlob = await readOpfsBlob(onnxFile);
  if (!modelBlob) {
    onProgress?.({
      phase: 'downloading',
      percent: 5,
      message: `Downloading ${spec.label} (~${spec.estimatedSizeMb} MB)...`,
    });
    modelBlob = await fetchBlobWithProgress(modelUrl, (loaded, total) => {
      const pct = total > 0 ? Math.min(95, Math.round((loaded / total) * 100)) : 35;
      onProgress?.({
        phase: 'downloading',
        percent: pct,
        message: `Downloading ${spec.label} (${pct}%)...`,
      });
    });
    await writeOpfsBlob(onnxFile, modelBlob);
  }

  return { modelBlob, configBlob };
}

let phonemizerDataBlobUrlPromise: Promise<string> | null = null;
let phonemizerBaseUrl = PIPER_LOCAL_BASE;

function injectPhonemizerScript(src: string, useCors: boolean): Promise<PiperPhonemizeFactory> {
  const win = window as unknown as { createPiperPhonemize?: PiperPhonemizeFactory };
  return new Promise<PiperPhonemizeFactory>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    if (useCors) script.crossOrigin = 'anonymous';
    script.onload = () => {
      if (typeof win.createPiperPhonemize === 'function') {
        resolve(win.createPiperPhonemize);
      } else {
        reject(new Error(`Loaded ${src} without createPiperPhonemize export.`));
      }
    };
    script.onerror = () => reject(new Error(`Script load failed for ${src}`));
    document.head.appendChild(script);
  });
}

async function ensurePhonemizerDataUrl(): Promise<string> {
  if (!phonemizerDataBlobUrlPromise) {
    phonemizerDataBlobUrlPromise = (async () => {
      // 1. Reuse OPFS-cached espeak-ng-data blob if already downloaded
      const cached = await readOpfsBlob('piper_phonemize.data').catch(() => null);
      if (cached && cached.size > 1_000_000) {
        return URL.createObjectURL(cached);
      }
      // 2. Fetch from CDN mirrors with CORS and persist to OPFS for offline reuse
      const errs: string[] = [];
      for (const mirror of PIPER_WASM_MIRRORS) {
        const dataUrl = `${mirror}.data`;
        try {
          const resp = await fetch(dataUrl, { mode: 'cors', cache: 'reload' });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const blob = await resp.blob();
          if (blob.size < 1_000_000) throw new Error(`Incomplete data (${blob.size} bytes)`);
          await writeOpfsBlob('piper_phonemize.data', blob).catch(() => undefined);
          return URL.createObjectURL(blob);
        } catch (err) {
          errs.push(`${dataUrl}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      phonemizerDataBlobUrlPromise = null;
      throw new Error(`Failed to fetch Piper espeak-ng data (${errs.join('; ')}).`);
    })();
  }
  return phonemizerDataBlobUrlPromise;
}

async function loadPhonemizerFactory(): Promise<PiperPhonemizeFactory> {
  const win = window as unknown as { createPiperPhonemize?: PiperPhonemizeFactory };
  if (typeof win.createPiperPhonemize === 'function') {
    return win.createPiperPhonemize;
  }
  if (!phonemizerPromise) {
    phonemizerPromise = (async () => {
      const candidates: Array<{ src: string; base: string; cors: boolean }> = [
        { src: `${PIPER_LOCAL_BASE}.js`, base: PIPER_LOCAL_BASE, cors: false },
        ...PIPER_WASM_MIRRORS.map((m) => ({ src: `${m}.js`, base: m, cors: true })),
      ];
      const errors: string[] = [];
      for (const cand of candidates) {
        try {
          const factory = await injectPhonemizerScript(cand.src, cand.cors);
          phonemizerBaseUrl = cand.base;
          return factory;
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
      // Final fallback: direct CORS fetch + execute via Blob URL (bypasses poisoned script caches)
      for (const mirror of PIPER_WASM_MIRRORS) {
        try {
          const resp = await fetch(`${mirror}.js`, { mode: 'cors', cache: 'reload' });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const code = await resp.text();
          const blobUrl = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
          try {
            const factory = await injectPhonemizerScript(blobUrl, false);
            phonemizerBaseUrl = mirror;
            return factory;
          } finally {
            setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
          }
        } catch (err) {
          errors.push(`fetch(${mirror}.js): ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      phonemizerPromise = null;
      throw new Error(`Failed to fetch Piper WASM phonemizer (${errors.slice(-2).join('; ')}).`);
    })();
  }
  return phonemizerPromise;
}

function splitSpeechChunks(text: string, maxLength = 380): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxLength) return [trimmed];
  const sentences = trimmed.match(/[^.!?।\n]+[.!?।]*\s*/g) ?? [trimmed];
  const chunks: string[] = [];
  let current = '';
  for (const s of sentences) {
    if ((current + s).length > maxLength && current.trim()) {
      chunks.push(current.trim());
      current = '';
    }
    if (s.length > maxLength) {
      let piece = '';
      for (const word of s.split(/\s+/)) {
        if (`${piece} ${word}`.trim().length > maxLength && piece.trim()) {
          chunks.push(piece.trim());
          piece = word;
        } else {
          piece = piece ? `${piece} ${word}` : word;
        }
      }
      current = piece;
    } else {
      current += s;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

async function getOrCreateInferenceSession(
  spec: CuratedVoiceModel,
  onProgress?: (event: TtsProgressEvent) => void,
): Promise<{ session: ort.InferenceSession; config: PiperModelConfig }> {
  const cached = sessionCache.get(spec.modelKey);
  if (cached) return cached;

  if (ort.env?.wasm) {
    ort.env.wasm.wasmPaths = ONNX_WASM_BASE;
    // Avoid COOP/COEP thread warnings when page is not cross-origin isolated
    const canThread = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
    ort.env.wasm.numThreads = canThread ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  }

  const { modelBlob, configBlob } = await ensureModelCached(spec, onProgress);
  const config = JSON.parse(await configBlob.text()) as PiperModelConfig;

  onProgress?.({
    phase: 'synthesizing',
    percent: 45,
    message: `Initializing ${spec.label} runtime...`,
  });
  const session = await ort.InferenceSession.create(await modelBlob.arrayBuffer(), {
    executionProviders: ['wasm'],
  });
  const entry = { session, config };
  sessionCache.set(spec.modelKey, entry);
  return entry;
}

async function phonemizeChunk(
  factory: PiperPhonemizeFactory,
  espeakVoice: string,
  text: string,
): Promise<number[]> {
  const dataBlobUrl = await ensurePhonemizerDataUrl();
  return new Promise<number[]>((resolve, reject) => {
    void factory({
      print: (data) => {
        try {
          const parsed = JSON.parse(data) as { phoneme_ids?: number[] };
          resolve(parsed.phoneme_ids ?? []);
        } catch (err) {
          reject(err);
        }
      },
      printErr: (msg) => {
        // Ignore harmless info banners if any; reject only real phonemizer failures
        if (/error|failed|cannot/i.test(msg)) {
          reject(new Error(msg));
        }
      },
      locateFile: (url) => {
        if (url.endsWith('.wasm')) return `${phonemizerBaseUrl}.wasm`;
        if (url.endsWith('.data')) return dataBlobUrl;
        return url;
      },
    })
      .then((mod) => {
        mod.callMain([
          '-l',
          espeakVoice,
          '--input',
          JSON.stringify([{ text: text.trim() }]),
          '--espeak_data',
          '/espeak-ng-data',
        ]);
      })
      .catch(reject);
  });
}

function appendEmphasisAndPause(
  beatPcm: Float32Array,
  emphasisGainDb: number,
  pauseMs: number,
  sampleRate: number,
): Float32Array {
  const gain = Math.pow(10, emphasisGainDb / 20);
  const pauseSamples = Math.max(0, Math.round((pauseMs / 1000) * sampleRate));
  const out = new Float32Array(beatPcm.length + pauseSamples);
  const fadeSamples = Math.min(Math.round(sampleRate * 0.006), Math.floor(beatPcm.length / 4));
  for (let i = 0; i < beatPcm.length; i++) {
    let env = gain;
    if (i < fadeSamples) env *= i / Math.max(1, fadeSamples);
    else if (i > beatPcm.length - fadeSamples) env *= (beatPcm.length - i) / Math.max(1, fadeSamples);
    out[i] = beatPcm[i] * env;
  }
  return out;
}

function concatPcmChunks(pcms: Float32Array[]): Float32Array {
  const totalSamples = pcms.reduce((sum, p) => sum + p.length, 0);
  const merged = new Float32Array(totalSamples);
  let cursor = 0;
  for (const p of pcms) {
    merged.set(p, cursor);
    cursor += p.length;
  }
  return merged;
}

/**
 * Estimates spoken duration weight using syllables / Indic aksharas + expanded acronyms/numbers
 * so multi-clause caption splits follow real pronunciation cadence rather than raw byte length.
 */
export function estimateSpokenWeight(text: string): number {
  const clean = text.replace(/\*{1,3}/g, '').trim();
  if (!clean) return 1;
  const tokens = clean.split(/\s+/).filter(Boolean);
  let weight = 0;
  for (const tok of tokens) {
    const bare = tok.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (!bare) continue;
    // Uppercase acronyms ("CPU", "RAM", "ALU") are spoken letter-by-letter (~1.4 beats/letter)
    if (/^[A-Z]{2,6}$/.test(bare)) {
      weight += bare.length * 1.45;
    } else if (/^\d{2,}$/.test(bare)) {
      // Numbers ("1947", "400") expand into several spoken words
      weight += Math.min(8, 1.5 + bare.length * 0.9);
    } else {
      // Rough vowel-cluster count works uniformly across English + Devanagari/Tamil matras
      const vowelClusters = bare.match(/[aeiouy\u0904-\u0914\u093e-\u094c\u0b85-\u0b94\u0bbe-\u0bcc]+/gi);
      weight += Math.max(1.2, (vowelClusters?.length ?? Math.ceil(bare.length / 3.2)) * 1.15);
    }
    if (/[,;:.!?।]$/.test(tok)) weight += 0.9;
  }
  return Math.max(2, weight);
}

function splitCleanPhrasesForAlignment(text: string, maxChars = 54): string[] {
  const clean = text
    .replace(/\*{1,3}([^*]+)\*{1,3}/g, '$1')
    .replace(/\*+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const clauses = clean
    .split(/(?<=[.!?।,;:])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const c of clauses) {
    if (c.length <= maxChars) {
      if (out.length > 0 && c.length < 18 && `${out[out.length - 1]} ${c}`.length <= maxChars + 6) {
        out[out.length - 1] = `${out[out.length - 1]} ${c}`;
      } else {
        out.push(c);
      }
      continue;
    }
    const words = c.split(/\s+/);
    let line = '';
    for (const w of words) {
      if (!line) line = w;
      else if (`${line} ${w}`.length <= maxChars) line = `${line} ${w}`;
      else {
        out.push(line);
        line = w;
      }
    }
    if (line) {
      if (out.length > 0 && line.length < 14 && `${out[out.length - 1]} ${line}`.length <= maxChars + 8) {
        out[out.length - 1] = `${out[out.length - 1]} ${line}`;
      } else {
        out.push(line);
      }
    }
  }
  return out.length > 0 ? out : [clean];
}

/**
 * Finds active speech onset/offset in PCM samples and snaps sub-phrase boundaries
 * cleanly onto real acoustic pause valleys (short low-RMS dips >= 70ms).
 */
export function buildEnergyAlignedSegmentsFromPcm(
  samples: Float32Array,
  sampleRate: number,
  displayText: string,
  baseOffsetSec = 0,
): TtsTimedSegment[] {
  const phrases = splitCleanPhrasesForAlignment(displayText, 54);
  if (phrases.length === 0) return [];
  const totalDur = Math.max(0.1, samples.length / Math.max(8000, sampleRate));

  const hop = Math.max(120, Math.round(sampleRate * 0.015)); // 15ms frames
  const frameRms: number[] = [];
  let maxRms = 0;
  for (let start = 0; start < samples.length; start += hop) {
    const end = Math.min(samples.length, start + hop);
    let sq = 0;
    for (let i = start; i < end; i++) sq += samples[i] * samples[i];
    const rms = Math.sqrt(sq / Math.max(1, end - start));
    frameRms.push(rms);
    if (rms > maxRms) maxRms = rms;
  }

  // Silence fallback when RMS is near zero (e.g. silent buffer)
  let onsetSec = 0;
  let offsetSec = totalDur;
  const pauseMidpointsSec: number[] = [];

  if (maxRms > 0.002 && frameRms.length > 4) {
    const gate = Math.max(0.0025, maxRms * 0.065);
    let firstActive = 0;
    while (firstActive < frameRms.length && frameRms[firstActive] < gate) firstActive++;
    let lastActive = frameRms.length - 1;
    while (lastActive > firstActive && frameRms[lastActive] < gate) lastActive--;

    onsetSec = Math.max(0, (firstActive * hop) / sampleRate - 0.025);
    offsetSec = Math.min(totalDur, ((lastActive + 1) * hop) / sampleRate + 0.045);
    if (offsetSec - onsetSec < 0.2) {
      onsetSec = 0;
      offsetSec = totalDur;
    }

    // Collect acoustic pause valleys (>= 5 frames = ~75ms) strictly inside speech bounds
    let runStart = -1;
    for (let f = firstActive; f <= lastActive; f++) {
      if (frameRms[f] < gate) {
        if (runStart === -1) runStart = f;
      } else {
        if (runStart !== -1 && f - runStart >= 5) {
          const midFrame = (runStart + f) / 2;
          pauseMidpointsSec.push((midFrame * hop) / sampleRate);
        }
        runStart = -1;
      }
    }
  }

  if (phrases.length === 1) {
    return [
      {
        text: phrases[0],
        startOffsetSec: Number((baseOffsetSec + onsetSec).toFixed(3)),
        endOffsetSec: Number((baseOffsetSec + offsetSec).toFixed(3)),
      },
    ];
  }

  const weights = phrases.map((p) => estimateSpokenWeight(p));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const activeSpan = Math.max(0.25, offsetSec - onsetSec);

  const boundaries: number[] = [onsetSec];
  let cumW = 0;
  for (let i = 0; i < phrases.length - 1; i++) {
    cumW += weights[i];
    const predictedSec = onsetSec + activeSpan * (cumW / totalWeight);
    const minCut = boundaries[i] + 0.35;
    const maxCut = offsetSec - (phrases.length - 1 - i) * 0.35;
    const clampedTarget = Math.min(maxCut, Math.max(minCut, predictedSec));

    // Snap target cut to closest real acoustic pause within +/-22% of active span
    const searchRadius = Math.max(0.25, activeSpan * 0.22);
    let snapped = clampedTarget;
    let bestDist = searchRadius;
    for (const mid of pauseMidpointsSec) {
      if (mid < minCut || mid > maxCut) continue;
      const dist = Math.abs(mid - clampedTarget);
      if (dist < bestDist) {
        bestDist = dist;
        snapped = mid;
      }
    }
    boundaries.push(snapped);
  }
  boundaries.push(offsetSec);

  return phrases.map((txt, idx) => ({
    text: txt,
    startOffsetSec: Number((baseOffsetSec + boundaries[idx]).toFixed(3)),
    endOffsetSec: Number((baseOffsetSec + Math.max(boundaries[idx] + 0.18, boundaries[idx + 1])).toFixed(3)),
  }));
}

async function synthesizeWithIndicTinyOnnx(
  text: string,
  spec: CuratedVoiceModel,
  speed: number,
  onProgress?: (event: TtsProgressEvent) => void,
): Promise<{ blob: Blob; segments: TtsTimedSegment[] }> {
  const repo = spec.indicRepo || 'sulabhkatiyar/indic-tiny-tts-tamil';
  const voiceKey = spec.indicVoiceKey ?? (spec.gender === 'male' ? 'male' : 'female');
  const beats = buildProsodicBeats(text, spec.langGroup);
  const chunks = beats.length > 0 ? beats : [{ text: text.trim(), displayText: text.trim(), role: 'normal' as const, speedMultiplier: 1, emphasisGainDb: 0, pauseAfterMs: 180 }];

  const pcms: Float32Array[] = [];
  const segments: TtsTimedSegment[] = [];
  let sampleRate = 24000;
  let sampleCursor = 0;

  for (let i = 0; i < chunks.length; i++) {
    const beat = chunks[i];
    onProgress?.({
      phase: 'synthesizing',
      percent: Math.round(45 + ((i + 0.5) / chunks.length) * 50),
      message: `Synthesizing ${spec.label} (${i + 1}/${chunks.length})...`,
    });
    const res = await synthesizeIndicTinyChunk({
      repo,
      voiceKey,
      label: spec.label,
      text: beat.text,
      speed: speed * beat.speedMultiplier,
      onProgress: (phase, pct, msg) => onProgress?.({ phase, percent: pct, message: msg }),
    });
    sampleRate = res.sampleRate;
    if (res.samples.length === 0) continue;
    const beatStartSec = sampleCursor / sampleRate;
    const aligned = buildEnergyAlignedSegmentsFromPcm(
      res.samples,
      sampleRate,
      beat.displayText || beat.text,
      beatStartSec,
    );
    segments.push(...aligned);
    const contoured = applyProsodicPitchContour(res.samples, sampleRate, beat.pitchContour ?? 'neutral');
    const padded = appendEmphasisAndPause(contoured, beat.emphasisGainDb, beat.pauseAfterMs, sampleRate);
    pcms.push(padded);
    sampleCursor += padded.length;
  }

  const merged = concatPcmChunks(pcms);
  const mastered = masterNarrationPcm(
    merged,
    sampleRate,
    getMasteringProfileForVoice({ voiceId: spec.id, gender: spec.gender, langGroup: spec.langGroup }),
  );
  return {
    blob: encodeFloat32ToWavBlob(mastered, sampleRate),
    segments,
  };
}

async function synthesizeWithPiperOnnx(
  text: string,
  spec: CuratedVoiceModel,
  speed = 1,
  onProgress?: (event: TtsProgressEvent) => void,
): Promise<{ blob: Blob; segments: TtsTimedSegment[] }> {
  if (spec.backend === 'indic-tiny') {
    return synthesizeWithIndicTinyOnnx(text, spec, speed, onProgress);
  }

  const { session, config } = await getOrCreateInferenceSession(spec, onProgress);
  const factory = await loadPhonemizerFactory();
  const rawBeats = buildProsodicBeats(text, spec.langGroup);
  const beats =
    rawBeats.length > 0
      ? rawBeats
      : [{ text: splitSpeechChunks(text).join(' ') || text.trim(), displayText: text.trim(), role: 'normal' as const, speedMultiplier: 1, emphasisGainDb: 0, pauseAfterMs: 180 }];

  const sampleRate = config.audio.sample_rate || 22050;
  const pcms: Float32Array[] = [];
  const segments: TtsTimedSegment[] = [];
  let sampleCursor = 0;
  const safeSpeed = Math.max(0.75, Math.min(1.4, speed));

  const speakerCount = Object.keys(config.speaker_id_map ?? {}).length;
  const safeSpeakerId = speakerCount > 0 ? Math.min(speakerCount - 1, Math.max(0, spec.speakerId)) : 0;

  const baseNoiseScale = Math.max(0.56, spec.noiseScaleOverride ?? Math.min(config.inference.noise_scale ?? 0.667, 0.65));
  const baseLengthScale = spec.lengthScaleOverride ?? config.inference.length_scale ?? 1.0;
  const baseNoiseW = Math.max(0.56, spec.noiseWOverride ?? Math.min(config.inference.noise_w ?? 0.8, 0.66));

  for (let i = 0; i < beats.length; i++) {
    const beat = beats[i];
    onProgress?.({
      phase: 'synthesizing',
      percent: Math.round(50 + ((i + 0.5) / beats.length) * 45),
      message: `Synthesizing ${spec.label} (${i + 1}/${beats.length})...`,
    });
    const phonemeIds = await phonemizeChunk(factory, config.espeak.voice, beat.text);
    if (phonemeIds.length === 0) continue;

    // Native VITS duration + expressiveness modulation inside ONNX (prosody inflection per role)
    const beatLengthScale = baseLengthScale / (safeSpeed * beat.speedMultiplier);
    const beatNoiseScale = Math.min(0.80, Math.max(0.50, baseNoiseScale + (beat.noiseScaleDelta ?? 0)));
    const beatNoiseW = Math.min(0.85, Math.max(0.48, baseNoiseW + (beat.noiseWDelta ?? 0)));

    const feeds: Record<string, ort.Tensor> = {
      input: new ort.Tensor(
        'int64',
        BigInt64Array.from(phonemeIds.map((id) => BigInt(id))),
        [1, phonemeIds.length],
      ),
      input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(phonemeIds.length)]), [1]),
      scales: new ort.Tensor(
        'float32',
        new Float32Array([beatNoiseScale, beatLengthScale, beatNoiseW]),
        [3],
      ),
    };

    if (speakerCount > 0) {
      feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(safeSpeakerId)]), [1]);
    }

    const result = await session.run(feeds);
    const out = result.output;
    const rawData = new Float32Array(out.data as Float32Array);
    const contouredData = applyProsodicPitchContour(rawData, sampleRate, beat.pitchContour ?? 'neutral');
    const beatStartSec = sampleCursor / sampleRate;
    const aligned = buildEnergyAlignedSegmentsFromPcm(
      contouredData,
      sampleRate,
      beat.displayText || beat.text,
      beatStartSec,
    );
    segments.push(...aligned);
    const padded = appendEmphasisAndPause(contouredData, beat.emphasisGainDb, beat.pauseAfterMs, sampleRate);
    pcms.push(padded);
    sampleCursor += padded.length;
  }

  const merged = concatPcmChunks(pcms);
  const mastered = masterNarrationPcm(
    merged,
    sampleRate,
    getMasteringProfileForVoice({ voiceId: spec.id, gender: spec.gender, langGroup: spec.langGroup }),
  );
  return {
    blob: encodeFloat32ToWavBlob(mastered, sampleRate),
    segments,
  };
}

/**
 * Lists installed voice model IDs cached in browser OPFS.
 */
export async function listInstalledVoiceIds(): Promise<string[]> {
  try {
    const dir = await getPiperOpfsDir(false);
    if (!dir) return [];
    const cachedKeys = new Set<string>();
    const entries = (dir as unknown as { keys(): AsyncIterableIterator<string> }).keys();
    for await (const name of entries) {
      if (name.endsWith('.onnx')) {
        cachedKeys.add(name.slice(0, -'.onnx'.length));
      }
    }
    const results: string[] = [];
    for (const v of CURATED_VOICE_MODELS) {
      if (v.backend === 'indic-tiny') {
        if (await isIndicTinyModelCached(v.indicRepo || '')) {
          results.push(v.id);
        }
      } else if (cachedKeys.has(v.modelKey)) {
        results.push(v.id);
      }
    }
    return results;
  } catch {
    return [];
  }
}

export async function downloadVoiceModel(
  voiceId: string,
  onProgress?: (event: TtsProgressEvent) => void,
): Promise<void> {
  const spec = resolveVoiceModel(voiceId);
  if (spec.backend === 'indic-tiny') {
    await ensureIndicTinyCached(
      spec.indicRepo || 'sulabhkatiyar/indic-tiny-tts-tamil',
      spec.label,
      (phase, percent, message) => onProgress?.({ phase, percent, message }),
    );
  } else {
    await ensureModelCached(spec, onProgress);
  }
  onProgress?.({ phase: 'done', percent: 100, message: `${spec.label} cached locally in OPFS.` });
}

export async function removeVoiceModel(voiceId: string): Promise<void> {
  const spec = resolveVoiceModel(voiceId);
  if (spec.backend === 'indic-tiny' && spec.indicRepo) {
    await removeIndicTinyModel(spec.indicRepo);
    return;
  }
  sessionCache.delete(spec.modelKey);
  try {
    const dir = await getPiperOpfsDir(false);
    if (!dir) return;
    await dir.removeEntry(`${spec.modelKey}.onnx`).catch(() => undefined);
    await dir.removeEntry(`${spec.modelKey}.onnx.json`).catch(() => undefined);
  } catch (err) {
    console.warn('Error removing cached model:', err);
  }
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

export type NarrationEmotionHint =
  | 'intro'
  | 'concept'
  | 'formula'
  | 'warning'
  | 'quiz'
  | 'summary'
  | 'outro';

function buildCloudToneDirection(gender: VoiceGender, emotionHint?: NarrationEmotionHint): string {
  const persona = gender === 'male' ? 'male classroom mentor' : 'female classroom mentor';
  const base = `Speak like an engaging, warm, human ${persona} teaching live in class—never flat or robotic. Use natural pitch variation, genuine conversational emotion, clear breath pauses at commas/colons/dashes, rising curiosity on questions, and vocal warmth on key takeaways.`;
  switch (emotionHint) {
    case 'intro':
      return `${base} Delivery: Enthusiastic, welcoming energy that hooks the learner right away:`;
    case 'formula':
      return `${base} Delivery: Deliberate, crystal-clear articulation; slow slightly on symbols and pause cleanly between equation steps:`;
    case 'warning':
      return `${base} Delivery: Alert, emphatic, slightly lower-pitched cautionary tone when pointing out traps or mistakes:`;
    case 'quiz':
      return `${base} Delivery: Curious, interactive quizmaster tone; pause slightly before revealing the answer and celebrate the explanation:`;
    case 'summary':
      return `${base} Delivery: Crisp, motivating rapid-recap energy tying all takeaways together:`;
    case 'outro':
      return `${base} Delivery: Grateful, friendly, encouraging closing sign-off:`;
    default:
      return `${base} Delivery: Natural, expressive step-by-step teaching rhythm:`;
  }
}

export async function generatePiperNarration(
  text: string,
  voiceId: string,
  onProgress?: (event: TtsProgressEvent) => void,
  options?: {
    speakingSpeed?: number;
    cloudApiKey?: string;
    cloudVoiceName?: string;
    emotionHint?: NarrationEmotionHint;
  },
): Promise<{
  blob: Blob;
  duration: number;
  engine: 'piper-onnx' | 'synthesized-fallback' | 'gemini-cloud-tts' | 'kokoro-onnx';
  segments: TtsTimedSegment[];
  warning?: string;
}> {
  const cleanText = text.trim();
  if (!cleanText) {
    throw new Error('Enter narration text before generating audio.');
  }
  const speed = options?.speakingSpeed ?? 1;
  const spec = resolveVoiceModel(voiceId);

  // Optional Cloud Multilingual TTS when user supplies Gemini API key
  if (options?.cloudApiKey?.trim()) {
    try {
      onProgress?.({ phase: 'synthesizing', percent: 25, message: 'Synthesizing expressive voiceover via Gemini TTS...' });
      const ai = new GoogleGenAI({ apiKey: options.cloudApiKey.trim() });
      const persona = options.cloudVoiceName || spec.geminiVoiceName || (spec.gender === 'male' ? 'Charon' : 'Kore');
      const toneDirection = buildCloudToneDirection(spec.gender, options.emotionHint);
      const resp = await ai.models.generateContent({
        model: 'gemini-2.5-flash-preview-tts',
        contents: [{ parts: [{ text: `${toneDirection}\n${cleanText}` }] }],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: persona,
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
        const masteredCloud = masterNarrationPcm(
          samples,
          24000,
          getMasteringProfileForVoice({ voiceId: spec.id, gender: spec.gender, langGroup: spec.langGroup }),
        );
        const baseWav = encodeFloat32ToWavBlob(masteredCloud, 24000);
        const stretched = await changeWavSpeakingSpeed(baseWav, speed);
        const stretchedDecoded = decodePcmWavBuffer(await stretched.blob.arrayBuffer());
        const duration = stretchedDecoded
          ? stretchedDecoded.samples.length / stretchedDecoded.sampleRate
          : await measureWavBlobDuration(stretched.blob);
        const segments = stretchedDecoded
          ? buildEnergyAlignedSegmentsFromPcm(stretchedDecoded.samples, stretchedDecoded.sampleRate, cleanText)
          : buildEnergyAlignedSegmentsFromPcm(masteredCloud, 24000, cleanText);
        onProgress?.({ phase: 'done', percent: 100, message: 'Cloud narration audio ready.' });
        return {
          blob: stretched.blob,
          duration,
          engine: 'gemini-cloud-tts',
          segments,
        };
      }
    } catch (cloudErr) {
      const reason = cloudErr instanceof Error ? cloudErr.message : 'Cloud TTS failed';
      onProgress?.({
        phase: 'synthesizing',
        percent: 10,
        message: `Cloud TTS unavailable (${reason}), using local neural voice...`,
      });
    }
  }

  try {
    const onnxRes = await synthesizeWithPiperOnnx(cleanText, spec, speed, onProgress);
    const decoded = decodePcmWavBuffer(await onnxRes.blob.arrayBuffer());
    const duration = decoded
      ? decoded.samples.length / decoded.sampleRate
      : await measureWavBlobDuration(onnxRes.blob);
    onProgress?.({ phase: 'done', percent: 100, message: `${spec.label} studio audio ready.` });
    return {
      blob: onnxRes.blob,
      duration,
      engine: 'piper-onnx',
      segments: onnxRes.segments,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Unable to load Piper ONNX runtime';
    const fallback = synthesizeOfflineCadenceNarration(cleanText);
    const stretched = await changeWavSpeakingSpeed(fallback.blob, speed);
    const decodedFallback = decodePcmWavBuffer(await stretched.blob.arrayBuffer());
    // Offline cadence pulses evenly per word: compute exact word-proportion segments matching audio!
    const fallbackSegments = decodedFallback
      ? buildWordAlignedCadenceSegments(cleanText, stretched.duration)
      : [];
    return {
      blob: stretched.blob,
      duration: stretched.duration,
      engine: 'synthesized-fallback',
      segments: fallbackSegments,
      warning: `Piper ONNX model could not load (${reason}). Generated a timed WAV placeholder so timeline sync & export remain working.`,
    };
  }
}

/**
 * Aligns offline cadence narration strictly to the word-step grid emitted by synthesizeOfflineCadenceNarration.
 */
function buildWordAlignedCadenceSegments(cleanText: string, totalDurationSec: number): TtsTimedSegment[] {
  const words = cleanText.replace(/\s+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const wordStep = totalDurationSec / words.length;
  const phrases = splitCleanPhrasesForAlignment(cleanText, 54);
  const out: TtsTimedSegment[] = [];
  let wordCursor = 0;
  for (const ph of phrases) {
    const phWords = Math.max(1, ph.split(/\s+/).filter(Boolean).length);
    const startOffsetSec = Number((wordCursor * wordStep).toFixed(3));
    wordCursor = Math.min(words.length, wordCursor + phWords);
    const endOffsetSec = Number(Math.max(startOffsetSec + 0.18, wordCursor * wordStep - wordStep * 0.12).toFixed(3));
    out.push({ text: ph, startOffsetSec, endOffsetSec: Math.min(totalDurationSec, endOffsetSec) });
  }
  return out;
}

export interface SystemVoiceCandidate {
  name: string;
  lang: string;
}

const MALE_OS_VOICE_REGEX =
  /\b(?:david|mark|daniel|george|ryan|prabhat|madhur|rishi|valluvar|ravi|hemant|andrew|brian|guy|christopher|eric|steffan|liam|davis|tony|jason|alex|fred|oliver|arthur|thomas|sean|male|man)\b/i;

const FEMALE_OS_VOICE_REGEX =
  /(?:\b(?:zira|samantha|hazel|susan|heera|kalpana|swara|neerja|pallavi|kavitha|kanya|veena|lekha|aria|jenny|michelle|libby|sonia|natasha|ava|emma|clara|kate|serena|victoria|karen|moira|tessa|fiona|female|woman)\b|google us english|google hindi|google tamil|google \u0939\u093f\u0928\u094d\u0926\u0940|google \u0ba4\u0bae\u0bbf\u0bb4\u0bcd)/i;

export async function getSystemVoicesAsync(timeoutMs = 700): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return [];
  }
  const initial = window.speechSynthesis.getVoices();
  if (initial.length > 0) return initial;

  return new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.speechSynthesis.removeEventListener('voiceschanged', onVoicesChanged);
      resolve(window.speechSynthesis.getVoices());
    };
    const onVoicesChanged = () => finish();
    window.speechSynthesis.addEventListener('voiceschanged', onVoicesChanged);
    setTimeout(finish, timeoutMs);
  });
}

/**
 * Matches a browser OS voice by language AND requested gender.
 * Never returns a known-female voice (like Chrome's default `Google US English`
 * or `Google हिन्दी`) when `gender === 'male'`, because cloud OS voices ignore
 * `pitch` and would emit a female voice for a male selection.
 */
export function pickSystemSpeechVoice<T extends SystemVoiceCandidate>(
  langCode: string,
  gender: VoiceGender,
  explicitVoices?: T[],
): { voice: T | null; pitchHint: number; matchedGender: boolean; hasLangVoice: boolean } {
  const voices: T[] =
    explicitVoices ??
    (typeof window !== 'undefined' && 'speechSynthesis' in window
      ? (window.speechSynthesis.getVoices() as unknown as T[])
      : []);
  if (voices.length === 0) {
    return { voice: null, pitchHint: 1, matchedGender: false, hasLangVoice: false };
  }

  const targetLang = langCode.toLowerCase();
  const prefix = targetLang.split('-')[0];
  const exactLocale = voices.filter((v) => v.lang.toLowerCase() === targetLang);
  const langMatches = voices.filter(
    (v) => v.lang.toLowerCase() === targetLang || v.lang.toLowerCase().startsWith(prefix),
  );
  if (langMatches.length === 0) {
    return { voice: null, pitchHint: 1, matchedGender: false, hasLangVoice: false };
  }

  const targetRegex = gender === 'male' ? MALE_OS_VOICE_REGEX : FEMALE_OS_VOICE_REGEX;
  const oppositeRegex = gender === 'male' ? FEMALE_OS_VOICE_REGEX : MALE_OS_VOICE_REGEX;

  const isTargetGender = (v: T) => targetRegex.test(v.name) && !oppositeRegex.test(v.name);
  const exactGender =
    exactLocale.find((v) => isTargetGender(v) && /\b(?:natural|online)\b/i.test(v.name)) ??
    exactLocale.find(isTargetGender) ??
    langMatches.find((v) => isTargetGender(v) && /\b(?:natural|online)\b/i.test(v.name)) ??
    langMatches.find(isTargetGender);
  if (exactGender) {
    return { voice: exactGender, pitchHint: 1, matchedGender: true, hasLangVoice: true };
  }

  // Only allow pitch-shifted fallback on voices that do not carry the opposite gender name
  const nonOpposite =
    exactLocale.find((v) => !oppositeRegex.test(v.name)) ??
    langMatches.find((v) => !oppositeRegex.test(v.name));
  if (nonOpposite) {
    return {
      voice: nonOpposite,
      pitchHint: gender === 'male' ? 0.88 : 1.08,
      matchedGender: false,
      hasLangVoice: true,
    };
  }

  return { voice: null, pitchHint: 1, matchedGender: false, hasLangVoice: true };
}

export function stopBrowserSpeech(): void {
  if (activePreviewAudio) {
    activePreviewAudio.pause();
    activePreviewAudio.currentTime = 0;
    activePreviewAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function previewWithBrowserSpeech(
  text: string,
  lang = 'en-US',
  onEnded?: () => void,
  gender: VoiceGender = 'female',
  rate = 1,
  resolvedVoices?: SpeechSynthesisVoice[],
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onEnded?.();
    return false;
  }
  stopBrowserSpeech();
  const picked = pickSystemSpeechVoice(lang, gender, resolvedVoices);
  if (!picked.voice) {
    onEnded?.();
    return false;
  }
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = picked.voice.lang || lang;
  utterance.voice = picked.voice;
  utterance.pitch = picked.pitchHint;
  utterance.rate = rate;
  if (onEnded) {
    utterance.onend = onEnded;
    utterance.onerror = onEnded;
  }
  window.speechSynthesis.speak(utterance);
  return true;
}

/**
 * Plays an immediate sample preview for any selected voice model:
 *  - If already installed in OPFS (or `allowDownload: true`), synthesizes and plays genuine neural ONNX speech.
 *  - Otherwise waits for browser `speechSynthesis` voices and plays ONLY if a gender-appropriate OS voice exists
 *    (never substituting a female Chrome voice when Male is selected).
 */
export async function previewVoiceSample(params: {
  voiceId: string;
  customText?: string;
  speed?: number;
  allowDownload?: boolean;
  onProgress?: (event: TtsProgressEvent) => void;
  onEnded?: () => void;
}): Promise<{
  source: 'piper-neural' | 'os-speech' | 'missing-os-voice';
  label: string;
  missingGender?: VoiceGender;
}> {
  const { voiceId, customText, speed = 1, allowDownload = false, onProgress, onEnded } = params;
  const spec = resolveVoiceModel(voiceId);
  const text = (customText || spec.sampleSentence).trim();
  stopBrowserSpeech();

  const playBlobUrl = async (url: string) => {
    const audio = new Audio(url);
    activePreviewAudio = audio;
    audio.onended = () => {
      activePreviewAudio = null;
      onEnded?.();
    };
    audio.onerror = () => {
      activePreviewAudio = null;
      onEnded?.();
    };
    await audio.play();
  };

  // Check if neural WAV preview was already synthesized this session
  const cacheKey = `${spec.id}@${speed.toFixed(2)}@${text.slice(0, 48)}`;
  const memUrl = previewAudioCache.get(cacheKey);
  if (memUrl) {
    await playBlobUrl(memUrl);
    return { source: 'piper-neural', label: spec.label };
  }

  // If the ONNX file is cached in OPFS OR user requested neural preview download, play genuine neural speech
  const hasCachedModel =
    spec.backend === 'indic-tiny'
      ? await isIndicTinyModelCached(spec.indicRepo || '')
      : Boolean(await readOpfsBlob(`${spec.modelKey}.onnx`));
  if (hasCachedModel || allowDownload) {
    const masteredRes = await synthesizeWithPiperOnnx(text, spec, speed, onProgress);
    const url = URL.createObjectURL(masteredRes.blob);
    previewAudioCache.set(cacheKey, url);
    await playBlobUrl(url);
    return { source: 'piper-neural', label: spec.label };
  }

  // Instant zero-download fallback: await OS voice list and require gender-safe match
  const sysVoices = await getSystemVoicesAsync();
  const picked = pickSystemSpeechVoice(spec.languageCode, spec.gender, sysVoices);
  if (!picked.voice) {
    onEnded?.();
    return {
      source: 'missing-os-voice',
      label: spec.label,
      missingGender: spec.gender,
    };
  }

  const started = previewWithBrowserSpeech(text, spec.languageCode, onEnded, spec.gender, speed, sysVoices);
  return {
    source: started ? 'os-speech' : 'missing-os-voice',
    label: spec.label,
    ...(started ? {} : { missingGender: spec.gender }),
  };
}
