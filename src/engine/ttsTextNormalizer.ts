/**
 * Educational TTS Text Normalizer & Prosody Markup Parser.
 * Converts raw markdown/notes (code-mixed English+Hindi+Tamil, acronyms, symbols,
 * percentages, equations, headings, warnings) into cleanly phonemizable prosodic beats.
 */

import type { VoiceLangGroup } from './piperTtsEngine';

export type ProsodyBeatRole = 'heading' | 'emphasis' | 'warning' | 'question' | 'list-item' | 'normal';

export interface ProsodicBeat {
  text: string;
  /** Unexpanded display wording (without ** emphasis markers or acronym spacing) for aligned captions */
  displayText?: string;
  role: ProsodyBeatRole;
  /** Relative speaking speed multiplier inside ONNX length_scale (1 = neutral, <1 slower/weightier). */
  speedMultiplier: number;
  /** Acoustic emphasis gain in dB applied cleanly during mastering. */
  emphasisGainDb: number;
  /** Natural breath pause (ms) appended cleanly after this beat. */
  pauseAfterMs: number;
}

const COMMON_ACRONYMS = new Set([
  'CPU', 'GPU', 'RAM', 'ROM', 'ALU', 'SSD', 'HDD', 'USB', 'HDMI', 'BIOS', 'UEFI',
  'OS', 'DBMS', 'SQL', 'HTTP', 'HTTPS', 'HTML', 'CSS', 'API', 'URL', 'DNS', 'TCP',
  'IP', 'LAN', 'WAN', 'MAN', 'PAN', 'VPN', 'SSL', 'TLS', 'PDF', 'GUI', 'CLI', 'IOT',
  'AI', 'ML', 'OCR', 'OTP', 'UPI', 'ATM', 'PIN', 'KYC', 'RBI', 'SBI', 'GDP', 'GNP',
  'GST', 'UPSC', 'SSC', 'IBPS', 'CGL', 'CHSL', 'RRB', 'IAS', 'IPS', 'ISRO', 'DRDO',
  'SEBI', 'MCQ', 'DNA', 'RNA', 'ATP', 'PH', 'LED', 'LCD', 'LPA', 'EMI', 'HCF', 'LCM',
  'ASCII', 'UTF', 'JSON', 'XML', 'FIFO', 'LIFO', 'CRUD', 'OOP', 'MVC', 'EXIM',
]);

// Phonetic aids so Hindi / Tamil eSpeak engines pronounce English CS/Exam words naturally
const PHONETIC_HINDI_MAP: Record<string, string> = {
  CPU: 'सी पी यू',
  GPU: 'जी पी यू',
  RAM: 'रैम',
  ROM: 'रोम',
  ALU: 'ए एल यू',
  SQL: 'एस क्यू एल',
  DBMS: 'डी बी एम एस',
  HTTP: 'एच टी टी पी',
  API: 'ए पी आई',
  URL: 'यू आर एल',
  DNS: 'डी एन एस',
  TCP: 'टी सी पी',
  IP: 'आई पी',
  OS: 'ओ एस',
  AI: 'ए आई',
  ML: 'एम एल',
  UPSC: 'यू पी एस सी',
  SSC: 'एस एस सी',
  RBI: 'आर बी आई',
  GDP: 'जी डी पी',
  GST: 'जी एस टी',
  UPI: 'यू पी आई',
  PDF: 'पी डी एफ',
  MCQ: 'एम सी क्यू',
  Architecture: 'आर्किटेक्चर',
  architecture: 'आर्किटेक्चर',
  efficiency: 'एफिशिएंसी',
  Efficiency: 'एफिशिएंसी',
  memory: 'मेमोरी',
  Memory: 'मेमोरी',
  network: 'नेटवर्क',
  Network: 'नेटवर्क',
  cache: 'कैश',
  Cache: 'कैश',
  server: 'सर्वर',
  Server: 'सर्वर',
  data: 'डेटा',
  Data: 'डेटा',
  database: 'डेटाबेस',
  Database: 'डेटाबेस',
  software: 'सॉफ्टवेयर',
  Software: 'सॉफ्टवेयर',
  hardware: 'हार्डवेयर',
  Hardware: 'हार्डवेयर',
  system: 'सिस्टम',
  System: 'सिस्टम',
  computer: 'कंप्यूटर',
  Computer: 'कंप्यूटर',
  process: 'प्रोसेस',
  Process: 'प्रोसेस',
  algorithm: 'एल्गोरिदम',
  Algorithm: 'एल्गोरिदम',
};

