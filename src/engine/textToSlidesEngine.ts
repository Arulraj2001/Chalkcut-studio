import { GoogleGenAI, Type } from '@google/genai';
import type { PaperTheme, SlideIntent, SlideLayoutKind, SubjectDomain } from '../types/project';
import {
  classifySlideIntent,
  classifySubjectDomain,
  extractChartDataFromText,
  extractComparisonPairs,
  extractFormulaParts,
  extractSentenceBreakdown,
  extractTimelineEvents,
  selectLayoutForSlide,
  SUBJECT_PALETTES,
  type ExtractedChartSpec,
  type ExtractedComparisonSpec,
  type ExtractedFormulaSpec,
  type ExtractedTimelineEvent,
  type SentenceBreakdownSpec,
} from './subjectClassifier';
import { buildDataChartSvgUrl } from './chartSvgBuilder';
import { buildDomainDiagramDataUrl, selectDomainDiagramForSlide } from './diagramGenerators';

export type NarrationStyle = 'teacher' | 'revision' | 'documentary';
export type ContentLanguage = 'en' | 'hi' | 'ta';

export interface GeneratedSlidePlan {
  id: string;
  title: string;
  subtitle?: string;
  layoutKind: SlideLayoutKind;
  subject?: SubjectDomain;
  intent?: SlideIntent;
  bullets: string[];
  highlightTerm?: string;
  keyTakeaway?: string;
  marginNote?: string;
  warningNote?: string;
  tableRows?: string[][];
  quizQuestion?: string;
  quizOptions?: string[];
  correctOptionIndex?: number;
  illustrationId?: string;
  diagramUrl?: string;
  chartSpec?: ExtractedChartSpec;
  formulaSpec?: ExtractedFormulaSpec;
  timelineEvents?: ExtractedTimelineEvent[];
  comparisonSpec?: ExtractedComparisonSpec;
  sentenceBreakdown?: SentenceBreakdownSpec;
  channelName?: string;
  welcomeGreeting?: string;
  customDiagramPrompt?: string;
  customDiagramDataUrl?: string;
  narrationScript: string;
  estimatedSeconds: number;
}

export interface GeneratedDeckPlan {
  deckTitle: string;
  description: string;
  paperTheme: PaperTheme;
  subject: SubjectDomain;
  slides: GeneratedSlidePlan[];
  engineUsed: 'gemini-api' | 'offline-heuristic';
  warnings: string[];
}

export interface TextToSlidesOptions {
  rawText: string;
  deckTitle?: string;
  paperTheme: PaperTheme;
  subjectOverride?: SubjectDomain | 'auto';
  channelName?: string;
  welcomeGreeting?: string;
  includeOutroCta?: boolean;
  language: ContentLanguage;
  narrationStyle: NarrationStyle;
  speakingSpeed: number; // 0.8 .. 1.3
  aiMode: 'offline' | 'gemini';
  geminiApiKey?: string;
  generateDiagrams?: boolean;
  onProgress?: (message: string, percent: number) => void;
}

const ILLUSTRATION_KEYWORDS: Array<{ id: string; keywords: string[] }> = [
  { id: 'ill_cpu', keywords: ['cpu', 'alu', 'register', 'hardware', 'processor', 'port', 'motherboard', 'computer organization', 'i/o'] },
  { id: 'ill_network', keywords: ['network', 'protocol', 'router', 'switch', 'internet', 'email', 'e-banking', 'tcp', 'http', 'osi'] },
  { id: 'ill_shield', keywords: ['cyber', 'virus', 'worm', 'trojan', 'phishing', 'firewall', 'security', 'malware', 'hacking'] },
  { id: 'ill_grammar', keywords: ['grammar', 'noun', 'verb', 'adjective', 'adverb', 'preposition', 'pronoun', 'conjunction', 'interjection', 'sentence', 'cloze', 'error', 'word swap'] },
  { id: 'ill_compass', keywords: ['direction', 'compass', 'north', 'south', 'seating', 'reasoning', 'distance'] },
  { id: 'ill_venn', keywords: ['syllogism', 'only a few', 'venn', 'coding decoding', 'inequality', 'set theory'] },
  { id: 'ill_formula', keywords: ['formula', 'equation', 'quadratic', 'algebra', 'simplification', 'profit', 'interest', 'ratio', 'percentage'] },
  { id: 'ill_polity', keywords: ['constitution', 'polity', 'parliament', 'article', 'executive', 'judiciary', 'government'] },
  { id: 'ill_timeline', keywords: ['history', 'timeline', 'dynasty', 'independence', 'amendment', 'chronology'] },
  { id: 'ill_leaf', keywords: ['plant', 'leaf', 'photosynthesis', 'chlorophyll', 'crop', 'drought', 'soil', 'forest', 'environment', 'sanctuary', 'biology'] },
  { id: 'ill_atom', keywords: ['atom', 'electron', 'molecule', 'physics', 'chemistry', 'energy', 'quantum', 'scientific'] },
  { id: 'ill_triangle', keywords: ['triangle', 'geometry', 'angle', 'theorem', 'pythagoras', 'mensuration', 'cone', 'cylinder'] },
  { id: 'ill_chart', keywords: ['bar graph', 'pie chart', 'line chart', 'radar', 'tabular data', 'caselet', 'gdp', 'revenue'] },
  { id: 'ill_globe', keywords: ['world', 'global', 'trade', 'ocean', 'india', 'pacific', 'geography', 'monsoon', 'neighbouring', 'countries'] },
  { id: 'ill_lightbulb', keywords: ['idea', 'concept', 'principle', 'tip', 'why', 'how', 'solution', 'insight', 'shortcut'] },
  { id: 'ill_book', keywords: ['chapter', 'lesson', 'study', 'notes', 'definition', 'exam', 'vocabulary', 'comprehension'] },
  { id: 'ill_check', keywords: ['summary', 'recap', 'takeaway', 'quiz', 'answer', 'checklist', 'conclusion'] },
];

