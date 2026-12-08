import { GoogleGenAI } from '@google/genai';
import type { McqQuestionItem, McqStageFlags, SubjectDomain } from '../types/project';
import { classifySubjectDomain } from './subjectClassifier';
import { createId } from './timelineMath';

export interface McqParseDefaults {
  defaultTimerSeconds: number;
  tickSound: boolean;
  finalBeepSec: number;
  voiceTimeWarning: boolean;
  stages: McqStageFlags;
  subjectOverride?: SubjectDomain | 'auto';
}

export const DEFAULT_MCQ_STAGE_FLAGS: McqStageFlags = {
  intro: true,
  questionAndOptions: true,
  countdown: true,
  answerReveal: true,
  explanation: true,
  extraPoints: true,
};

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'] as const;

function parseLetterToIndex(rawLetter: string, optionCount: number): number | null {
  const clean = rawLetter.trim().toUpperCase().replace(/[^A-E1-5]/g, '');
  if (!clean) return null;
  if (/^[A-E]$/.test(clean)) {
    const idx = clean.charCodeAt(0) - 65;
    return idx < optionCount ? idx : null;
  }
  if (/^[1-5]$/.test(clean)) {
    const idx = Number(clean) - 1;
    return idx < optionCount ? idx : null;
  }
  return null;
}

/**
 * Extracts a trailing answer-key mapping block like:
 *   Answer Key:
 *   1. B  2. A  3. D
 *   Q1 - C, Q2 - A
 */
function extractFooterAnswerKey(lines: string[]): Map<number, string[]> {
  const keyMap = new Map<number, string[]>();
  const keyHeaderIdx = lines.findIndex((l) =>
    /^(?:#{1,4}\s*)?(?:answer\s*key|answers|solution\s*key|उत्तर\s*कुंजी|பதில்\s*விடை)\s*:?\s*$/i.test(l.trim()),
  );
  if (keyHeaderIdx === -1) return keyMap;

  const tail = lines.slice(keyHeaderIdx + 1).join(' ');
  const matches = tail.matchAll(/(?:Q\.?\s*)?(\d+)\s*[.):\-=]\s*\(?\s*([A-Ea-e])\s*\)?/g);
  for (const m of matches) {
    const qNum = Number(m[1]);
    const letter = m[2].toUpperCase();
    const prev = keyMap.get(qNum) ?? [];
    if (!prev.includes(letter)) prev.push(letter);
    keyMap.set(qNum, prev);
  }
  return keyMap;
}

/**
 * Splits multi-line pasted/uploaded MCQ material into clean, strictly verified MCQ items.
 * Never fabricates missing answer keys: flags `missing` or `ambiguous` for manual review.
 */