const PHONETIC_TAMIL_MAP: Record<string, string> = {
  CPU: 'சி பி யு',
  GPU: 'ஜி பி யு',
  RAM: 'ரேம்',
  ROM: 'ரோம்',
  ALU: 'ஏ எல் யு',
  SQL: 'எஸ் க்யூ எல்',
  DBMS: 'டி பி எம் எஸ்',
  HTTP: 'எச் டி டி பி',
  API: 'ஏ பி ஐ',
  URL: 'யு ஆர் எல்',
  DNS: 'டி என் எஸ்',
  TCP: 'டி சி பி',
  IP: 'ஐ பி',
  OS: 'ஓ எஸ்',
  AI: 'ஏ ஐ',
  ML: 'எம் எல்',
  UPSC: 'யு பி எஸ் சி',
  SSC: 'எஸ் எஸ் சி',
  RBI: 'ஆர் பி ஐ',
  GDP: 'ஜி டி பி',
  GST: 'ஜி எஸ் டி',
  UPI: 'யு பி ஐ',
  PDF: 'பி டி எஃப்',
  MCQ: 'எம் சி க்யூ',
  Architecture: 'ஆர்க்கிடெக்சர்',
  architecture: 'ஆர்க்கிடெக்சர்',
  efficiency: 'எஃபிஷியன்சி',
  Efficiency: 'எஃபிஷியன்சி',
  memory: 'மெமரி',
  Memory: 'மெமரி',
  network: 'நெட்வொர்க்',
  Network: 'நெட்வொர்க்',
  cache: 'கேஷ்',
  Cache: 'கேஷ்',
  server: 'சர்வர்',
  Server: 'சர்வர்',
  data: 'டேட்டா',
  Data: 'டேட்டா',
  database: 'டேட்டாபேஸ்',
  Database: 'டேட்டாபேஸ்',
  software: 'சாஃப்ட்வேர்',
  Software: 'சாஃப்ட்வேர்',
  hardware: 'ஹார்ட்வேர்',
  Hardware: 'ஹார்ட்வேர்',
  system: 'சிஸ்டம்',
  System: 'சிஸ்டம்',
  computer: 'கம்ப்யூட்டர்',
  Computer: 'கம்ப்யூட்டர்',
  process: 'பிராசஸ்',
  Process: 'பிராசஸ்',
  algorithm: 'அல்காரிதம்',
  Algorithm: 'அல்காரிதம்',
};

function preExpandDottedTokens(raw: string, lang: VoiceLangGroup): string {
  return raw
    .replace(/\b(\d{1,3}(?:,\d{2,3})+)\b/g, (num) => num.replace(/,/g, ''))
    .replace(/₹\s*(\d+(?:\.\d+)?)/g, (_m, n) =>
      lang === 'hi' ? `${n} रुपये` : lang === 'ta' ? `${n} ரூபாய்` : `${n} rupees`,
    )
    .replace(/\bRs\.?\s*(\d+(?:\.\d+)?)\b/gi, (_m, n) =>
      lang === 'hi' ? `${n} रुपये` : lang === 'ta' ? `${n} ரூபாய்` : `${n} rupees`,
    )
    .replace(/\bkm\s*\/\s*hrs?\b/gi, lang === 'en' ? 'kilometres per hour' : 'km per hour')
    .replace(/\bm\s*\/\s*s\b/gi, lang === 'en' ? 'metres per second' : 'm per s')
    .replace(/\bArt\.?\s*(\d+)\b/g, 'Article $1')
    .replace(/\bSec\.?\s*(\d+)\b/g, 'Section $1')
    .replace(/\bQ\.?\s*(\d+)\b/g, 'Question $1')
    .replace(/\bvs\.?\b/gi, lang === 'hi' ? 'बनाम' : lang === 'ta' ? 'எதிர்' : 'versus')
    .replace(/\be\.g\.\b/gi, lang === 'hi' ? 'उदाहरण के लिए' : lang === 'ta' ? 'உதாரணமாக' : 'for example')
    .replace(/\bi\.e\.\b/gi, lang === 'hi' ? 'अर्थात' : lang === 'ta' ? 'அதாவது' : 'that is');
}

function normalizeTokensForLanguage(raw: string, lang: VoiceLangGroup): string {
  let out = preExpandDottedTokens(raw, lang)
    // Remove markdown clutter while preserving spacing
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[•✓✔★☆▪▫▸▹]+/g, ' ')
    .replace(/\s*->\s*|\s*→\s*/g, lang === 'hi' ? ' से ' : lang === 'ta' ? ' என்பதால் ' : ' leads to ')
    .replace(/\s*=>\s*|\s*⇒\s*/g, lang === 'hi' ? ' का अर्थ है ' : lang === 'ta' ? ' அதாவது ' : ' means ')
    .replace(/\s*\|\s*/g, ', ')
    .replace(/\s*&\s*/g, lang === 'hi' ? ' और ' : lang === 'ta' ? ' மற்றும் ' : ' and ')
    .replace(/(\d+(?:\.\d+)?)\s*%/g, (_m, num) =>
      lang === 'hi'
        ? `${num} प्रतिशत`
        : lang === 'ta'
          ? `${num} சதவீதம்`
          : `${num} percent`,
    );

  if (lang === 'en') {
    out = out.replace(/\b([A-Z]{2,5})\b/g, (tok) =>
      COMMON_ACRONYMS.has(tok) ? tok.split('').join(' ') : tok,
    );
  } else {
    const map = lang === 'hi' ? PHONETIC_HINDI_MAP : PHONETIC_TAMIL_MAP;
    out = out.replace(/\b([A-Za-z]{2,14})\b/g, (word) => {
      if (map[word]) return map[word];
      if (map[word.toUpperCase()]) return map[word.toUpperCase()];
      if (/^[A-Z]{2,5}$/.test(word)) {
        return word.split('').join(' ');
      }
      return word;
    });
  }

  return out.replace(/\s{2,}/g, ' ').trim();
}

