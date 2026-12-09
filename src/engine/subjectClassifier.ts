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
  mathematics: {
    domain: 'mathematics',
    label: 'Mathematics',
    primary: '#4F46E5',
    secondary: '#0284C7',
    highlight: '#E0E7FF',
    cardTint: '#EEF2FF',
    badgeBg: '#E0E7FF',
    badgeText: '#312E81',
    recommendedPaper: 'spiral-dotgrid',
  },
  science: {
    domain: 'science',
    label: 'Science & Tech',
    primary: '#047857',
    secondary: '#0284C7',
    highlight: '#D1FAE5',
    cardTint: '#ECFDF5',
    badgeBg: '#D1FAE5',
    badgeText: '#065F46',
    recommendedPaper: 'spiral-dotgrid',
  },
  history: {
    domain: 'history',
    label: 'History & Heritage',
    primary: '#9A3412',
    secondary: '#B45309',
    highlight: '#FFEDD5',
    cardTint: '#FFF7ED',
    badgeBg: '#FED7AA',
    badgeText: '#7C2D12',
    recommendedPaper: 'study-spread',
  },
  geography: {
    domain: 'geography',
    label: 'Geography',
    primary: '#0369A1',
    secondary: '#15803D',
    highlight: '#E0F2FE',
    cardTint: '#F0F9FF',
    badgeBg: '#BAE6FD',
    badgeText: '#0C4A6E',
    recommendedPaper: 'study-spread',
  },
  economics: {
    domain: 'economics',
    label: 'Economics',
    primary: '#1D4ED8',
    secondary: '#059669',
    highlight: '#DBEAFE',
    cardTint: '#EFF6FF',
    badgeBg: '#DBEAFE',
    badgeText: '#1E3A8A',
    recommendedPaper: 'clean',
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
    'computer networks', 'ip address', 'ipv4', 'ipv6', 'subnet', 'cidr', 'mac address',
    'ethernet', 'csma', 'aloha', 'sliding window', 'arp', 'icmp', 'dhcp', 'dns', 'smtp',
    'imap', 'pop3', 'udp', 'bgp', 'ospf', 'rip', 'congestion control', 'bandwidth', 'shannon',
    'nyquist', 'manchester', 'multiplexing', 'packet switching', 'circuit switching', 'rsa',
    'cryptography', 'digital signature', 'ipsec', 'tls', 'sdn', 'iot', 'mqtt', 'coap',
  ],
  mathematics: [
    'calculus', 'derivative', 'integral', 'differentiation', 'integration', 'matrix', 'matrices',
    'determinant', 'eigenvalue', 'eigenvector', 'trigonometry', 'sine', 'cosine', 'tangent',
    'logarithm', 'polynomial', 'theorem', 'pythagoras', 'geometry', 'coordinate geometry',
    'parabola', 'ellipse', 'hyperbola', 'vector', 'differential equation', 'linear algebra',
    'set theory', 'function', 'domain and range', 'limit', 'continuity', 'complex number',
  ],
  science: [
    'photosynthesis', 'chlorophyll', 'chloroplast', 'mitochondria', 'respiration', 'cell',
    'dna', 'rna', 'genetics', 'evolution', 'enzyme', 'nervous system', 'ecosystem',
    'newton', 'kinematics', 'momentum', 'thermodynamics', 'entropy', 'optics', 'refraction',
    'reflection', 'electricity', 'ohm', 'magnetism', 'electromagnetic', 'quantum', 'atom',
    'electron', 'proton', 'neutron', 'periodic table', 'chemical reaction', 'acid', 'base',
    'ph scale', 'covalent', 'ionic', 'oxidation', 'reduction', 'biology', 'physics', 'chemistry',
  ],
  history: [
    'french revolution', 'industrial revolution', 'world war', 'cold war', 'renaissance',
    'civilization', 'mesopotamia', 'egyptian', 'roman empire', 'ottoman', 'medieval',
    'modern history', 'ancient history', 'empire', 'treaty of versailles', 'revolt',
    'colonialism', 'reformation', 'dynasty', 'chronology', 'bc', 'bce', 'ce',
  ],
  geography: [
    'plate tectonics', 'earthquake', 'volcano', 'latitude', 'longitude', 'equator', 'tropic',
    'atmosphere', 'troposphere', 'stratosphere', 'monsoon', 'climate zone', 'biome',
    'watershed', 'glacier', 'erosion', 'ocean current', 'el nino', 'la nina', 'soil profile',
    'topography', 'river basin', 'mountain range', 'continental drift', 'lithosphere',
  ],
  economics: [
    'microeconomics', 'macroeconomics', 'demand and supply', 'law of demand', 'elasticity',
    'marginal utility', 'gdp', 'gnp', 'inflation', 'deflation', 'monetary policy', 'fiscal policy',
    'central bank', 'repo rate', 'interest rate', 'unemployment', 'phillips curve', 'keynesian',
    'oligopoly', 'monopoly', 'perfect competition', 'balance of payments', 'exchange rate',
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
    'indian history', 'indian geography', 'general science', 'environment',
    'current affairs', 'neighbouring countries', 'general polity', 'indian constitution',
    'fundamental rights', 'dpsp', 'parliament', 'lok sabha', 'rajya sabha', 'supreme court',
    'president', 'prime minister', 'article', 'amendment', 'rbi', 'fiscal policy',
    'himalaya', 'ganga', 'brahmaputra', 'treaty', 'indian national congress',
    'non-cooperation', 'civil disobedience', 'quit india', 'independence', 'budget', 'scheme',
    'sanctuary', 'constituent assembly',
  ],
};