export function parseMcqMaterial(
  rawText: string,
  defaults: McqParseDefaults,
): { items: McqQuestionItem[]; warnings: string[] } {
  const warnings: string[] = [];
  const allLines = rawText.replace(/\r\n/g, '\n').split('\n');
  const footerKeys = extractFooterAnswerKey(allLines);

  // Stop question parsing before trailing Answer Key section if present
  const keyHeaderIdx = allLines.findIndex((l) =>
    /^(?:#{1,4}\s*)?(?:answer\s*key|answers|solution\s*key|उत्तर\s*कुंजी|பதில்\s*விடை)\s*:?\s*$/i.test(l.trim()),
  );
  const bodyLines = keyHeaderIdx !== -1 ? allLines.slice(0, keyHeaderIdx) : allLines;

  // Group lines into question blocks
  const blocks: Array<{ qNum: number; lines: string[] }> = [];
  let currentBlock: { qNum: number; lines: string[] } | null = null;

  const qStartRegex = /^(?:#{1,4}\s*)?(?:Q(?:uestion)?\.?\s*(\d+)\s*[.):\-]?|(\d+)\s*[.)]\s+|(?:प्रश्न|கேள்வி)\s*(\d+)\s*[.:]?)/i;
  const optStartRegex = /^\s*(?:\(([A-Ea-e])\)|([A-Ea-e])[.)]|([1-4])[.)])\s+(.+)$/;

  for (const rawLine of bodyLines) {
    const line = rawLine.trim();
    if (!line) continue;

    const qMatch = line.match(qStartRegex);
    // Avoid confusing numeric options `1) ...` inside an active question when an option block already started
    const hasLetterOptions =
      currentBlock !== null &&
      currentBlock.lines.some((l) => /^\s*(?:\([A-Ea-e]\)|[A-Ea-e][.)])\s+/.test(l));
    // Only treat `1./2./3./4.` as an option if Q doesn't already use A-D letters AND line doesn't end with `?`
    const looksLikeOptionInsideActive =
      currentBlock !== null &&
      !hasLetterOptions &&
      currentBlock.lines.some((l) => optStartRegex.test(l)) &&
      /^\s*[1-4][.)]\s+/.test(line) &&
      !/\?\s*$/.test(line);

    if (qMatch && !looksLikeOptionInsideActive) {
      if (currentBlock) blocks.push(currentBlock);
      const qNum = Number(qMatch[1] || qMatch[2] || qMatch[3] || blocks.length + 1);
      const cleaned = line.replace(qStartRegex, '').trim();
      currentBlock = { qNum, lines: cleaned ? [cleaned] : [] };
      continue;
    }

    if (!currentBlock) {
      currentBlock = { qNum: blocks.length + 1, lines: [line] };
    } else {
      currentBlock.lines.push(line);
    }
  }
  if (currentBlock && currentBlock.lines.length > 0) {
    blocks.push(currentBlock);
  }

  const items: McqQuestionItem[] = [];

  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    const stemParts: string[] = [];
    const options: string[] = [];
    const foundAnsLetters: string[] = [...(footerKeys.get(blk.qNum) ?? [])];
    const explanationParts: string[] = [];
    const shortcutParts: string[] = [];
    const extraFactParts: string[] = [];
    const formulaParts: string[] = [];

    let sectionMode: 'stem' | 'options' | 'explanation' | 'shortcut' | 'fact' | 'formula' = 'stem';

    for (const l of blk.lines) {
      // Inline answer key detection (supports Ans: B, Answer: (C), Correct Option: D)
      const ansMatch = l.match(
        /^(?:Ans(?:wer)?|Correct(?:\s+Answer|\s+Option)?|Key|उत्तर|பதில்)\s*[:=\-]\s*(.+)$/i,
      );
      if (ansMatch) {
        const rhs = ansMatch[1].trim();
        const exactLetters = [...rhs.matchAll(/(?:option\s*)?\(?\b([A-Ea-e]|[1-5])\b\)?/gi)].map((m) =>
          m[1].toUpperCase(),
        );
        if (exactLetters.length === 1 && !foundAnsLetters.includes(exactLetters[0])) {
          foundAnsLetters.push(exactLetters[0]);
        } else if (exactLetters.length > 1) {
          // Check if the prompt listed multiple conflicting keys on one line (e.g. "Ans: A or B")
          for (const ch of exactLetters) {
            if (!foundAnsLetters.includes(ch)) foundAnsLetters.push(ch);
          }
        }
        // Check if text follows dash/parenthesis after letter (e.g. "Ans: B — Quick explanation")
        const trailingExpl = rhs.replace(/^(?:option\s*)?\(?[A-Ea-e1-5]\)?\s*[—\-:|.]?\s*/i, '').trim();
        if (trailingExpl.length > 10) {
          explanationParts.push(trailingExpl);
          sectionMode = 'explanation';
        }
        continue;
      }

      const explMatch = l.match(/^(?:Explanation|Solution|Why|Reason|व्याख्या|விளக்கம்)\s*[:\-]\s*(.*)$/i);
      if (explMatch) {
        sectionMode = 'explanation';
        if (explMatch[1].trim()) explanationParts.push(explMatch[1].trim());
        continue;
      }

      const trickMatch = l.match(/^(?:Shortcut|Memory\s*Trick|Trick|Mnemonic|शॉर्टकट)\s*[:\-]\s*(.*)$/i);
      if (trickMatch) {
        sectionMode = 'shortcut';
        if (trickMatch[1].trim()) shortcutParts.push(trickMatch[1].trim());
        continue;
      }

      const formulaMatch = l.match(/^(?:Formula|Step-by-Step|Method|सूत्र|சூத்திரம்)\s*[:\-]\s*(.*)$/i);
      if (formulaMatch) {
        sectionMode = 'formula';
        if (formulaMatch[1].trim()) formulaParts.push(formulaMatch[1].trim());
        continue;
      }

      const factMatch = l.match(/^(?:Exam\s*Tip|Extra\s*(?:Point|Fact)|Fact|Note|Tip|महत्वपूर्ण|குறிப்பு)\s*[:\-]\s*(.*)$/i);
      if (factMatch) {
        sectionMode = 'fact';
        if (factMatch[1].trim()) extraFactParts.push(factMatch[1].trim());
        continue;
      }

      // Check inline single-line multiple options e.g. "(A) RAM (Memory)   (B) ROM   (C) CPU"
      const multiInlineOpts = [...l.matchAll(/(?:^|\s)(?:\(([A-Ea-e])\)|([A-Ea-e])[.)])\s+(.+?)(?=(?:\s+(?:\([A-Ea-e]\)|[A-Ea-e][.)])\s)|$)/g)];
      if (multiInlineOpts.length >= 2) {
        sectionMode = 'options';
        for (const m of multiInlineOpts) {
          const optText = m[3].trim();
          if (optText) options.push(optText);
        }
        continue;
      }

      const optMatch = l.match(optStartRegex);
      if (optMatch) {
        sectionMode = 'options';
        let optText = optMatch[4].trim();
        // Check inline correct star/tag e.g. "A. RAM *" or "B. SSD (Correct)"
        if (/\*\s*$|\(correct\)\s*$|✓\s*$/i.test(optText)) {
          const letter = OPTION_LETTERS[options.length];
          if (letter && !foundAnsLetters.includes(letter)) foundAnsLetters.push(letter);
          optText = optText.replace(/(?:\s*\*|\s*\(correct\)|\s*✓)\s*$/i, '').trim();
        }
        options.push(optText);
        continue;
      }

      if (sectionMode === 'stem') stemParts.push(l);
      else if (sectionMode === 'explanation') explanationParts.push(l);
      else if (sectionMode === 'shortcut') shortcutParts.push(l);
      else if (sectionMode === 'formula') formulaParts.push(l);
      else if (sectionMode === 'fact') extraFactParts.push(l);
      else if (sectionMode === 'options' && options.length > 0) {
        options[options.length - 1] = `${options[options.length - 1]} ${l}`.trim();
      }
    }

    const question = stemParts.join(' ').trim();
    if (!question || options.length < 2) {
      if (question && options.length < 2) {
        warnings.push(`Question ${i + 1} skipped or incomplete: fewer than 2 options detected.`);
      }
      continue;
    }

    let answerStatus: McqQuestionItem['answerStatus'] = 'missing';
    let correctOptionIndex: number | null = null;
    if (foundAnsLetters.length === 1) {
      const idx = parseLetterToIndex(foundAnsLetters[0], options.length);
      if (idx !== null) {
        correctOptionIndex = idx;
        answerStatus = 'verified';
      } else {
        answerStatus = 'ambiguous';
      }
    } else if (foundAnsLetters.length > 1) {
      answerStatus = 'ambiguous';
    }

    const combinedText = `${question} ${options.join(' ')} ${explanationParts.join(' ')}`;
    const subject =
      defaults.subjectOverride && defaults.subjectOverride !== 'auto'
        ? defaults.subjectOverride
        : classifySubjectDomain(combinedText);

    items.push({
      id: createId('mcq'),
      question,
      options: options.slice(0, 5),
      correctOptionIndex,
      answerStatus,
      timerSeconds: Math.max(3, defaults.defaultTimerSeconds),
      tickSound: defaults.tickSound,
      finalBeepSec: defaults.finalBeepSec,
      voiceTimeWarning: defaults.voiceTimeWarning,
      explanation: explanationParts.join(' ').trim(),
      shortcutOrTrick: shortcutParts.join(' ').trim(),
      extraExamFact: extraFactParts.join(' ').trim(),
      formulaOrStep: formulaParts.join(' ').trim(),
      subject,
      stages: { ...defaults.stages },
    });
  }

  const unverifiedCount = items.filter((it) => it.answerStatus !== 'verified').length;
  if (unverifiedCount > 0) {
    warnings.push(
      `${unverifiedCount} question${unverifiedCount === 1 ? '' : 's'} flagged for manual answer verification (never guessed).`,
    );
  }
  if (items.length === 0) {
    warnings.push('No complete MCQs (Question + at least 2 Options) were detected in the supplied text.');
  }

  return { items, warnings };
}

