import { GoogleGenAI, Type } from '@google/genai';
import type { PaperTheme, SlideLayoutKind } from '../types/project';

export type NarrationStyle = 'teacher' | 'revision' | 'documentary';
export type ContentLanguage = 'en' | 'hi' | 'ta';

export interface GeneratedSlidePlan {
  id: string;
  title: string;
  subtitle?: string;
  layoutKind: SlideLayoutKind;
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
  customDiagramPrompt?: string;
  customDiagramDataUrl?: string;
  narrationScript: string;
  estimatedSeconds: number;
}

export interface GeneratedDeckPlan {
  deckTitle: string;
  description: string;
  paperTheme: PaperTheme;
  slides: GeneratedSlidePlan[];
  engineUsed: 'gemini-api' | 'offline-heuristic';
  warnings: string[];
}

export interface TextToSlidesOptions {
  rawText: string;
  deckTitle?: string;
  paperTheme: PaperTheme;
  language: ContentLanguage;
  narrationStyle: NarrationStyle;
  speakingSpeed: number; // 0.8 .. 1.3
  aiMode: 'offline' | 'gemini';
  geminiApiKey?: string;
  generateDiagrams?: boolean;
  onProgress?: (message: string, percent: number) => void;
}

const ILLUSTRATION_KEYWORDS: Array<{ id: string; keywords: string[] }> = [
  { id: 'ill_leaf', keywords: ['plant', 'leaf', 'photosynthesis', 'chlorophyll', 'crop', 'drought', 'soil', 'forest', 'environment', 'bird', 'sanctuary', 'biology'] },
  { id: 'ill_atom', keywords: ['atom', 'electron', 'molecule', 'physics', 'chemistry', 'energy', 'quantum', 'cyber', 'ai', 'tech', 'fiber', 'drdo'] },
  { id: 'ill_triangle', keywords: ['triangle', 'math', 'geometry', 'angle', 'theorem', 'formula', 'equation', 'pythagoras', 'algebra', 'proof'] },
  { id: 'ill_chart', keywords: ['chart', 'growth', 'percent', 'rate', 'scheme', 'budget', 'economy', 'rank', 'data', 'finance', 'cost', 'crore', 'rs', '₹'] },
  { id: 'ill_globe', keywords: ['world', 'global', 'trade', 'maritime', 'ocean', 'india', 'pacific', 'history', 'route', 'monsoon', 'country', 'state', 'sport', 'cup'] },
  { id: 'ill_lightbulb', keywords: ['idea', 'concept', 'principle', 'tip', 'why', 'how', 'solution', 'insight', 'key'] },
  { id: 'ill_book', keywords: ['chapter', 'lesson', 'study', 'notes', 'definition', 'exam', 'revision', 'culture', 'language', 'grammar'] },
  { id: 'ill_check', keywords: ['summary', 'recap', 'takeaway', 'quiz', 'answer', 'checklist', 'review', 'conclusion'] },
];

