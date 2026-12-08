import type {
  PaperTheme,
  SlideIntent,
  SlideLayoutKind,
  SubjectDomain,
} from '../types/project';

export interface SubjectPalette {
  domain: SubjectDomain;
  label: string;
  primary: string;
  secondary: string;
  highlight: string;
  cardTint: string;
  badgeBg: string;
  badgeText: string;
  recommendedPaper: PaperTheme;
}

export const SUBJECT_PALETTES: Record<SubjectDomain, SubjectPalette> = {
  general: {
    domain: 'general',
    label: 'General Lesson',
    primary: '#1D4ED8',
    secondary: '#DC2626',
    highlight: '#FEF08A',
    cardTint: '#EFF6FF',
    badgeBg: '#DBEAFE',
    badgeText: '#1E3A8A',
    recommendedPaper: 'spiral-dotgrid',
  },
  'computer-science': {
    domain: 'computer-science',
    label: 'Computer Science',
    primary: '#0F766E',
    secondary: '#2563EB',
    highlight: '#CCFBF1',
    cardTint: '#F0FDFA',
    badgeBg: '#CCFBF1',
    badgeText: '#115E59',
    recommendedPaper: 'spiral-dotgrid',
  },
  reasoning: {
    domain: 'reasoning',
    label: 'Reasoning',
    primary: '#B45309',
    secondary: '#7C3AED',
    highlight: '#FEF3C7',
    cardTint: '#FFFBEB',
    badgeBg: '#FDE68A',
    badgeText: '#78350F',
    recommendedPaper: 'spiral-dotgrid',
  },
  english: {
    domain: 'english',
    label: 'English Language',
    primary: '#4338CA',
    secondary: '#DB2777',
    highlight: '#E0E7FF',
    cardTint: '#EEF2FF',
    badgeBg: '#E0E7FF',
    badgeText: '#312E81',
    recommendedPaper: 'spiral-lined',
  },
  'data-interpretation': {
    domain: 'data-interpretation',
    label: 'Data Interpretation',
    primary: '#0369A1',
    secondary: '#059669',
    highlight: '#BAE6FD',
    cardTint: '#F0F9FF',
    badgeBg: '#E0F2FE',
    badgeText: '#0C4A6E',
    recommendedPaper: 'spiral-dotgrid',
  },
  quantitative: {
    domain: 'quantitative',
    label: 'Quantitative Aptitude',
    primary: '#6D28D9',
    secondary: '#D97706',
    highlight: '#EDE9FE',
    cardTint: '#F5F3FF',
    badgeBg: '#EDE9FE',
    badgeText: '#4C1D95',
    recommendedPaper: 'spiral-dotgrid',
  },
  'general-awareness': {
    domain: 'general-awareness',
    label: 'General Awareness',
    primary: '#9A3412',
    secondary: '#1D4ED8',
    highlight: '#FFEDD5',
    cardTint: '#FFF7ED',
    badgeBg: '#FED7AA',
    badgeText: '#7C2D12',
    recommendedPaper: 'study-spread',
  },
};