export function suggestIllustrationId(text: string, subject?: SubjectDomain): string {
  const lower = text.toLowerCase();
  let bestId =
    subject === 'english'
      ? 'ill_grammar'
      : subject === 'computer-science'
        ? 'ill_cpu'
        : subject === 'reasoning'
          ? 'ill_compass'
          : subject === 'quantitative'
            ? 'ill_formula'
            : subject === 'data-interpretation'
              ? 'ill_chart'
              : subject === 'general-awareness'
                ? 'ill_globe'
                : 'ill_book';
  let bestHits = 0;
  for (const entry of ILLUSTRATION_KEYWORDS) {
    let hits = 0;
    for (const kw of entry.keywords) {
      if (lower.includes(kw)) hits += kw.includes(' ') ? 2 : 1;
    }
    if (hits > bestHits) {
      bestHits = hits;
      bestId = entry.id;
    }
  }
  return bestId;
}

function estimateSpeechSeconds(script: string, speed: number): number {
  const words = script.trim().split(/\s+/).filter(Boolean).length;
  const wordsPerSec = 2.35 * Math.max(0.75, Math.min(1.4, speed || 1));
  return Math.max(4, Math.round((words / wordsPerSec) * 10) / 10);
}

function cleanBullet(raw: string): string {
  let text = raw
    .replace(/^[-•*▪◦✓✗]\s+/, '')
    .replace(/^\d+[.)]\s+/, '')
    .replace(/\*\*/g, '');
  // Clean raw markdown table pipe rows when present in single-line bullets
  if (text.includes('|')) {
    const cells = text
      .split('|')
      .map((c) => c.trim())
      .filter(Boolean);
    if (cells.length >= 2) {
      text = `${cells[0]} — ${cells.slice(1).join(': ')}`;
    } else {
      text = text.replace(/\|/g, ' ').trim();
    }
  }
  return text.replace(/\s+/g, ' ').trim();
}

function clampClauseText(raw: string, maxChars: number): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  // Prefer clean sentence or clause boundary first
  const slice = clean.slice(0, maxChars);
  const punctIdx = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('; '), slice.lastIndexOf(' — '));
  if (punctIdx >= Math.floor(maxChars * 0.45)) {
    return slice.slice(0, punctIdx + (slice[punctIdx] === '.' ? 1 : 0)).trim();
  }
  const commaIdx = slice.lastIndexOf(', ');
  if (commaIdx >= Math.floor(maxChars * 0.55)) {
    return slice.slice(0, commaIdx).trim();
  }
  const spaceIdx = slice.lastIndexOf(' ');
  if (spaceIdx > 12) {
    let candidate = slice.slice(0, spaceIdx).trim();
    // Avoid ending on dangling prepositions/articles/conjunctions
    while (/\s+(?:and|or|the|a|an|in|on|at|to|of|for|with|into|by|as|from|that|which)$/i.test(candidate)) {
      candidate = candidate.replace(/\s+\S+$/, '').trim();
    }
    return candidate || slice.slice(0, spaceIdx).trim();
  }
  return slice.trim();
}

function splitIntoSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2);
}

function extractHighlightTerm(title: string, bullets: string[]): string | undefined {
  const combined = `${title} ${bullets.join(' ')}`;
  // Check for colon-separated term
  const colonMatch = combined.match(/\b([A-Z][A-Za-z0-9\s-]{2,28}):/);
  if (colonMatch) return colonMatch[1].trim();
  // Check for quoted or bold term
  const boldMatch = combined.match(/\*\*([^*]{2,30})\*\*/);
  if (boldMatch) return boldMatch[1].trim();
  // Otherwise pick the longest distinctive capitalized phrase in title
  const words = title.split(/\s+/).filter((w) => w.length > 3);
  if (words.length >= 2) return words.slice(0, 2).join(' ');
  return words[0];
}