/**
 * Optional Gemini AI generator creating structured MCQs grounded strictly in supplied lesson text.
 */
export async function generateMcqsFromNotesWithGemini(params: {
  notes: string;
  apiKey: string;
  language: 'en' | 'hi' | 'ta';
  count?: number;
  defaults: McqParseDefaults;
}): Promise<{ items: McqQuestionItem[]; warnings: string[] }> {
  const { notes, apiKey, language, count = 5, defaults } = params;
  const ai = new GoogleGenAI({ apiKey: apiKey.trim() });

  const langHint =
    language === 'hi'
      ? 'Write questions, options, explanations, and tips in clear Hindi (with standard English acronyms where helpful).'
      : language === 'ta'
        ? 'Write questions, options, explanations, and tips in clear Tamil (with standard English acronyms where helpful).'
        : 'Write in crisp educational English.';

  const prompt = `You are a strict competitive exam MCQ author.
Create up to ${count} high-quality Multiple Choice Questions strictly grounded ONLY in the LESSON NOTES below.
Rules:
1. Do NOT invent unsupported facts or guess answers outside the supplied text.
2. Each question must have 4 options and an unambiguous correctOptionIndex (0-3) directly supported by the text.
3. Provide a clear explanation, optional formula/step-by-step snippet, shortcut/memory trick (only if meaningful from the notes), and optional exam tip.
4. ${langHint}
Return pure JSON array ONLY (no markdown fences) with schema:
[{"question":"...","options":["...","...","...","..."],"correctOptionIndex":0,"explanation":"...","formulaOrStep":"...","shortcutOrTrick":"...","extraExamFact":"..."}]

LESSON NOTES:
${notes.slice(0, 12000)}`;

  const resp = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: [{ parts: [{ text: prompt }] }],
  });

  const text = (resp.text ?? '').trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(text) as Array<Record<string, unknown>>;
  if (!Array.isArray(parsed)) {
    throw new Error('AI response did not return a valid MCQ list.');
  }

  const items: McqQuestionItem[] = [];
  for (const row of parsed) {
    const question = typeof row.question === 'string' ? row.question.trim() : '';
    const opts = Array.isArray(row.options)
      ? row.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 5)
      : [];
    const idx = typeof row.correctOptionIndex === 'number' ? row.correctOptionIndex : null;
    if (!question || opts.length < 2) continue;

    const validIdx = idx !== null && idx >= 0 && idx < opts.length ? idx : null;
    const explanation = typeof row.explanation === 'string' ? row.explanation.trim() : '';
    const formulaOrStep = typeof row.formulaOrStep === 'string' ? row.formulaOrStep.trim() : '';
    const shortcutOrTrick = typeof row.shortcutOrTrick === 'string' ? row.shortcutOrTrick.trim() : '';
    const extraExamFact = typeof row.extraExamFact === 'string' ? row.extraExamFact.trim() : '';

    const subject =
      defaults.subjectOverride && defaults.subjectOverride !== 'auto'
        ? defaults.subjectOverride
        : classifySubjectDomain(`${question} ${opts.join(' ')} ${explanation}`);

    items.push({
      id: createId('mcq'),
      question,
      options: opts,
      correctOptionIndex: validIdx,
      answerStatus: validIdx !== null ? 'verified' : 'missing',
      timerSeconds: Math.max(3, defaults.defaultTimerSeconds),
      tickSound: defaults.tickSound,
      finalBeepSec: defaults.finalBeepSec,
      voiceTimeWarning: defaults.voiceTimeWarning,
      explanation,
      shortcutOrTrick,
      extraExamFact,
      formulaOrStep,
      subject,
      stages: { ...defaults.stages },
    });
  }

  return {
    items,
    warnings: items.length === 0 ? ['AI could not extract verified MCQs from the supplied text.'] : [],
  };
}