const SUBJECT_KEYWORDS: Record<Exclude<SubjectDomain, 'general'>, string[]> = {
  'computer-science': [
    'computer fundamentals', 'primary memory', 'secondary storage', 'input unit', 'output unit',
    'cpu', 'central processing unit', 'alu', 'control unit', 'register', 'cache', 'ram', 'rom',
    'memory organization', 'memory hierarchy', 'input/output', 'input device', 'output device',
    'usb port', 'hdmi', 'motherboard', 'windows explorer', 'keyboard shortcut', 'shortcut key', 'ctrl+', 'ms word',
    'ms excel', 'powerpoint', 'internet', 'email', 'e-banking', 'http', 'https', 'tcp', 'ip',
    'osi', 'router', 'switch', 'modem', 'hub', 'gateway', 'protocol', 'firewall', 'cyber',
    'virus', 'worm', 'trojan', 'phishing', 'ransomware', 'malware', 'hacking', 'encryption',
    'algorithm', 'data structure', 'stack', 'queue', 'linked list', 'binary tree', 'database',
    'sql', 'dbms', 'operating system', 'deadlock', 'paging', 'compiler', 'automata', 'dfa',
  ],
  reasoning: [
    'seating arrangement', 'circular seating', 'linear arrangement', 'facing north', 'facing south',
    'facing centre', 'facing inside', 'clockwise', 'anticlockwise', 'floor and flat', 'puzzle',
    'inequality', 'inequalities', 'syllogism', 'only a few', 'some a are b', 'all a are b',
    'follows', 'input-output', 'machine input', 'data sufficiency', 'statement i', 'statement ii',
    'blood relation', 'grandfather', 'maternal', 'paternal', 'nephew', 'niece', 'brother-in-law',
    'coding decoding', 'chinese coding', 'coded as', 'order and ranking', 'rank from left',
    'rank from right', 'alpha-numeric', 'symbol series', 'distance and direction', 'walks north',
    'turns right', 'turns left',
  ],
  english: [
    'parts of speech', 'noun', 'pronoun', 'verb', 'adjective', 'adverb', 'preposition',
    'conjunction', 'interjection', 'tense', 'active voice', 'passive voice', 'direct speech',
    'indirect speech', 'cloze test', 'sentence correction', 'para jumble', 'rearrangement',
    'fill in the blanks', 'reading comprehension', 'spotting error', 'sentence improvement',
    'spelling error', 'word swap', 'antonym', 'synonym', 'vocabulary', 'idiom', 'phrase',
    'grammar', 'incorrect:', 'correct:', 'example sentence',
  ],
  'data-interpretation': [
    'tabular data', 'bar graph', 'bar chart', 'line graph', 'line chart', 'pie chart',
    'radar graph', 'spider chart', 'mixed graph', 'caselet', 'missing graph', 'data comparison',
    'quantity i', 'quantity ii', 'percentage share', 'revenue chart', 'expenditure chart',
    'ratio of exports', 'average production', 'chart shows', 'graph represents',
    'sales chart', 'quarterly', 'q1', 'q2', 'q3', 'q4', 'chart', 'graph',
  ],
  quantitative: [
    'number series', 'simplification', 'approximation', 'quadratic equation', 'roots', 'time and work',
    'pipes and cisterns', 'time speed distance', 'relative speed', 'boat and stream', 'upstream',
    'downstream', 'simple interest', 'compound interest', 'profit and loss', 'cost price',
    'selling price', 'marked price', 'discount', 'ratio and proportion', 'mixture', 'alligation',
    'average', 'percentage', 'mensuration', 'cylinder', 'cone', 'sphere', 'hemisphere',
    'area', 'volume', 'perimeter', 'probability', 'permutation', 'combination', 'partnership',
    'age-based', 'present age', 'formula:', 'find x', 'solve:',
  ],
  'general-awareness': [
    'indian history', 'indian geography', 'economics', 'general science', 'environment',
    'current affairs', 'neighbouring countries', 'general polity', 'indian constitution',
    'fundamental rights', 'dpsp', 'parliament', 'lok sabha', 'rajya sabha', 'supreme court',
    'president', 'prime minister', 'article', 'amendment', 'rbi', 'fiscal policy', 'gdp',
    'inflation', 'himalaya', 'monsoon', 'ganga', 'brahmaputra', 'photosynthesis', 'treaty',
    'dynasty', 'independence', 'budget', 'scheme', 'sanctuary', 'climate',
  ],
};

export function classifySubjectDomain(text: string): SubjectDomain {
  const lower = text.toLowerCase();
  const scores: Record<Exclude<SubjectDomain, 'general'>, number> = {
    'computer-science': 0,
    reasoning: 0,
    english: 0,
    'data-interpretation': 0,
    quantitative: 0,
    'general-awareness': 0,
  };

  for (const [domain, keywords] of Object.entries(SUBJECT_KEYWORDS) as Array<
    [Exclude<SubjectDomain, 'general'>, string[]]
  >) {
    for (const kw of keywords) {
      // Short alphanumeric tokens or single words use word boundaries so e.g. 'ip'/'rom'/'ram'
      // never match inside unrelated words like 'multiplication', 'from', or 'diagram'.
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = /^[a-z0-9]/.test(kw) && /[a-z0-9]$/.test(kw)
        ? new RegExp(`\\b${escaped}\\b`, 'i')
        : new RegExp(escaped, 'i');
      if (pattern.test(lower)) {
        // Multi-word domain phrases score stronger than single tokens
        scores[domain] += kw.includes(' ') ? 3 : 1.5;
      }
    }
  }

  let best: SubjectDomain = 'general';
  let bestScore = 1.5; // Require at least 1 strong signal
  for (const [domain, score] of Object.entries(scores) as Array<
    [Exclude<SubjectDomain, 'general'>, number]
  >) {
    if (score > bestScore) {
      bestScore = score;
      best = domain;
    }
  }
  return best;
}