function buildTeacherNarration(params: {
  title: string;
  bullets: string[];
  highlightTerm?: string;
  intent?: SlideIntent;
  keyTakeaway?: string;
  warningNote?: string;
  quizQuestion?: string;
  quizOptions?: string[];
  correctOptionIndex?: number;
  index: number;
  total: number;
  style: NarrationStyle;
  language: ContentLanguage;
  channelName?: string;
  welcomeGreeting?: string;
  isOutroCta?: boolean;
}): string {
  const {
    title,
    bullets,
    highlightTerm,
    intent,
    keyTakeaway,
    warningNote,
    quizQuestion,
    quizOptions,
    correctOptionIndex,
    index,
    total,
    style,
    language,
    channelName,
    welcomeGreeting,
    isOutroCta,
  } = params;

  const isFirst = index === 0;
  const isLast = index === total - 1;
  const ch = channelName?.trim();

  if (isOutroCta) {
    if (language === 'hi') {
      return `यदि आपको यह पाठ पसंद आया हो, तो कृपया वीडियो को लाइक करें, अपने प्रश्न या उत्तर कमेंट में लिखें, और अगली कक्षा के लिए ${ch ? `${ch} को ` : ''}सब्सक्राइब करके बेल आइकन दबाएं!`;
    }
    if (language === 'ta') {
      return `இந்தப் பாடம் உங்களுக்கு பயனுள்ளதாக இருந்தால், லைக் செய்யுங்கள், உங்கள் சந்தேகங்களை கமெண்ட்டில் பதிவிடுங்கள், மேலும் அடுத்த வகுப்பிற்கு ${ch ? `${ch} ` : ''}சேனலை சப்ஸ்கிரைப் செய்து பெல் ஐகானை அழுத்துங்கள்!`;
    }
    return `If you found this lesson on ${title} helpful, please hit the Like button, share your answers or questions in the Comments, and Subscribe${ch ? ` to ${ch}` : ''} with the bell icon so you never miss the next lesson!`;
  }

  if (language === 'hi') {
    if (isFirst) {
      const hiWelcome = welcomeGreeting?.trim() || `नमस्ते${ch ? `, ${ch} पर` : ''} आज के पाठ "${title}" में आपका स्वागत है। आइए इसे आसान और स्पष्ट चरणों में समझते हैं।`;
      return `${hiWelcome} ${bullets.slice(0, 2).join('। ')}।`.trim();
    }
    if (quizQuestion && quizOptions?.length) {
      const ans = quizOptions[correctOptionIndex ?? 0] ?? quizOptions[0];
      return `चलिए एक छोटा अभ्यास प्रश्न देखते हैं। ${quizQuestion} विकल्पों पर ध्यान दें। सही उत्तर है ${ans}।`;
    }
    const body = bullets.join('। ');
    return `${isLast ? 'अंत में, आइए मुख्य बिंदुओं को दोहराएं।' : 'आगे बढ़ते हैं:'} ${title}। ${body}। ${keyTakeaway ?? ''}`.trim();
  }

  if (language === 'ta') {
    if (isFirst) {
      const taWelcome = welcomeGreeting?.trim() || `வணக்கம்${ch ? `, ${ch} வழியாக` : ''} இன்றைய பாடம் "${title}" பற்றி தெளிவாகக் கற்றுக்கொள்வோம்.`;
      return `${taWelcome} ${bullets.slice(0, 2).join('. ')}.`.trim();
    }
    if (quizQuestion && quizOptions?.length) {
      const ans = quizOptions[correctOptionIndex ?? 0] ?? quizOptions[0];
      return `இப்போது ஒரு சிறிய வினாவைப் பார்ப்போம். ${quizQuestion} சரியான விடை ${ans}.`;
    }
    const body = bullets.join('. ');
    return `${isLast ? 'இறுதியாக, முக்கிய குறிப்புகளை நினைவுகூர்வோம்.' : 'அடுத்ததாக,'} ${title}. ${body}. ${keyTakeaway ?? ''}`.trim();
  }

  // English explanatory teacher / documentary / revision narration (natural phrasing + keyword emphasis)
  const focusTerm = highlightTerm ? `**${highlightTerm}**` : `**${title.replace(/\s*\(\d+\/\d+\)$/, '')}**`;
  const defaultEnIntro =
    style === 'documentary'
      ? `Welcome${ch ? ` to ${ch}` : ''}! Let's begin our deep dive into ${title}.`
      : style === 'revision'
        ? `Welcome${ch ? ` back to ${ch}` : ''}! Let's quickly master ${title}.`
        : `Welcome${ch ? ` to ${ch}` : ''} to this lesson on ${title}. Let's break down every concept clearly.`;
  const opener = isFirst
    ? welcomeGreeting?.trim() || defaultEnIntro
    : isLast
      ? `To wrap everything up, let's review **${title}**.`
      : intent === 'comparison'
        ? `Let's compare the key differences in **${title}**.`
        : intent === 'formula'
          ? `Look closely at the formula and steps for **${title}**.`
          : intent === 'diagram-explanation'
            ? `Follow the visual diagram for **${title}** on screen.`
            : intent === 'definition'
              ? `Here is the core idea behind ${focusTerm}.`
              : index % 2 === 1
                ? `Next, let's understand ${title} clearly.`
                : `Moving forward, notice how ${title} works in practice.`;

  if (quizQuestion && quizOptions && quizOptions.length > 0) {
    const ans = quizOptions[correctOptionIndex ?? 0] ?? quizOptions[0];
    return `${opener} ${quizQuestion} Pause and examine the choices on screen. Notice that the correct answer is **${ans}**.${keyTakeaway ? ` Keep this tip in mind: ${keyTakeaway}.` : ''}`;
  }

  const cleanList = bullets.map((b) => b.replace(/\*\*/g, '').trim()).filter(Boolean);
  let bodyFlow = '';
  if (intent === 'process' && cleanList.length >= 2) {
    bodyFlow = `Start with ${cleanList[0]}. From there, it leads directly into ${cleanList.slice(1).join(', followed by ')}.`;
  } else if (intent === 'comparison' && cleanList.length >= 2) {
    bodyFlow = `On one side, ${cleanList[0]}. In contrast, ${cleanList[1]}${cleanList.length > 2 ? `. Also notice: ${cleanList.slice(2).join(' ')}` : ''}.`;
  } else if (intent === 'definition' && cleanList.length >= 1) {
    bodyFlow = `${cleanList[0]}${cleanList.length > 1 ? `. For example, ${cleanList.slice(1).join(' ')}` : ''}.`;
  } else {
    bodyFlow = cleanList
      .map((b, idx) => {
        if (idx === 0) return b;
        if (idx === 1) return `Even more importantly, ${b.charAt(0).toLowerCase() + b.slice(1)}`;
        return `In addition, ${b.charAt(0).toLowerCase() + b.slice(1)}`;
      })
      .join(' ');
  }

  const extra = [
    bodyFlow,
    keyTakeaway ? `Exam takeaway: **${keyTakeaway}**.` : '',
    warningNote ? `Watch out for this trap: **${warningNote}**.` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return `${opener} ${extra}`.replace(/\s+/g, ' ').trim();
}

interface ParsedSection {
  title: string;
  bodyLines: string[];
}

function splitRawTextIntoSections(rawText: string): ParsedSection[] {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const sections: ParsedSection[] = [];
  let current: ParsedSection | null = null;

  const isHeadingLine = (line: string): string | null => {
    const t = line.trim();
    if (!t) return null;
    const md = t.match(/^#{1,4}\s+(.+)$/);
    if (md) return md[1].trim();
    const topic = t.match(/^(?:topic|chapter|unit|lesson|section|part)\s*\d*[:.\-–]\s*(.+)$/i);
    if (topic) return t;
    if (t.length <= 72 && /^[A-Z0-9][A-Za-z0-9\s,&'():/-]{3,}$/.test(t) && !t.endsWith('.')) {
      return t;
    }
    return null;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const heading = isHeadingLine(trimmed);
    if (heading) {
      if (current && current.bodyLines.length > 0) {
        sections.push(current);
      } else if (current && current.title && sections.length === 0) {
        // Empty top title followed directly by first subsection: advance cleanly to subsection heading
        current.title = heading;
        continue;
      }
      current = { title: heading, bodyLines: [] };
    } else {
      if (!current) {
        current = { title: 'Introduction & Overview', bodyLines: [] };
      }
      current.bodyLines.push(trimmed);
    }
  }
  if (current && (current.bodyLines.length > 0 || sections.length === 0)) {
    sections.push(current);
  }

  // Sub-divide overly long sections while preserving Markdown table header rows across splits
  const balanced: ParsedSection[] = [];
  for (const sec of sections) {
    const joined = sec.bodyLines.join(' ');
    const pipeRows = sec.bodyLines.filter((l) => l.includes('|'));
    const isTableSection =
      pipeRows.length >= 2 && pipeRows.length >= Math.floor(sec.bodyLines.length * 0.6);

    if (isTableSection) {
      const nonSepRows = pipeRows.filter((l) => !/^\s*\|?[-:\s|]+\|?\s*$/.test(l));
      const headerRow = nonSepRows[0];
      const dataRows = nonSepRows.slice(1);
      if (dataRows.length <= 4) {
        balanced.push({ title: sec.title, bodyLines: nonSepRows });
        continue;
      }
      const rowsPerChunk = 3;
      const totalParts = Math.ceil(dataRows.length / rowsPerChunk);
      for (let i = 0; i < dataRows.length; i += rowsPerChunk) {
        const partIdx = Math.floor(i / rowsPerChunk) + 1;
        balanced.push({
          title: totalParts > 1 ? `${sec.title} (${partIdx}/${totalParts})` : sec.title,
          bodyLines: [headerRow, ...dataRows.slice(i, i + rowsPerChunk)],
        });
      }
      continue;
    }

    // Expand overly long prose lines (>140 chars, non-table) BEFORE chunking so bullets never exceed 4 per slide silently
    const expandedLines: string[] = [];
    for (const bl of sec.bodyLines) {
      if (!bl.includes('|') && bl.length > 140) {
        const sents = splitIntoSentences(bl);
        expandedLines.push(...(sents.length > 0 ? sents : [bl]));
      } else {
        expandedLines.push(bl);
      }
    }
    // Remove exact duplicate lines inside section
    const dedupedLines = expandedLines.filter((l, idx, arr) => idx === 0 || l.toLowerCase() !== arr[idx - 1].toLowerCase());
    if (dedupedLines.length === 0) continue;

    // Split cleanly when >4 lines OR >440 characters so no bullet is silently dropped or shrunk tiny
    const totalChars = dedupedLines.join(' ').length;
    if (dedupedLines.length <= 4 && totalChars <= 440) {
      balanced.push({ title: sec.title, bodyLines: dedupedLines });
      continue;
    }

    const chunkSize = totalChars > 720 ? 3 : 4;
    const totalParts = Math.ceil(dedupedLines.length / chunkSize);
    for (let i = 0; i < dedupedLines.length; i += chunkSize) {
      const partIdx = Math.floor(i / chunkSize) + 1;
      balanced.push({
        title: totalParts > 1 ? `${sec.title} (${partIdx}/${totalParts})` : sec.title,
        bodyLines: dedupedLines.slice(i, i + chunkSize),
      });
    }
  }

  return balanced;
}

function buildOutroCtaSlide(params: {
  deckTitle: string;
  subject: SubjectDomain;
  language: ContentLanguage;
  narrationStyle: NarrationStyle;
  speakingSpeed: number;
  channelName?: string;
}): GeneratedSlidePlan {
  const { deckTitle, subject, language, narrationStyle, speakingSpeed, channelName } = params;
  const script = buildTeacherNarration({
    title: deckTitle,
    bullets: [],
    index: 1,
    total: 2,
    style: narrationStyle,
    language,
    channelName,
    isOutroCta: true,
  });

  return {
    id: 'slide_outro_cta',
    title: 'Thanks for Watching!',
    subtitle: 'Found this helpful? Join our learning community:',
    layoutKind: 'outro-cta',
    subject,
    intent: 'summary',
    bullets: [
      'LIKE — Hit thumbs-up if this lesson helped you',
      'COMMENT — Drop your answer or doubts below',
      'SUBSCRIBE — Turn on bell alerts for next class',
    ],
    channelName,
    keyTakeaway: channelName
      ? `Keep learning with ${channelName} · New lessons weekly!`
      : 'Keep practicing & stay tuned for the next lesson!',
    marginNote: channelName || 'Stay Connected!',
    illustrationId: 'ill_check',
    narrationScript: script,
    estimatedSeconds: estimateSpeechSeconds(script, speakingSpeed),
  };
}

export function generateSlidesOfflineHeuristic(options: TextToSlidesOptions): GeneratedDeckPlan {
  const cleaned = options.rawText.trim();
  if (!cleaned) {
    throw new Error('Paste lesson notes, an article, or study material first.');
  }

  const deckSubject: SubjectDomain =
    options.subjectOverride && options.subjectOverride !== 'auto'
      ? options.subjectOverride
      : classifySubjectDomain(cleaned);
  const subjectLabel = SUBJECT_PALETTES[deckSubject].label;

  const rawSections = splitRawTextIntoSections(cleaned);
  const firstH1 = cleaned.match(/^\s*#\s+(.+)$/m)?.[1]?.trim();
  const deckTitle =
    options.deckTitle?.trim() ||
    firstH1 ||
    rawSections[0]?.title.replace(/\s*\(\d+\/\d+\)$/, '') ||
    'Study Lesson Notes';

  const slides: GeneratedSlidePlan[] = [];

  // Build Title Slide from first section heading + high-level summary bullets
  const channelName = options.channelName?.trim() || undefined;
  const welcomeGreeting = options.welcomeGreeting?.trim() || undefined;
  const introPreview = rawSections[0]?.bodyLines.slice(0, 2).map(cleanBullet) ?? [];
  const introScript = buildTeacherNarration({
    title: deckTitle,
    bullets: introPreview.length > 0 ? introPreview : ['Key concepts and visual takeaways from your notes'],
    index: 0,
    total: rawSections.length + 2,
    style: options.narrationStyle,
    language: options.language,
    channelName,
    welcomeGreeting,
  });

  const introDomainDiag = selectDomainDiagramForSlide(deckTitle, cleaned.slice(0, 600), deckSubject);
  slides.push({
    id: 'slide_intro',
    title: deckTitle,
    subtitle: introPreview[0]
      ? clampClauseText(introPreview[0], 96)
      : `${subjectLabel} · Visual Lesson Guide`,
    layoutKind: 'title',
    subject: deckSubject,
    intent: 'intro',
    bullets: introPreview.slice(0, 2).map((b) => clampClauseText(b, 120)),
    highlightTerm: extractHighlightTerm(deckTitle, introPreview),
    marginNote: channelName || subjectLabel,
    keyTakeaway: `${rawSections.length} visual topics explained step by step`,
    channelName,
    welcomeGreeting,
    illustrationId: suggestIllustrationId(cleaned.slice(0, 500), deckSubject),
    diagramUrl: introDomainDiag ? buildDomainDiagramDataUrl(introDomainDiag) : undefined,
    narrationScript: introScript,
    estimatedSeconds: estimateSpeechSeconds(introScript, options.speakingSpeed),
  });

  let previousLayout: SlideLayoutKind = 'title';

  rawSections.forEach((sec, idx) => {
    const joined = sec.bodyLines.join('\n');
    const secSubject: SubjectDomain =
      options.subjectOverride && options.subjectOverride !== 'auto'
        ? options.subjectOverride
        : (() => {
            const local = classifySubjectDomain(`${sec.title} ${joined}`);
            return local === 'general' ? deckSubject : local;
          })();

    const rawBullets = sec.bodyLines
      .map(cleanBullet)
      .filter(Boolean);

    const warningLine = rawBullets.find((b) => /^(?:warning|caution|important|trap|exception)[:\s-]/i.test(b));
    const tipLine = rawBullets.find(
      (b) => b !== warningLine && /^(?:tip|shortcut|trick|key takeaway|remember|note)[:\s-]/i.test(b),
    );
    const allMain = rawBullets
      .filter((b) => b !== warningLine && b !== tipLine)
      .map((b) => clampClauseText(b, 195));
    const mainBullets = allMain.slice(0, 4);

    // Detect explicit markdown pipe tables ONLY (never practice Qs or colon examples)
    const pipeLines = sec.bodyLines.filter((l) => l.includes('|') && !/^\s*\|?[-:\s|]+\|?\s*$/.test(l));
    let tableRows: string[][] | undefined;
    if (pipeLines.length >= 2) {
      tableRows = pipeLines.slice(0, 5).map((l) =>
        l
          .split('|')
          .map((cell) => cell.trim())
          .filter(Boolean)
          .slice(0, 4),
      );
    } else if (
      !/example|practice|question|identify|exercise/i.test(sec.title) &&
      mainBullets.length >= 3 &&
      mainBullets.every((b) => {
        const colon = b.indexOf(':');
        return colon > 2 && colon < 28 && !b.includes('?');
      })
    ) {
      tableRows = [
        ['Term / Concept', 'Key Distinction'],
        ...mainBullets.slice(0, 4).map((b) => {
          const idxColon = b.indexOf(':');
          return [
            b.slice(0, idxColon).trim(),
            clampClauseText(b.slice(idxColon + 1).trim(), 78),
          ];
        }),
      ];
    }

    // Detect quiz / question
    let quizQuestion: string | undefined;
    let quizOptions: string[] | undefined;
    if (joined.includes('?') && sec.bodyLines.length >= 3) {
      const qLine = sec.bodyLines.find((l) => l.includes('?'));
      const optLines = sec.bodyLines.filter((l) => /^([A-D]|\d)[.)]\s+/.test(l)).map(cleanBullet);
      if (qLine && optLines.length >= 2) {
        quizQuestion = qLine;
        quizOptions = optLines.slice(0, 4);
      }
    }

    const chartSpec =
      secSubject === 'data-interpretation' ||
      /\bchart\b|\bgraph\b|\bpie\b|\bradar\b|\bbar\b|\bline\b/i.test(`${sec.title} ${joined}`)
        ? extractChartDataFromText(sec.title, rawBullets, tableRows)
        : null;
    const timelineEvents = extractTimelineEvents(rawBullets);
    const formulaSpec = extractFormulaParts(rawBullets);
    const comparisonSpec = extractComparisonPairs(sec.title, rawBullets);
    const sentenceBreakdown =
      secSubject === 'english' ? extractSentenceBreakdown(sec.title, rawBullets) : null;

    const intent = classifySlideIntent({
      title: sec.title,
      bodyText: joined,
      bullets: mainBullets,
      subject: secSubject,
      hasQuiz: Boolean(quizQuestion && quizOptions),
      hasTable: Boolean(tableRows && tableRows.length >= 3),
      hasChart: Boolean(chartSpec),
      hasTimeline: Boolean(timelineEvents),
      hasFormula: Boolean(formulaSpec),
    });

    const layout = selectLayoutForSlide({
      intent,
      subject: secSubject,
      title: sec.title,
      bodyText: joined,
      bullets: mainBullets,
      hasQuiz: Boolean(quizQuestion && quizOptions),
      hasTable: Boolean(tableRows && tableRows.length >= 3),
      hasChart: Boolean(chartSpec),
      hasTimeline: Boolean(timelineEvents),
      hasFormula: Boolean(formulaSpec),
      hasComparison: Boolean(comparisonSpec),
      hasSentenceBreakdown: Boolean(sentenceBreakdown),
      previousLayout,
      slideIndex: idx,
    });
    previousLayout = layout;

    let diagramUrl: string | undefined;
    if (chartSpec) {
      diagramUrl = buildDataChartSvgUrl(chartSpec);
    } else {
      const diagId = selectDomainDiagramForSlide(sec.title, joined, secSubject);
      if (diagId) {
        diagramUrl = buildDomainDiagramDataUrl(diagId);
      }
    }

    let finalBullets = mainBullets.length > 0 ? mainBullets : [sec.title];
    if (chartSpec && (mainBullets.length === 0 || pipeLines.length >= 2 && pipeLines.length >= sec.bodyLines.length * 0.6)) {
      const derivedInsights: string[] = [];
      for (const s of chartSpec.series.slice(0, 2)) {
        let maxIdx = 0;
        let minIdx = 0;
        s.values.forEach((v, i) => {
          if (v > s.values[maxIdx]) maxIdx = i;
          if (v < s.values[minIdx]) minIdx = i;
        });
        const total = s.values.reduce((acc, v) => acc + v, 0);
        const avg = s.values.length > 0 ? (total / s.values.length).toFixed(1) : '0';
        derivedInsights.push(
          `${s.name}: Peak at ${chartSpec.labels[maxIdx] ?? ''} (${s.values[maxIdx]}), Lowest at ${chartSpec.labels[minIdx] ?? ''} (${s.values[minIdx]}), Avg ${avg}`,
        );
      }
      if (chartSpec.labels.length > 0) {
        derivedInsights.push(`Covers ${chartSpec.labels.join(', ')} (${chartSpec.chartType.toUpperCase()} view)`);
      }
      finalBullets = derivedInsights.slice(0, 3);
    }

    const highlightTerm = extractHighlightTerm(sec.title, finalBullets);
    const cleanedTip = tipLine?.replace(/^(?:tip|shortcut|trick|key takeaway|remember|note)[:\s-]*/i, '').trim();
    const narrationBullets =
      finalBullets.length > 0 ? finalBullets : rawBullets.length > 0 ? rawBullets : [sec.title];
    const narrationScript = buildTeacherNarration({
      title: sec.title,
      bullets: narrationBullets,
      highlightTerm,
      intent,
      keyTakeaway: cleanedTip,
      warningNote: warningLine?.replace(/^(?:warning|caution|important|trap|exception)[:\s-]*/i, ''),
      quizQuestion,
      quizOptions,
      correctOptionIndex: 0,
      index: idx + 1,
      total: rawSections.length + 2,
      style: options.narrationStyle,
      language: options.language,
    });

    slides.push({
      id: `slide_${idx + 1}`,
      title: sec.title,
      layoutKind: layout,
      subject: secSubject,
      intent,
      bullets: finalBullets,
      highlightTerm,
      marginNote: highlightTerm ? clampClauseText(highlightTerm, 26) : SUBJECT_PALETTES[secSubject].label,
      warningNote: warningLine,
      tableRows,
      quizQuestion,
      quizOptions,
      correctOptionIndex: 0,
      keyTakeaway: cleanedTip,
      illustrationId: suggestIllustrationId(`${sec.title} ${joined}`, secSubject),
      diagramUrl,
      chartSpec: chartSpec ?? undefined,
      formulaSpec: formulaSpec ?? undefined,
      timelineEvents: timelineEvents ?? undefined,
      comparisonSpec: comparisonSpec ?? undefined,
      sentenceBreakdown: sentenceBreakdown ?? undefined,
      narrationScript,
      estimatedSeconds: estimateSpeechSeconds(narrationScript, options.speakingSpeed),
    });
  });

  // Final Structured Multi-Card Summary Slide
  const recapBullets = slides
    .slice(1, 5)
    .map((s) => `${s.title.replace(/\s*\(\d+\/\d+\)$/, '')}: ${clampClauseText(s.bullets[0] ?? '', 92)}`);
  const recapScript = buildTeacherNarration({
    title: 'Key Takeaways & Revision Recap',
    bullets: recapBullets.length > 0 ? recapBullets : ['Review the highlighted points and practice with examples'],
    index: slides.length,
    total: slides.length + 1,
    style: options.narrationStyle,
    language: options.language,
  });

  slides.push({
    id: 'slide_recap',
    title: 'Quick Revision Summary',
    layoutKind: 'summary',
    subject: deckSubject,
    intent: 'summary',
    bullets: recapBullets.length > 0 ? recapBullets : ['Remember the core concepts', 'Review highlighted terms'],
    keyTakeaway: 'Review key cards & practice quiz items!',
    marginNote: 'Exam Focus!',
    illustrationId: 'ill_check',
    narrationScript: recapScript,
    estimatedSeconds: estimateSpeechSeconds(recapScript, options.speakingSpeed),
  });

  if (options.includeOutroCta !== false) {
    slides.push(
      buildOutroCtaSlide({
        deckTitle,
        subject: deckSubject,
        language: options.language,
        narrationStyle: options.narrationStyle,
        speakingSpeed: options.speakingSpeed,
        channelName,
      }),
    );
  }

  return {
    deckTitle,
    description: `Generated offline (${subjectLabel}) from ${cleaned.split(/\s+/).length} words of study content`,
    paperTheme: options.paperTheme,
    subject: deckSubject,
    slides,
    engineUsed: 'offline-heuristic',
    warnings: [],
  };
}

export async function generateSlidesWithGemini(options: TextToSlidesOptions): Promise<GeneratedDeckPlan> {
  const apiKey = options.geminiApiKey?.trim();
  if (!apiKey) {
    throw new Error('Enter a Gemini API key or switch to Offline Heuristic mode.');
  }
  const cleaned = options.rawText.trim();
  if (!cleaned) {
    throw new Error('Paste lesson notes, an article, or study material first.');
  }

  const ai = new GoogleGenAI({ apiKey });
  const warnings: string[] = [];

  // Split huge chapters into ~12,000 char chunks so multi-hour lecture sources don't exceed output limits
  const chunkSize = 12000;
  const textChunks: string[] = [];
  for (let i = 0; i < cleaned.length; i += chunkSize) {
    textChunks.push(cleaned.slice(i, i + chunkSize));
  }

  const languageLabel =
    options.language === 'hi' ? 'Hindi (Devanagari)' : options.language === 'ta' ? 'Tamil' : 'English';
  const styleDesc =
    options.narrationStyle === 'documentary'
      ? 'engaging documentary storyteller explaining concepts vividly'
      : options.narrationStyle === 'revision'
        ? 'crisp exam-focused tutor highlighting key facts and memory hooks'
        : 'warm, clear classroom teacher explaining step by step';

  const deckSubject: SubjectDomain =
    options.subjectOverride && options.subjectOverride !== 'auto'
      ? options.subjectOverride
      : classifySubjectDomain(`${options.deckTitle?.trim() || ''} ${cleaned}`);

  const allSlides: GeneratedSlidePlan[] = [];
  let resolvedDeckTitle = options.deckTitle?.trim() || '';

  for (let cIdx = 0; cIdx < textChunks.length; cIdx++) {
    options.onProgress?.(
      `Analyzing content with Gemini (${cIdx + 1}/${textChunks.length})...`,
      Math.round(((cIdx + 0.3) / textChunks.length) * 60),
    );

    const prompt = `Convert the following educational source text (${SUBJECT_PALETTES[deckSubject].label}) into visual study-notebook slides and teacher-style voiceover scripts.

STRICT RULES:
1. Preserve the original meaning and facts ONLY. NEVER invent facts, statistics, dates, or unsupported claims.
2. Divide logically into bite-sized slides (max 3-4 crisp bullets per slide, under 20 words per bullet, zero overcrowding).
3. Vary layoutKind across consecutive slides according to pedagogical intent using:
   "title", "definition", "explanation", "steps-flow", "formula-board", "chart-insight", "diagram-focal", "timeline-track", "sentence-breakdown", "before-after", "grid-puzzle", "worked-example", "qa-card", "sketch-table", "quiz-circle", "mind-map", "summary".
4. Write narrationScript in ${languageLabel} as a ${styleDesc}. Expand on bullet points naturally instead of reading them word-for-word, and include smooth topic transitions.
5. For table slides, populate tableRows (2-5 rows, 2-4 columns) preserving exact headers. For quiz/qa slides, populate quizQuestion, quizOptions (3-4 items), and correctOptionIndex.
6. For illustrationId, pick the closest from: ill_cpu, ill_network, ill_shield, ill_grammar, ill_compass, ill_venn, ill_formula, ill_polity, ill_timeline, ill_atom, ill_leaf, ill_triangle, ill_chart, ill_globe, ill_lightbulb, ill_book, ill_check.

SOURCE TEXT (Part ${cIdx + 1} of ${textChunks.length}):
"""
${textChunks[cIdx]}
"""`;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            deckTitle: { type: Type.STRING },
            slides: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  subtitle: { type: Type.STRING },
                  layoutKind: { type: Type.STRING },
                  bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                  highlightTerm: { type: Type.STRING },
                  keyTakeaway: { type: Type.STRING },
                  marginNote: { type: Type.STRING },
                  warningNote: { type: Type.STRING },
                  tableRows: {
                    type: Type.ARRAY,
                    items: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  quizQuestion: { type: Type.STRING },
                  quizOptions: { type: Type.ARRAY, items: { type: Type.STRING } },
                  correctOptionIndex: { type: Type.INTEGER },
                  illustrationId: { type: Type.STRING },
                  customDiagramPrompt: { type: Type.STRING },
                  narrationScript: { type: Type.STRING },
                },
                required: ['title', 'layoutKind', 'bullets', 'narrationScript'],
              },
            },
          },
          required: ['deckTitle', 'slides'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}') as {
      deckTitle?: string;
      slides?: Array<Partial<GeneratedSlidePlan>>;
    };

    if (!resolvedDeckTitle && parsed.deckTitle) {
      resolvedDeckTitle = parsed.deckTitle;
    }

    const chunkSlides = parsed.slides ?? [];
    for (let sIdx = 0; sIdx < chunkSlides.length; sIdx++) {
      const s = chunkSlides[sIdx];
      const validLayouts = new Set<SlideLayoutKind>([
        'title',
        'definition',
        'explanation',
        'steps',
        'steps-flow',
        'comparison',
        'before-after',
        'quiz',
        'quiz-circle',
        'qa-card',
        'summary',
        'sticky-recap',
        'two-column-sketch',
        'mind-map',
        'sketch-table',
        'formula-board',
        'chart-insight',
        'diagram-focal',
        'timeline-track',
        'sentence-breakdown',
        'grid-puzzle',
        'worked-example',
        'outro-cta',
      ]);
      const bullets = (s.bullets ?? []).slice(0, 4).map((b) => clampClauseText(String(b), 180));
      const slideTitle = s.title || `Section ${allSlides.length + 1}`;
      const joined = `${slideTitle} ${bullets.join(' ')}`;
      const secSubject =
        options.subjectOverride && options.subjectOverride !== 'auto'
          ? options.subjectOverride
          : classifySubjectDomain(joined);
      const chartSpec = extractChartDataFromText(slideTitle, bullets, s.tableRows);
      const timelineEvents = extractTimelineEvents(bullets);
      const formulaSpec = extractFormulaParts(bullets);
      const comparisonSpec = extractComparisonPairs(slideTitle, bullets);
      const sentenceBreakdown =
        secSubject === 'english' ? extractSentenceBreakdown(slideTitle, bullets) : null;

      const intent = classifySlideIntent({
        title: slideTitle,
        bodyText: joined,
        bullets,
        subject: secSubject,
        hasQuiz: Boolean(s.quizQuestion && s.quizOptions?.length),
        hasTable: Boolean(s.tableRows && s.tableRows.length >= 2),
        hasChart: Boolean(chartSpec),
        hasTimeline: Boolean(timelineEvents),
        hasFormula: Boolean(formulaSpec),
      });

      const layoutKind: SlideLayoutKind = validLayouts.has(s.layoutKind as SlideLayoutKind)
        ? (s.layoutKind as SlideLayoutKind)
        : selectLayoutForSlide({
            intent,
            subject: secSubject,
            title: slideTitle,
            bodyText: joined,
            bullets,
            hasQuiz: Boolean(s.quizQuestion && s.quizOptions?.length),
            hasTable: Boolean(s.tableRows && s.tableRows.length >= 2),
            hasChart: Boolean(chartSpec),
            hasTimeline: Boolean(timelineEvents),
            hasFormula: Boolean(formulaSpec),
            hasComparison: Boolean(comparisonSpec),
            hasSentenceBreakdown: Boolean(sentenceBreakdown),
            previousLayout: allSlides[allSlides.length - 1]?.layoutKind,
            slideIndex: allSlides.length,
          });

      let diagramUrl: string | undefined;
      if (chartSpec) {
        diagramUrl = buildDataChartSvgUrl(chartSpec);
      } else {
        const diagId = selectDomainDiagramForSlide(slideTitle, joined, secSubject);
        if (diagId) {
          diagramUrl = buildDomainDiagramDataUrl(diagId);
        }
      }

      const narration = (s.narrationScript || bullets.join('. ') || slideTitle).trim();

      const slidePlan: GeneratedSlidePlan = {
        id: `ai_slide_${cIdx}_${sIdx}`,
        title: slideTitle,
        subtitle: s.subtitle,
        layoutKind,
        subject: secSubject,
        intent,
        bullets,
        highlightTerm: s.highlightTerm,
        keyTakeaway: s.keyTakeaway,
        marginNote: s.marginNote || SUBJECT_PALETTES[secSubject].label,
        warningNote: s.warningNote,
        tableRows: s.tableRows,
        quizQuestion: s.quizQuestion,
        quizOptions: s.quizOptions,
        correctOptionIndex: s.correctOptionIndex,
        illustrationId: s.illustrationId || suggestIllustrationId(joined, secSubject),
        diagramUrl,
        chartSpec: chartSpec ?? undefined,
        formulaSpec: formulaSpec ?? undefined,
        timelineEvents: timelineEvents ?? undefined,
        comparisonSpec: comparisonSpec ?? undefined,
        sentenceBreakdown: sentenceBreakdown ?? undefined,
        customDiagramPrompt: s.customDiagramPrompt,
        narrationScript: narration,
        estimatedSeconds: estimateSpeechSeconds(narration, options.speakingSpeed),
      };

      // Optional Gemini Sketch Diagram image generation
      if (
        options.generateDiagrams &&
        slidePlan.customDiagramPrompt &&
        (layoutKind === 'explanation' || layoutKind === 'two-column-sketch' || layoutKind === 'diagram-focal') &&
        allSlides.length < 6
      ) {
        try {
          options.onProgress?.(`Drawing custom sketch diagram for "${slidePlan.title}"...`, 70);
          const imgResp = await ai.models.generateContent({
            model: 'gemini-2.5-flash-image',
            contents: `Hand-drawn colored marker & ink educational sketch illustration on warm cream #FAF6EB notebook paper, clean label-free diagram for: ${slidePlan.customDiagramPrompt}`,
          });
          const part = imgResp.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
          if (part?.inlineData?.data) {
            const mime = part.inlineData.mimeType || 'image/png';
            slidePlan.customDiagramDataUrl = `data:${mime};base64,${part.inlineData.data}`;
          }
        } catch {
          warnings.push(`Used built-in vector diagram for "${slidePlan.title}" (Gemini image model unavailable on this key).`);
        }
      }

      allSlides.push(slidePlan);
    }
  }

  if (allSlides.length === 0) {
    warnings.push('Gemini returned no slides; fell back to offline heuristic structuring.');
    return generateSlidesOfflineHeuristic(options);
  }

  const chName = options.channelName?.trim() || undefined;
  const greeting = options.welcomeGreeting?.trim() || undefined;
  if (allSlides[0]) {
    allSlides[0].channelName = chName;
    allSlides[0].welcomeGreeting = greeting;
  }
  if (
    options.includeOutroCta !== false &&
    allSlides[allSlides.length - 1]?.layoutKind !== 'outro-cta'
  ) {
    allSlides.push(
      buildOutroCtaSlide({
        deckTitle: resolvedDeckTitle || 'AI Study Presentation',
        subject: deckSubject,
        language: options.language,
        narrationStyle: options.narrationStyle,
        speakingSpeed: options.speakingSpeed,
        channelName: chName,
      }),
    );
  }

  return {
    deckTitle: resolvedDeckTitle || 'AI Study Presentation',
    description: `Generated via Gemini API (${SUBJECT_PALETTES[deckSubject].label}) from ${cleaned.split(/\s+/).length} words`,
    paperTheme: options.paperTheme,
    subject: deckSubject,
    slides: allSlides,
    engineUsed: 'gemini-api',
    warnings,
  };
}

export async function generateDeckPlan(options: TextToSlidesOptions): Promise<GeneratedDeckPlan> {
  if (options.aiMode === 'gemini') {
    return generateSlidesWithGemini(options);
  }
  options.onProgress?.('Structuring slides and teacher scripts offline...', 40);
  return generateSlidesOfflineHeuristic(options);
}