export function suggestIllustrationId(text: string): string {
  const lower = text.toLowerCase();
  let bestId = 'ill_lightbulb';
  let bestHits = 0;
  for (const entry of ILLUSTRATION_KEYWORDS) {
    let hits = 0;
    for (const kw of entry.keywords) {
      if (lower.includes(kw)) hits++;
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
  return raw
    .replace(/^[-•*▪◦]\s+/, '')
    .replace(/^\d+[.)]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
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
  keyTakeaway?: string;
  warningNote?: string;
  quizQuestion?: string;
  quizOptions?: string[];
  correctOptionIndex?: number;
  index: number;
  total: number;
  style: NarrationStyle;
  language: ContentLanguage;
}): string {
  const {
    title,
    bullets,
    keyTakeaway,
    warningNote,
    quizQuestion,
    quizOptions,
    correctOptionIndex,
    index,
    total,
    style,
    language,
  } = params;

  const isFirst = index === 0;
  const isLast = index === total - 1;

  if (language === 'hi') {
    if (isFirst) {
      return `नमस्ते, आज के पाठ "${title}" में आपका स्वागत है। आइए इसे आसान और स्पष्ट चरणों में समझते हैं। ${bullets.slice(0, 2).join('। ')}।`;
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
      return `வணக்கம், இன்றைய பாடம் "${title}" பற்றி தெளிவாகக் கற்றுக்கொள்வோம். ${bullets.slice(0, 2).join('. ')}.`;
    }
    if (quizQuestion && quizOptions?.length) {
      const ans = quizOptions[correctOptionIndex ?? 0] ?? quizOptions[0];
      return `இப்போது ஒரு சிறிய வினாவைப் பார்ப்போம். ${quizQuestion} சரியான விடை ${ans}.`;
    }
    const body = bullets.join('. ');
    return `${isLast ? 'இறுதியாக, முக்கிய குறிப்புகளை நினைவுகூர்வோம்.' : 'அடுத்ததாக,'} ${title}. ${body}. ${keyTakeaway ?? ''}`.trim();
  }

  // English natural teacher / documentary / revision narration
  const opener = isFirst
    ? style === 'documentary'
      ? `Let's begin our deep dive into ${title}.`
      : style === 'revision'
        ? `Welcome! Let's quickly master ${title}.`
        : `Welcome to this lesson on ${title}. Let's break down the big idea clearly.`
    : isLast
      ? `To wrap everything up, let's review ${title}.`
      : index % 2 === 1
        ? `Next, let's look closely at ${title}.`
        : `Moving forward, here is what you need to know about ${title}.`;

  if (quizQuestion && quizOptions && quizOptions.length > 0) {
    const ans = quizOptions[correctOptionIndex ?? 0] ?? quizOptions[0];
    return `${opener} ${quizQuestion} Take a moment to check the choices on screen. Notice that the correct answer is ${ans}.${keyTakeaway ? ` ${keyTakeaway}` : ''}`;
  }

  const expandedPoints = bullets
    .map((b, idx) => {
      const clean = b.replace(/\*\*/g, '').trim();
      if (!clean) return '';
      if (idx === 0) return `First, ${clean.charAt(0).toLowerCase() + clean.slice(1)}`;
      if (idx === 1) return `In addition, ${clean.charAt(0).toLowerCase() + clean.slice(1)}`;
      return `Also keep in mind that ${clean.charAt(0).toLowerCase() + clean.slice(1)}`;
    })
    .filter(Boolean)
    .join(' ');

  const extra = [
    expandedPoints,
    keyTakeaway ? `The key takeaway here is: ${keyTakeaway}.` : '',
    warningNote ? `Important note to watch out for: ${warningNote}.` : '',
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
        // Carry over solitary title as section heading
        current.title = `${current.title} — ${heading}`;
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

  // Sub-divide overly long sections (> 4 bullets or > 650 chars) so slides stay uncluttered
  const balanced: ParsedSection[] = [];
  for (const sec of sections) {
    const joined = sec.bodyLines.join(' ');
    if (sec.bodyLines.length <= 4 && joined.length <= 520) {
      balanced.push(sec);
      continue;
    }
    const units =
      sec.bodyLines.length >= 4
        ? sec.bodyLines
        : splitIntoSentences(joined);

    const chunkSize = 3;
    for (let i = 0; i < units.length; i += chunkSize) {
      const partIdx = Math.floor(i / chunkSize) + 1;
      const totalParts = Math.ceil(units.length / chunkSize);
      balanced.push({
        title: totalParts > 1 ? `${sec.title} (${partIdx}/${totalParts})` : sec.title,
        bodyLines: units.slice(i, i + chunkSize),
      });
    }
  }

  return balanced;
}

export function generateSlidesOfflineHeuristic(options: TextToSlidesOptions): GeneratedDeckPlan {
  const cleaned = options.rawText.trim();
  if (!cleaned) {
    throw new Error('Paste lesson notes, an article, or study material first.');
  }

  const rawSections = splitRawTextIntoSections(cleaned);
  const deckTitle =
    options.deckTitle?.trim() ||
    rawSections[0]?.title.replace(/\s*\(\d+\/\d+\)$/, '') ||
    'Study Lesson Notes';

  // Ensure a crisp Title slide + content slides + Recap slide if deck is multi-topic
  const layoutRotation: SlideLayoutKind[] = [
    'two-column-sketch',
    'mind-map',
    'explanation',
    'sketch-table',
    'quiz-circle',
    'definition',
  ];

  const slides: GeneratedSlidePlan[] = [];

  // Build Title Slide from first section heading + high-level summary bullets
  const introPreview = rawSections[0]?.bodyLines.slice(0, 2).map(cleanBullet) ?? [];
  const introScript = buildTeacherNarration({
    title: deckTitle,
    bullets: introPreview.length > 0 ? introPreview : ['Key concepts and visual takeaways from your notes'],
    index: 0,
    total: rawSections.length + 2,
    style: options.narrationStyle,
    language: options.language,
  });

  slides.push({
    id: 'slide_intro',
    title: deckTitle,
    subtitle: introPreview[0]?.slice(0, 110) || 'Visual Study Guide & Key Concepts',
    layoutKind: 'title',
    bullets: introPreview.slice(0, 2),
    highlightTerm: extractHighlightTerm(deckTitle, introPreview),
    marginNote: 'Read thoroughly!',
    keyTakeaway: 'Focus on highlighted terms and diagrams',
    illustrationId: suggestIllustrationId(cleaned.slice(0, 500)),
    narrationScript: introScript,
    estimatedSeconds: estimateSpeechSeconds(introScript, options.speakingSpeed),
  });

  rawSections.forEach((sec, idx) => {
    const joined = sec.bodyLines.join('\n');
    const rawBullets = sec.bodyLines
      .flatMap((line) => (line.length > 165 ? splitIntoSentences(line) : [line]))
      .map(cleanBullet)
      .filter(Boolean);

    // Extract warnings if present
    const warningLine = rawBullets.find((b) => /^(warning|caution|important|note)[:\s-]/i.test(b));
    const mainBullets = rawBullets
      .filter((b) => b !== warningLine)
      .slice(0, 4)
      .map((b) => (b.length > 140 ? `${b.slice(0, 137)}...` : b));

    // Detect markdown table or key-value pairs for sketch-table
    const pipeLines = sec.bodyLines.filter((l) => l.includes('|') && !/^\s*\|?[-:\s|]+\|?\s*$/.test(l));
    let tableRows: string[][] | undefined;
    if (pipeLines.length >= 2) {
      tableRows = pipeLines.slice(0, 4).map((l) =>
        l
          .split('|')
          .map((cell) => cell.trim())
          .filter(Boolean)
          .slice(0, 3),
      );
    } else if (mainBullets.length >= 2 && mainBullets.every((b) => b.includes(':'))) {
      tableRows = [
        ['Concept / Item', 'Key Detail'],
        ...mainBullets.slice(0, 3).map((b) => {
          const [k, ...rest] = b.split(':');
          return [k.trim().slice(0, 36), rest.join(':').trim().slice(0, 72)];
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

    // Pick varied layout so consecutive slides never look identical
    let layout: SlideLayoutKind;
    if (quizQuestion && quizOptions) {
      layout = 'quiz-circle';
    } else if (tableRows && tableRows.length >= 3) {
      layout = 'sketch-table';
    } else if (/\bvs\.?\b|\bversus\b|\bcompare\b/i.test(sec.title + ' ' + joined)) {
      layout = 'two-column-sketch';
    } else if (mainBullets.length === 3 && idx % 2 === 1) {
      layout = 'mind-map';
    } else {
      layout = layoutRotation[idx % layoutRotation.length];
      if (layout === 'quiz-circle' && !quizQuestion) layout = 'explanation';
      if (layout === 'sketch-table' && !tableRows) layout = 'two-column-sketch';
    }

    const highlightTerm = extractHighlightTerm(sec.title, mainBullets);
    const keyTakeaway = mainBullets[mainBullets.length - 1];
    const narrationScript = buildTeacherNarration({
      title: sec.title,
      bullets: mainBullets.length > 0 ? mainBullets : [sec.title],
      keyTakeaway: mainBullets.length > 1 ? undefined : keyTakeaway,
      warningNote: warningLine?.replace(/^(warning|caution|important|note)[:\s-]*/i, ''),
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
      bullets: mainBullets.length > 0 ? mainBullets : [sec.title],
      highlightTerm,
      marginNote: highlightTerm ? `Key: ${highlightTerm}` : undefined,
      warningNote: warningLine,
      tableRows,
      quizQuestion,
      quizOptions,
      correctOptionIndex: 0,
      keyTakeaway,
      illustrationId: suggestIllustrationId(`${sec.title} ${joined}`),
      narrationScript,
      estimatedSeconds: estimateSpeechSeconds(narrationScript, options.speakingSpeed),
    });
  });

  // Final Sticky Recap Slide
  const recapBullets = slides
    .slice(1, 5)
    .map((s) => `${s.title}: ${s.bullets[0] ?? ''}`.slice(0, 95));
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
    title: 'Quick Revision Recap',
    layoutKind: 'sticky-recap',
    bullets: recapBullets.length > 0 ? recapBullets : ['Remember the core concepts', 'Review highlighted terms'],
    keyTakeaway: 'Pause & test yourself on each point!',
    marginNote: 'Exam Focus!',
    illustrationId: 'ill_check',
    narrationScript: recapScript,
    estimatedSeconds: estimateSpeechSeconds(recapScript, options.speakingSpeed),
  });

  return {
    deckTitle,
    description: `Generated offline from ${cleaned.split(/\s+/).length} words of study content`,
    paperTheme: options.paperTheme,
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

  const allSlides: GeneratedSlidePlan[] = [];
  let resolvedDeckTitle = options.deckTitle?.trim() || '';

  for (let cIdx = 0; cIdx < textChunks.length; cIdx++) {
    options.onProgress?.(
      `Analyzing content with Gemini (${cIdx + 1}/${textChunks.length})...`,
      Math.round(((cIdx + 0.3) / textChunks.length) * 60),
    );

    const prompt = `Convert the following educational source text into visual study-notebook slides and teacher-style voiceover scripts.

STRICT RULES:
1. Preserve the original meaning and facts ONLY. NEVER invent facts, statistics, dates, or unsupported claims.
2. Divide logically into bite-sized slides (max 3-4 short bullets per slide, under 18 words per bullet, zero overcrowding).
3. Vary layoutKind across consecutive slides using: "title", "explanation", "two-column-sketch", "mind-map", "sketch-table", "quiz-circle", "definition", "sticky-recap".
4. Write narrationScript in ${languageLabel} as a ${styleDesc}. Expand on bullet points naturally instead of reading them word-for-word, and include smooth topic transitions.
5. For table slides, populate tableRows (2-4 rows, 2-3 columns). For quiz slides, populate quizQuestion, quizOptions (3-4 items), and correctOptionIndex.
6. For illustrationId, pick the closest from: ill_atom, ill_leaf, ill_triangle, ill_chart, ill_globe, ill_lightbulb, ill_book, ill_check.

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
        'comparison',
        'quiz',
        'summary',
        'two-column-sketch',
        'mind-map',
        'sketch-table',
        'quiz-circle',
        'sticky-recap',
      ]);
      const layoutKind: SlideLayoutKind = validLayouts.has(s.layoutKind as SlideLayoutKind)
        ? (s.layoutKind as SlideLayoutKind)
        : 'explanation';
      const narration = (s.narrationScript || s.bullets?.join('. ') || s.title || '').trim();

      const slidePlan: GeneratedSlidePlan = {
        id: `ai_slide_${cIdx}_${sIdx}`,
        title: s.title || `Section ${allSlides.length + 1}`,
        subtitle: s.subtitle,
        layoutKind,
        bullets: (s.bullets ?? []).slice(0, 4),
        highlightTerm: s.highlightTerm,
        keyTakeaway: s.keyTakeaway,
        marginNote: s.marginNote,
        warningNote: s.warningNote,
        tableRows: s.tableRows,
        quizQuestion: s.quizQuestion,
        quizOptions: s.quizOptions,
        correctOptionIndex: s.correctOptionIndex,
        illustrationId: s.illustrationId || suggestIllustrationId(`${s.title ?? ''} ${(s.bullets ?? []).join(' ')}`),
        customDiagramPrompt: s.customDiagramPrompt,
        narrationScript: narration,
        estimatedSeconds: estimateSpeechSeconds(narration, options.speakingSpeed),
      };

      // Optional Gemini Sketch Diagram image generation
      if (
        options.generateDiagrams &&
        slidePlan.customDiagramPrompt &&
        (layoutKind === 'explanation' || layoutKind === 'two-column-sketch') &&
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

  return {
    deckTitle: resolvedDeckTitle || 'AI Study Presentation',
    description: `Generated via Gemini API from ${cleaned.split(/\s+/).length} words`,
    paperTheme: options.paperTheme,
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