export function classifySlideIntent(params: {
  title: string;
  bodyText: string;
  bullets: string[];
  subject: SubjectDomain;
  hasQuiz?: boolean;
  hasTable?: boolean;
  hasChart?: boolean;
  hasTimeline?: boolean;
  hasFormula?: boolean;
}): SlideIntent {
  const { title, bodyText, bullets, subject, hasQuiz, hasTable, hasChart, hasTimeline, hasFormula } =
    params;
  const combined = `${title} ${bodyText}`.toLowerCase();

  if (hasQuiz) return 'quiz';
  if (!hasTable && /^(?:summary|conclusion|quick revision|recap|takeaways?)\b/i.test(title.trim())) {
    return 'summary';
  }
  if (hasChart) return 'diagram-explanation';
  if (hasTimeline) return 'process';
  if (hasFormula || /\bformula\b|equation|theorem|=/.test(combined) && /[=×÷+\-*/^]/.test(bodyText)) {
    return 'formula';
  }
  if (
    /\bvs\.?\b|\bversus\b|\bcompare|\bcomparison|\bdifference between\b|incorrect\s*:.*correct\s*:|quantity\s*i\b/i.test(
      combined,
    )
  ) {
    return 'comparison';
  }
  if (
    /^(?:step\s*1|steps|process|how .* works|workflow|stages?|cycle|procedure|execution cycle)\b/i.test(
      combined,
    ) ||
    bullets.filter((b) => /^(?:step\s*\d+|phase\s*\d+|stage\s*\d+|\d+[.)])/i.test(b)).length >= 2
  ) {
    return 'process';
  }
  if (/\b(?:example|practice|exercise|sample sentence|solved|caselet|question)\b/i.test(title)) {
    if (/\?|identify|find|solve/i.test(combined)) return 'question';
    return 'example';
  }
  if (
    subject === 'reasoning' ||
    subject === 'computer-science' ||
    /\barchitecture\b|\bdiagram\b|\bhierarchy\b|\bvenn\b|\bseating\b|\bblood relation\b|\bcompass\b|\bflowchart\b|\bstructure\b/i.test(
      combined,
    )
  ) {
    return 'diagram-explanation';
  }
  if (
    /\b(?:is defined as|is a |means |refers to |are words that)\b/i.test(bodyText) &&
    bullets.length <= 3
  ) {
    return 'definition';
  }
  if (hasTable) return 'comparison';
  return 'concept';
}

export interface ExtractedChartSpec {
  chartType: 'bar' | 'line' | 'pie' | 'radar';
  title: string;
  labels: string[];
  series: Array<{ name: string; values: number[] }>;
}

export function extractChartDataFromText(
  title: string,
  rawLines: string[],
  tableRows?: string[][],
): ExtractedChartSpec | null {
  const combined = `${title} ${rawLines.join(' ')}`.toLowerCase();
  const chartType: ExtractedChartSpec['chartType'] = combined.includes('pie')
    ? 'pie'
    : combined.includes('line')
      ? 'line'
      : combined.includes('radar') || combined.includes('spider')
        ? 'radar'
        : 'bar';

  // Extract from tableRows if column >= 1 contains numeric values
  if (tableRows && tableRows.length >= 3 && tableRows[0].length >= 2) {
    const header = tableRows[0];
    const dataRows = tableRows.slice(1);
    const labels: string[] = [];
    const seriesList: Array<{ name: string; values: number[] }> = [];

    for (let c = 1; c < header.length; c++) {
      seriesList.push({ name: header[c], values: [] });
    }
    let numericValid = true;
    for (const r of dataRows) {
      labels.push(r[0] || '');
      for (let c = 1; c < header.length; c++) {
        const num = parseFloat((r[c] || '').replace(/[^0-9.-]/g, ''));
        if (!Number.isFinite(num)) {
          numericValid = false;
          break;
        }
        seriesList[c - 1].values.push(num);
      }
    }
    if (numericValid && labels.length >= 2 && seriesList.length >= 1) {
      return { chartType, title, labels, series: seriesList };
    }
  }

  // Fallback: parse "Label: 45%" or "Jan = 120" items
  const pairs: Array<{ label: string; value: number }> = [];
  for (const line of rawLines) {
    const m = line.match(/^([A-Za-z0-9\s/-]{2,24})[:=-]\s*([0-9]+(?:\.[0-9]+)?)\s*%?/);
    if (m) {
      pairs.push({ label: m[1].trim(), value: Number(m[2]) });
    }
  }
  if (pairs.length >= 3) {
    return {
      chartType,
      title,
      labels: pairs.map((p) => p.label).slice(0, 6),
      series: [{ name: 'Value', values: pairs.map((p) => p.value).slice(0, 6) }],
    };
  }
  return null;
}