export function classifySubjectDomain(text: string): SubjectDomain {
  const lower = text.toLowerCase();
  const scores: Record<Exclude<SubjectDomain, 'general'>, number> = {
    'computer-science': 0,
    mathematics: 0,
    science: 0,
    history: 0,
    geography: 0,
    economics: 0,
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
  hasWorkedProblem?: boolean;
  hasAnswerKey?: boolean;
  hasVerifiedDiagram?: boolean;
}): SlideIntent {
  const {
    title,
    bodyText,
    bullets,
    subject,
    hasQuiz,
    hasTable,
    hasChart,
    hasTimeline,
    hasFormula,
    hasWorkedProblem,
    hasAnswerKey,
    hasVerifiedDiagram,
  } = params;
  const combined = `${title} ${bodyText}`.toLowerCase();

  if (hasQuiz) return 'quiz';
  if (hasAnswerKey) return 'summary';
  if (!hasTable && /^(?:summary|conclusion|quick revision|recap|takeaways?|thank you)\b/i.test(title.trim())) {
    return 'summary';
  }
  if (hasWorkedProblem) return 'example';
  if (hasChart) return 'diagram-explanation';
  if (hasTimeline) return 'process';
  if (hasFormula || (/\bformula\b|equation|theorem/i.test(combined) && /[=×÷+\-*/^]/.test(bodyText) && !/\banswer\s*:/i.test(bodyText))) {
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
      title.trim(),
    ) ||
    bullets.filter((b) => /^(?:step\s*\d+|phase\s*\d+|stage\s*\d+)\b/i.test(b)).length >= 2
  ) {
    return 'process';
  }
  if (/\b(?:example|practice|exercise|sample sentence|solved|caselet|question)\b/i.test(title)) {
    if (/\?|identify|find|solve/i.test(combined)) return 'question';
    return 'example';
  }
  if (
    hasVerifiedDiagram ||
    subject === 'reasoning' ||
    /\barchitecture\b|\bdiagram\b|\bhierarchy\b|\bvenn\b|\bseating\b|\bblood relation\b|\bcompass\b|\bflowchart\b|\btopology\b|\bstack\b|\bhandshake\b/i.test(
      combined,
    )
  ) {
    return 'diagram-explanation';
  }
  if (
    /\b(?:is defined as|is a |means |refers to |are words that|definition:)\b/i.test(bodyText) &&
    bullets.length <= 4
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

export function extractTimelineEvents(rawLines: string[], contextTitle = ''): ExtractedTimelineEvent[] | null {
  const combinedCtx = `${contextTitle} ${rawLines.join(' ')}`.toLowerCase();
  // Never treat numerical calculations, byte counts, ports, IPs, or formulas as historical timelines
  if (
    /\b(?:numerical|bytes?|bits?|kbps|mbps|gbps|baud|hz|khz|mhz|ghz|hosts?|subnet|cidr|ipv[46]|port\s+\d+|seq\s*=|ack\s*=|isn\s*=|mtu|formula|solution|answer)\b/i.test(
      combinedCtx,
    ) &&
    !/\b(?:history|chronolog|timeline|era|dynasty|century|independence|war|treaty|movement|bc|bce|ad|ce)\b/i.test(contextTitle)
  ) {
    return null;
  }

  const events: ExtractedTimelineEvent[] = [];
  for (const line of rawLines) {
    const trimmed = line.replace(/^[-•*]\s*/, '').trim();
    // Require year/era at line start OR explicit BC/AD/BCE/CE suffix, and exclude technical units
    const m = trimmed.match(
      /^((?:1[0-9]{3}|20[0-2][0-9])(?:\s*[-–]\s*(?:1[0-9]{3}|20[0-2][0-9]))?|[0-9]{1,4}\s*(?:BC|AD|BCE|CE))\s*[:\-–]\s*(.{4,120})/i,
    );
    if (m) {
      const yearToken = m[1].trim();
      const after = m[2].trim();
      if (/^(?:bytes?|bits?|ms|us|ns|hz|khz|mhz|ghz|kbps|mbps|hosts?|x\s*\d)/i.test(after)) {
        continue;
      }
      events.push({ year: yearToken, label: after.replace(/^[-•\s:–]+/, '').trim() });
    }
  }
  return events.length >= 2 ? events.slice(0, 5) : null;
}

export interface ExtractedFormulaSpec {
  expression: string;
  secondaryExpression?: string;
  variables: Array<{ symbol: string; meaning: string }>;
  notes?: string[];
  shortcut?: string;
}

export function extractFormulaParts(rawLines: string[]): ExtractedFormulaSpec | null {
  const expressions: string[] = [];
  const variables: Array<{ symbol: string; meaning: string }> = [];
  const notes: string[] = [];
  let shortcut: string | undefined;

  for (const line of rawLines) {
    const clean = line.replace(/^[-•*]\s*/, '').trim();
    if (/^(?:shortcut|trick|tip|remember|trap|warning)[:\s-]/i.test(clean)) {
      shortcut = clean.replace(/^(?:shortcut|trick|tip|remember|trap|warning)[:\s-]*/i, '').trim();
      continue;
    }
    if (/^(?:example|problem|solution|answer|question)[:\s-]/i.test(clean)) {
      continue;
    }
    // Extract formula clause before trailing ", assuming..." or ", where..."
    const strippedPrefix = clean.replace(/^(?:formula|equation|nyquist|shannon)\s*[:\-]\s*/i, '').trim();
    const fMatch = strippedPrefix.match(/^([^=]{2,42}\s*=\s*[^;]{2,95})$/i);
    if (fMatch && /[=×÷+\-*/^%]/.test(fMatch[1])) {
      let expr = fMatch[1].trim();
      const whereSplit = expr.split(/,\s*(?:where|assuming|for)\s+/i);
      if (whereSplit.length > 1) {
        expr = whereSplit[0].trim();
        const tail = whereSplit.slice(1).join(', ').replace(/\.$/, '').trim();
        if (tail.length >= 4 && tail.length <= 80) {
          notes.push(tail);
        }
      }
      if (expr.length <= 92) {
        expressions.push(expr);
        continue;
      }
    }
    const varMatch = clean.match(/^(?:where\s+)?([A-Za-z][A-Za-z0-9_]{0,4})\s*(?:=|:|denotes|represents)\s+(.{3,65})/i);
    if (varMatch) {
      variables.push({ symbol: varMatch[1].trim(), meaning: varMatch[2].trim() });
    }
  }

  if (expressions.length === 0) return null;
  return {
    expression: expressions[0],
    secondaryExpression: expressions[1],
    variables: variables.slice(0, 4),
    notes: notes.length > 0 ? notes.slice(0, 3) : undefined,
    shortcut,
  };
}

export interface ExtractedWorkedProblem {
  formula?: string;
  problem: string;
  steps: string[];
  answer: string;
}

export function extractWorkedProblem(title: string, rawLines: string[]): ExtractedWorkedProblem | null {
  let formula: string | undefined;
  let problem: string | undefined;
  const steps: string[] = [];
  let answer: string | undefined;

  for (const line of rawLines) {
    const clean = line.replace(/^[-•*]\s*/, '').trim();
    if (/^formula[:\s-]/i.test(clean)) {
      formula = clean.replace(/^formula[:\s-]*/i, '').trim();
    } else if (/^(?:example|problem|question|given)[:\s-]/i.test(clean)) {
      problem = clean.replace(/^(?:example|problem|question|given)[:\s-]*/i, '').trim();
    } else if (/^solution[:\s-]/i.test(clean)) {
      const solBody = clean.replace(/^solution[:\s-]*/i, '').trim();
      const subSteps = solBody
        .split(/(?<=\.)\s+(?=[A-Z0-9])/)
        .map((s) => s.trim())
        .filter(Boolean);
      steps.push(...(subSteps.length > 0 ? subSteps : [solBody]));
    } else if (/^(?:answer|result|final answer)[:\s-]/i.test(clean)) {
      answer = clean.replace(/^(?:answer|result|final answer)[:\s-]*/i, '').trim();
    }
  }

  if (problem && (steps.length > 0 || answer)) {
    return {
      formula,
      problem,
      steps: steps.length > 0 ? steps : [answer || title],
      answer: answer || steps[steps.length - 1] || title,
    };
  }
  return null;
}

export interface ExtractedKeyValue {
  term: string;
  detail: string;
}

export function extractKeyValuePairs(bullets: string[]): ExtractedKeyValue[] | null {
  const pairs: ExtractedKeyValue[] = [];
  for (const b of bullets) {
    const m = b.match(/^([^:]{2,42}):\s+(.+)$/);
    if (m) {
      pairs.push({ term: m[1].trim(), detail: m[2].trim() });
    }
  }
  return pairs.length >= 2 && pairs.length >= Math.ceil(bullets.length * 0.65) ? pairs : null;
}

export interface ExtractedAnswerKeyItem {
  label: string;
  answerLetter?: string;
  explanation: string;
}

export function extractAnswerKeyEntries(title: string, rawLines: string[]): ExtractedAnswerKeyItem[] | null {
  if (!/\banswer\s*key\b|\banswers?\b|\bsolutions?\b/i.test(title) &&
      rawLines.filter((l) => /\bQ(?:uestion)?\s*\d+\s*Answer\b/i.test(l)).length < 2) {
    return null;
  }
  const items: ExtractedAnswerKeyItem[] = [];
  for (const line of rawLines) {
    const clean = line.replace(/^[-•*]\s*/, '').trim();
    const m = clean.match(/^((?:Expected|Practice)?\s*Q(?:uestion)?\s*\d+)\s*(?:Answer|Ans)?\s*[:\-]\s*(.+)$/i);
    if (m) {
      const rest = m[2].trim();
      const letterMatch = rest.match(/^([A-D])\b/i);
      items.push({
        label: m[1].trim(),
        answerLetter: letterMatch ? letterMatch[1].toUpperCase() : undefined,
        explanation: rest,
      });
    }
  }
  return items.length >= 1 ? items : null;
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
  hasWorkedProblem?: boolean;
  hasAnswerKey?: boolean;
  hasComparison: boolean;
  hasSentenceBreakdown: boolean;
  hasVerifiedDiagram?: boolean;
  hasKeyValues?: boolean;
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
    hasWorkedProblem,
    hasAnswerKey,
    hasComparison,
    hasSentenceBreakdown,
    hasVerifiedDiagram,
    hasKeyValues,
    previousLayout,
    slideIndex,
  } = params;

  const combined = `${title} ${bodyText}`.toLowerCase();

  if (intent === 'quiz' || hasQuiz) return 'quiz-circle';
  if (hasAnswerKey) return 'qa-card';
  if (hasWorkedProblem) return 'worked-example';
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
  if (/\btraps?\b|\bmisconceptions?\b|\bpitfalls?\b|\bmistakes?\b/i.test(title)) {
    return 'explanation';
  }
  if (intent === 'process') return 'steps-flow';
  if (intent === 'definition') return 'definition';
  if (intent === 'example') return 'worked-example';
  if (intent === 'diagram-explanation' && hasVerifiedDiagram) return 'diagram-focal';

  if (hasKeyValues && !hasVerifiedDiagram) {
    return slideIndex % 2 === 0 ? 'two-column-sketch' : 'explanation';
  }

  // Anti-repetition rotation among rich layouts (never forces non-step bullets into steps-flow!)
  const pool: SlideLayoutKind[] = hasVerifiedDiagram
    ? ['diagram-focal', 'two-column-sketch', 'explanation', 'mind-map']
    : bullets.length >= 4
      ? ['two-column-sketch', 'explanation', 'mind-map']
      : bullets.length >= 3
        ? ['two-column-sketch', 'explanation', 'definition', 'mind-map']
        : ['definition', 'explanation', 'two-column-sketch'];
  let chosen = pool[slideIndex % pool.length];
  if (chosen === previousLayout) {
    chosen = pool[(slideIndex + 1) % pool.length];
  }
  return chosen;
}