/**
 * Splits a narration script into prosody-tagged beats (`heading`, `emphasis`,
 * `warning`, `question`, `list-item`, `normal`) with tailored speaking rate,
 * breath pause, and emphasis loudness boost.
 */
export function buildProsodicBeats(rawText: string, lang: VoiceLangGroup): ProsodicBeat[] {
  const cleanedLines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const beats: ProsodicBeat[] = [];

  for (const line of cleanedLines) {
    const isMarkdownHeading = /^#{1,6}\s+/.test(line);
    const isList = /^[-*•✓\d+.)]+\s+/.test(line);
    const stripMarkers = line.replace(/^#{1,6}\s+/, '').replace(/^[-*•✓]+\s+/, '');

    // Split line into clauses by sentence boundaries and explicit **bold** emphasis spans
    const boldParts = stripMarkers.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);

    for (const part of boldParts) {
      const isBoldSpan = part.startsWith('**') && part.endsWith('**') && part.length > 4;
      const inner = preExpandDottedTokens(isBoldSpan ? part.slice(2, -2) : part, lang);

      // Sub-split long text by sentence terminators so pauses align cleanly with grammar
      const sentences = inner.match(/[^.!?।\n]+[.!?।]*\s*/g) ?? [inner];
      for (const sent of sentences) {
        const normalized = normalizeTokensForLanguage(sent, lang);
        if (!normalized) continue;

        const trimmed = normalized.trim();
        const isQuestion = /[?]$/.test(trimmed);
        const isWarning = /\b(warning|caution|never|do not|don't|सावधान|गलती|ध्यान|எச்சரிக்கை|கவனம்)\b/i.test(trimmed);

        let role: ProsodyBeatRole = 'normal';
        let speedMultiplier = 1.0;
        let emphasisGainDb = 0;
        let pauseAfterMs = 210;

        if (isMarkdownHeading) {
          role = 'heading';
          speedMultiplier = 0.94;
          emphasisGainDb = 1.6;
          pauseAfterMs = 340;
        } else if (isWarning) {
          role = 'warning';
          speedMultiplier = 0.93;
          emphasisGainDb = 1.8;
          pauseAfterMs = 280;
        } else if (isBoldSpan) {
          role = 'emphasis';
          speedMultiplier = 0.92;
          emphasisGainDb = 1.5;
          pauseAfterMs = 110;
        } else if (isQuestion) {
          role = 'question';
          speedMultiplier = 0.98;
          emphasisGainDb = 1.1;
          pauseAfterMs = 300;
        } else if (isList) {
          role = 'list-item';
          speedMultiplier = 0.99;
          emphasisGainDb = 0.4;
          pauseAfterMs = 230;
        } else if (/[,;:—–]$/.test(trimmed)) {
          pauseAfterMs = 135;
        }

        const displayClean = sent
          .replace(/\*{1,3}([^*]+)\*{1,3}/g, '$1')
          .replace(/\*+/g, '')
          .replace(/\s+/g, ' ')
          .trim();

        // Prevent short-utterance VITS clipping by merging ultra-short non-heading connectors
        const prev = beats[beats.length - 1];
        if (
          prev &&
          trimmed.split(/\s+/).length <= 2 &&
          !isMarkdownHeading &&
          !isBoldSpan &&
          prev.text.length + trimmed.length < 240
        ) {
          prev.text = `${prev.text} ${trimmed}`.trim();
          prev.displayText = `${prev.displayText ?? prev.text} ${displayClean}`.trim();
          prev.pauseAfterMs = pauseAfterMs;
        } else {
          beats.push({
            text: normalizedForPiperEnd(trimmed),
            displayText: displayClean || trimmed,
            role,
            speedMultiplier,
            emphasisGainDb,
            pauseAfterMs,
          });
        }
      }
    }
  }

  return beats;
}

function normalizedForPiperEnd(text: string): string {
  if (!text) return '';
  // Ensure clean punctuation ending so VITS duration predictor doesn't truncate final syllables
  if (/[.!?।,;:\u0964]$/.test(text)) return text;
  return `${text}.`;
}

export function normalizeTextForTts(rawText: string, lang: VoiceLangGroup): string {
  return buildProsodicBeats(rawText, lang)
    .map((b) => b.text)
    .join(' ');
}