export interface ExtractedTimelineEvent {
  year: string;
  label: string;
}

export function extractTimelineEvents(rawLines: string[]): ExtractedTimelineEvent[] | null {
  const events: ExtractedTimelineEvent[] = [];
  for (const line of rawLines) {
    const m = line.match(/(?:^|\b)((?:1[0-9]{3}|20[0-9]{2}|[0-9]+\s*(?:BC|AD|BCE|CE)))\b[:\s\-–]*(.{4,90})/i);
    if (m) {
      events.push({ year: m[1].trim(), label: m[2].replace(/^[-•\s:–]+/, '').trim() });
    }
  }
  return events.length >= 2 ? events.slice(0, 5) : null;
}

export interface ExtractedFormulaSpec {
  expression: string;
  variables: Array<{ symbol: string; meaning: string }>;
  shortcut?: string;
}

export function extractFormulaParts(rawLines: string[]): ExtractedFormulaSpec | null {
  let expression: string | undefined;
  const variables: Array<{ symbol: string; meaning: string }> = [];
  let shortcut: string | undefined;

  for (const line of rawLines) {
    const clean = line.replace(/^[-•*]\s*/, '').trim();
    if (/^(?:shortcut|trick|tip)[:\s-]/i.test(clean)) {
      shortcut = clean.replace(/^(?:shortcut|trick|tip)[:\s-]*/i, '').trim();
      continue;
    }
    const fMatch = clean.match(/^(?:formula[:\s-]*)?([A-Za-z0-9_%()\s]+\s*=\s*.+)$/i);
    if (!expression && fMatch && fMatch[1].length <= 68 && /[=×÷+\-*/^%]/.test(fMatch[1])) {
      expression = fMatch[1].trim();
      continue;
    }
    const varMatch = clean.match(/^(?:where\s+)?([A-Za-z]{1,4})\s*(?:=|:|denotes|represents)\s+(.{3,50})/i);
    if (varMatch) {
      variables.push({ symbol: varMatch[1].trim(), meaning: varMatch[2].trim() });
    }
  }

  if (!expression) return null;
  return { expression, variables: variables.slice(0, 4), shortcut };
}

export interface ExtractedComparisonSpec {
  leftHeader: string;
  rightHeader: string;
  leftItems: string[];
  rightItems: string[];
  isBeforeAfter: boolean;
}

export function extractComparisonPairs(
  title: string,
  bullets: string[],
): ExtractedComparisonSpec | null {
  const incorrect = bullets.find((b) => /^incorrect[:\s]/i.test(b));
  const correct = bullets.find((b) => /^correct[:\s]/i.test(b));
  if (incorrect && correct) {
    return {
      leftHeader: 'Incorrect Form',
      rightHeader: 'Corrected Form',
      leftItems: [incorrect.replace(/^incorrect[:\s]*/i, '').trim()],
      rightItems: [correct.replace(/^correct[:\s]*/i, '').trim()],
      isBeforeAfter: true,
    };
  }

  const vsMatch = title.match(/^(.+?)\s+(?:vs\.?|versus)\s+(.+)$/i);
  if (vsMatch) {
    const mid = Math.ceil(bullets.length / 2);
    return {
      leftHeader: vsMatch[1].trim(),
      rightHeader: vsMatch[2].trim(),
      leftItems: bullets.slice(0, Math.max(1, mid)),
      rightItems: bullets.slice(Math.max(1, mid)),
      isBeforeAfter: false,
    };
  }

  return null;
}

export interface SentenceBreakdownSpec {
  sentence: string;
  tokens: Array<{ word: string; role?: string; highlight?: boolean }>;
  explanation?: string;
}

const GRAMMAR_POS_MAP: Array<{ words: Set<string>; role: string }> = [
  { words: new Set(['in', 'on', 'under', 'over', 'between', 'behind', 'above', 'below', 'at', 'from', 'to', 'with', 'by', 'into']), role: 'PREP' },
  { words: new Set(['and', 'but', 'or', 'because', 'although', 'since', 'yet', 'so', 'while']), role: 'CONJ' },
  { words: new Set(['he', 'she', 'they', 'it', 'we', 'you', 'i', 'who', 'which']), role: 'PRON' },
  { words: new Set(['is', 'are', 'was', 'were', 'runs', 'reads', 'sings', 'write', 'wrote', 'goes', 'eat', 'play', 'jump']), role: 'VERB' },
  { words: new Set(['clever', 'beautiful', 'red', 'tall', 'happy', 'quick', 'large', 'old', 'new', 'good']), role: 'ADJ' },
  { words: new Set(['sweetly', 'quickly', 'slowly', 'always', 'very', 'never', 'well']), role: 'ADV' },
  { words: new Set(['the', 'a', 'an']), role: 'DET' },
];

export function extractSentenceBreakdown(
  title: string,
  bullets: string[],
): SentenceBreakdownSpec | null {
  const ex = bullets.find((b) => /^(?:example(?:\s+sentence)?|sentence|identify|spot)[:\s]/i.test(b));
  const rawSentence = ex
    ? ex.replace(/^(?:example(?:\s+sentence)?|sentence|identify[^:]*|spot[^:]*)[:\s-]*/i, '').trim()
    : bullets.find((b) => /\b(?:the|a|is|are|was)\b/i.test(b) && b.split(/\s+/).length >= 4);

  if (!rawSentence || rawSentence.length > 105) return null;
  const focusTopic = title.toLowerCase();
  const words = rawSentence.split(/\s+/).slice(0, 12);

  const tokens = words.map((w) => {
    const clean = w.replace(/[.,!?;:'"()]/g, '').toLowerCase();
    let role: string | undefined;
    for (const g of GRAMMAR_POS_MAP) {
      if (g.words.has(clean)) {
        role = g.role;
        break;
      }
    }
    if (!role && clean.endsWith('ly')) role = 'ADV';
    if (!role && clean.length >= 3 && !GRAMMAR_POS_MAP.some((g) => g.words.has(clean))) {
      role = focusTopic.includes('noun') ? 'NOUN' : undefined;
    }
    const highlight = Boolean(
      role &&
        ((focusTopic.includes('noun') && role === 'NOUN') ||
          (focusTopic.includes('pronoun') && role === 'PRON') ||
          (focusTopic.includes('verb') && role === 'VERB') ||
          (focusTopic.includes('adjective') && role === 'ADJ') ||
          (focusTopic.includes('adverb') && role === 'ADV') ||
          (focusTopic.includes('preposition') && role === 'PREP') ||
          (focusTopic.includes('conjunction') && role === 'CONJ')),
    );
    return { word: w, role, highlight };
  });

  const explanation = bullets.find((b) => b !== ex);
  return { sentence: rawSentence, tokens, explanation };
}

export function selectLayoutForSlide(params: {
  intent: SlideIntent;
  subject: SubjectDomain;
  title: string;
  bodyText: string;
  bullets: string[];
  hasQuiz: boolean;
  hasTable: boolean;
  hasChart: boolean;
  hasTimeline: boolean;
  hasFormula: boolean;
  hasComparison: boolean;
  hasSentenceBreakdown: boolean;
  previousLayout?: SlideLayoutKind;
  slideIndex: number;
}): SlideLayoutKind {
  const {
    intent,
    subject,
    title,
    bodyText,
    bullets,
    hasQuiz,
    hasTable,
    hasChart,
    hasTimeline,
    hasFormula,
    hasComparison,
    hasSentenceBreakdown,
    previousLayout,
    slideIndex,
  } = params;

  const combined = `${title} ${bodyText}`.toLowerCase();

  if (intent === 'quiz' || hasQuiz) return 'quiz-circle';
  if (hasChart) return 'chart-insight';
  if (hasTimeline) return 'timeline-track';
  if (hasFormula) return 'formula-board';
  if (hasTable) return 'sketch-table';
  if (intent === 'summary') return 'summary';
  if (hasComparison) return 'before-after';
  if (intent === 'question') return 'qa-card';

  if (subject === 'english' && hasSentenceBreakdown) {
    return 'sentence-breakdown';
  }
  if (
    subject === 'reasoning' &&
    /\bseating\b|\bpuzzle\b|\bfloor\b|\bsyllogism\b|\bblood relation\b|\bcoding\b|\bdirection\b|\branking\b|\bseries\b/i.test(
      combined,
    )
  ) {
    return 'grid-puzzle';
  }
  if (intent === 'process') return 'steps-flow';
  if (intent === 'definition') return 'definition';
  if (intent === 'example') return 'worked-example';
  if (intent === 'diagram-explanation') return 'diagram-focal';

  // Anti-repetition rotation among rich layouts
  const pool: SlideLayoutKind[] =
    bullets.length >= 3
      ? ['diagram-focal', 'steps-flow', 'two-column-sketch', 'definition', 'mind-map']
      : ['definition', 'diagram-focal', 'two-column-sketch'];
  let chosen = pool[slideIndex % pool.length];
  if (chosen === previousLayout) {
    chosen = pool[(slideIndex + 1) % pool.length];
  }
  return chosen;
}
