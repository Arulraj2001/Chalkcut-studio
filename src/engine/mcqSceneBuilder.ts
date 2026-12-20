import {
  ASPECT_RATIO_DIMENSIONS,
  DEFAULT_CAPTION_SETTINGS,
  DEFAULT_TRACKS,
  DEFAULT_VISUAL_EFFECTS,
  type AspectRatio,
  type Clip,
  type McqDeckConfig,
  type McqQuestionItem,
  type McqThemeId,
  type Project,
  type Scene,
  type TtsTimedSegment,
} from '../types/project';
import { createId, recalculateSceneTimings, roundTime } from './timelineMath';
import { MCQ_THEMES, type McqThemeSpec } from './mcqThemeRegistry';
import { extractChartDataFromText } from './subjectClassifier';
import { buildDataChartSvgUrl } from './chartSvgBuilder';
import { buildDomainDiagramDataUrl, selectDomainDiagramForSlide } from './diagramGenerators';
import { concatenateWavSegments, synthesizeCountdownWav } from './audioSynth';
import { generatePiperNarration } from './piperTtsEngine';
import type { ContentLanguage } from './textToSlidesEngine';

export interface McqStageDurations {
  intro: number;
  questionAndOptions: number;
  countdown: number;
  answerReveal: number;
  explanation: number;
  extraPoints: number;
}

export interface McqStageTextScripts {
  intro: string;
  questionAndOptions: string;
  timeWarning: string;
  answerReveal: string;
  explanation: string;
  extraPoints: string;
  combinedTranscript: string;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E'] as const;

function pickFontForMcqText(text: string, role: 'heading' | 'body', theme: McqThemeSpec): string {
  if (/[\u0B80-\u0BFF]/.test(text)) {
    return '"Noto Sans Tamil", "DM Sans", sans-serif';
  }
  if (/[\u0900-\u097F]/.test(text)) {
    return '"Noto Sans Devanagari", "Kalam", sans-serif';
  }
  if (theme.preferSketchShapes && role === 'heading') {
    return '"Caveat", "Plus Jakarta Sans", sans-serif';
  }
  return role === 'heading' ? '"Plus Jakarta Sans", sans-serif' : '"DM Sans", sans-serif';
}

function fitTextSize(base: number, txt: string, comfortChars: number, minPx = 18): number {
  const len = txt.trim().length;
  if (len <= comfortChars) return base;
  return Math.max(minPx, Math.round(base * Math.max(0.58, Math.sqrt(comfortChars / len))));
}

function makeTextBoxClip(params: {
  sceneId: string;
  name: string;
  text: string;
  startTime: number;
  duration: number;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontWeight?: 400 | 500 | 600 | 700 | 800;
  color: string;
  bg?: string;
  textAlign?: 'left' | 'center' | 'right';
  fontFamily: string;
  trackId?: 'V2' | 'V3' | 'V4';
  preset?: Clip['animation']['preset'];
}): Clip {
  return {
    id: createId('clip'),
    trackId: params.trackId ?? 'V3',
    sceneId: params.sceneId,
    type: 'text',
    name: params.name,
    startTime: roundTime(params.startTime),
    duration: roundTime(Math.max(0.35, params.duration)),
    trimStart: 0,
    transform: {
      x: Math.round(params.x),
      y: Math.round(params.y),
      width: Math.round(params.width),
      height: Math.round(params.height),
      scale: 1,
      rotation: 0,
      opacity: 1,
      crop: { top: 0, right: 0, bottom: 0, left: 0 },
    },
    textStyle: {
      text: params.text,
      fontFamily: params.fontFamily,
      fontSize: params.fontSize,
      fontWeight: params.fontWeight ?? 600,
      color: params.color,
      backgroundColor: params.bg ?? 'transparent',
      backgroundPadding: params.bg && params.bg !== 'transparent' ? 12 : 0,
      borderRadius: 12,
      textAlign: params.textAlign ?? 'left',
      lineHeight: 1.28,
      letterSpacing: 0,
    },
    animation: {
      preset: params.preset ?? 'fade-in',
      duration: 0.28,
      easing: 'ease-out',
    },
    effects: { ...DEFAULT_VISUAL_EFFECTS },
    keyframes: [],
    audio: { volume: 1, fadeIn: 0, fadeOut: 0, muted: false, loop: false },
  };
}

function makeShapeBoxClip(params: {
  sceneId: string;
  name: string;
  kind: NonNullable<Clip['shapeStyle']>['kind'];
  startTime: number;
  duration: number;
  x: number;
  y: number;
  width: number;
  height: number;
  fill: string;
  stroke: string;
  strokeWidth?: number;
  borderRadius?: number;
  trackId?: 'V1' | 'V2' | 'V4';
  preset?: Clip['animation']['preset'];
  sketchMeta?: NonNullable<Clip['shapeStyle']>['sketchMeta'];
}): Clip {
  return {
    id: createId('clip'),
    trackId: params.trackId ?? 'V2',
    sceneId: params.sceneId,
    type: 'shape',
    name: params.name,
    startTime: roundTime(params.startTime),
    duration: roundTime(Math.max(0.35, params.duration)),
    trimStart: 0,
    transform: {
      x: Math.round(params.x),
      y: Math.round(params.y),
      width: Math.round(params.width),
      height: Math.round(params.height),
      scale: 1,
      rotation: 0,
      opacity: 1,
      crop: { top: 0, right: 0, bottom: 0, left: 0 },
    },
    shapeStyle: {
      kind: params.kind,
      fill: params.fill,
      stroke: params.stroke,
      strokeWidth: params.strokeWidth ?? 2.5,
      borderRadius: params.borderRadius ?? 16,
      sketchMeta: params.sketchMeta,
    },
    animation: {
      preset: params.preset ?? 'pop-up',
      duration: 0.28,
      easing: 'ease-out',
    },
    effects: { ...DEFAULT_VISUAL_EFFECTS },
    keyframes: [],
    audio: { volume: 1, fadeIn: 0, fadeOut: 0, muted: false, loop: false },
  };
}

/**
 * Generates stage-by-stage localized teacher scripts for any MCQ question.
 */
export function buildMcqStageScripts(
  item: McqQuestionItem,
  index: number,
  total: number,
  language: ContentLanguage,
): McqStageTextScripts {
  const qNum = index + 1;
  const optList = item.options
    .map((o, i) => `${LETTERS[i] ?? i + 1}. ${o}`)
    .join('. ');

  const ansLetter =
    item.correctOptionIndex !== null ? LETTERS[item.correctOptionIndex] ?? String(item.correctOptionIndex + 1) : '';
  const ansText = item.correctOptionIndex !== null ? item.options[item.correctOptionIndex] ?? '' : '';

  let intro = '';
  let questionAndOptions = '';
  let timeWarning = '';
  let answerReveal = '';

  if (language === 'hi') {
    intro = `प्रश्न संख्या ${qNum}, कुल ${total} में से।`;
    questionAndOptions = `${item.question} विकल्प हैं: ${optList}।`;
    timeWarning = 'अंतिम कुछ सेकंड शेष हैं!';
    answerReveal =
      item.correctOptionIndex !== null
        ? `सही उत्तर विकल्प ${ansLetter} है: ${ansText}।`
        : 'उत्तर की मैन्युअल जांच आवश्यक है।';
  } else if (language === 'ta') {
    intro = `கேள்வி எண் ${qNum}, மொத்தம் ${total} கேள்விகளில்.`;
    questionAndOptions = `${item.question} விருப்பங்கள்: ${optList}.`;
    timeWarning = 'இறுதி வினாடிகள்!';
    answerReveal =
      item.correctOptionIndex !== null
        ? `சரியான விடை விருப்பம் ${ansLetter}: ${ansText}.`
        : 'சரியான விடையை கைமுறையாகச் சரிபார்க்கவும்.';
  } else {
    intro = `Question ${qNum} of ${total}.`;
    questionAndOptions = `${item.question} Options are: ${optList}.`;
    timeWarning = 'Time is almost up!';
    answerReveal =
      item.correctOptionIndex !== null
        ? `The correct answer is Option ${ansLetter}: ${ansText}.`
        : 'Answer key needs manual verification.';
  }

  const explanation = [item.formulaOrStep, item.explanation].filter(Boolean).join('. ').trim();
  const extraPoints = [item.shortcutOrTrick, item.extraExamFact].filter(Boolean).join('. ').trim();

  const parts: string[] = [];
  if (item.stages.intro) parts.push(intro);
  if (item.stages.questionAndOptions) parts.push(questionAndOptions);
  if (item.stages.answerReveal) parts.push(answerReveal);
  if (item.stages.explanation && explanation) parts.push(explanation);
  if (item.stages.extraPoints && extraPoints) parts.push(extraPoints);

  return {
    intro,
    questionAndOptions,
    timeWarning,
    answerReveal,
    explanation,
    extraPoints,
    combinedTranscript: parts.join(' '),
  };
}

export function estimateDefaultMcqStageDurations(
  item: McqQuestionItem,
  scripts: McqStageTextScripts,
): McqStageDurations {
  const wordsSec = (s: string, minSec: number) =>
    s.trim() ? Math.max(minSec, roundTime(s.trim().split(/\s+/).length / 2.2 + 0.5)) : 0;

  return {
    intro: item.stages.intro ? wordsSec(scripts.intro, 1.5) : 0,
    questionAndOptions: item.stages.questionAndOptions ? wordsSec(scripts.questionAndOptions, 3.2) : 1.5,
    countdown: item.stages.countdown ? Math.max(3, item.timerSeconds) : 0,
    answerReveal: item.stages.answerReveal ? wordsSec(scripts.answerReveal, 2.2) : 1.2,
    explanation:
      item.stages.explanation && scripts.explanation
        ? wordsSec(scripts.explanation, 3.0)
        : 0,
    extraPoints:
      item.stages.extraPoints && scripts.extraPoints
        ? wordsSec(scripts.extraPoints, 2.5)
        : 0,
  };
}

function resolveSubjectVisualUrl(item: McqQuestionItem): { url: string; caption: string } | null {
  const combined = `${item.question}\n${item.options.join('\n')}\n${item.explanation}\n${item.formulaOrStep}`;
  if (item.subject === 'data-interpretation') {
    const lines = combined.split('\n');
    const chartSpec = extractChartDataFromText(item.question.slice(0, 32), lines);
    if (chartSpec) {
      return { url: buildDataChartSvgUrl(chartSpec), caption: chartSpec.title };
    }
  }
  const diag = selectDomainDiagramForSlide(item.question, combined, item.subject);
  if (diag) {
    return { url: buildDomainDiagramDataUrl(diag), caption: `${item.subject.replace('-', ' ').toUpperCase()} VISUAL` };
  }
  return null;
}

/**
 * Generates an editable Scene + synced Visual Clips for a single MCQ question across all 6 stages.
 */
export function buildMcqQuestionSceneAndClips(params: {
  item: McqQuestionItem;
  index: number;
  totalQuestions: number;
  sceneId: string;
  startTime: number;
  aspectRatio: AspectRatio;
  themeId: McqThemeId;
  timerStyle: 'ring' | 'bar';
  scoring: McqDeckConfig['scoring'];
  language: ContentLanguage;
  stageDurations?: McqStageDurations;
}): {
  scene: Scene;
  clips: Clip[];
  timerWindow: { startTime: number; duration: number } | null;
} {
  const {
    item,
    index,
    totalQuestions,
    sceneId,
    startTime,
    aspectRatio,
    themeId,
    timerStyle,
    scoring,
    language,
  } = params;

  const dims = ASPECT_RATIO_DIMENSIONS[aspectRatio];
  const w = dims.width;
  const h = dims.height;
  const theme = MCQ_THEMES[themeId] ?? MCQ_THEMES['competitive-exam'];
  const scripts = buildMcqStageScripts(item, index, totalQuestions, language);
  const durs = params.stageDurations ?? estimateDefaultMcqStageDurations(item, scripts);

  const introEnd = startTime + durs.intro;
  const questionStart = item.stages.intro ? introEnd : startTime;
  const timerStart = questionStart + durs.questionAndOptions;
  const timerDur = item.stages.countdown ? durs.countdown : 0;
  const revealStart = timerStart + timerDur;
  const explainStart = revealStart + durs.answerReveal;
  const extraStart = explainStart + durs.explanation;
  const sceneDur = roundTime(
    Math.max(
      3,
      durs.intro +
        durs.questionAndOptions +
        timerDur +
        durs.answerReveal +
        durs.explanation +
        durs.extraPoints +
        0.5,
    ),
  );
  const sceneEnd = startTime + sceneDur;
  const clips: Clip[] = [];

  const isPortrait = aspectRatio === '9:16';
  const isSquare = aspectRatio === '1:1';
  const isStacked = isPortrait || isSquare;
  const marginLeft = theme.paperTheme === 'spiral-dotgrid' || theme.paperTheme === 'spiral-lined' ? w * 0.165 : w * 0.05;
  const usableW = w - marginLeft - w * 0.045;

  // Stage 1: Header Q badge + optional Scoring HUD
  if (item.stages.intro) {
    clips.push(
      makeShapeBoxClip({
        sceneId,
        name: `Q${index + 1} Header Badge`,
        kind: 'badge-pill',
        startTime,
        duration: sceneDur,
        x: marginLeft + usableW * 0.19,
        y: isPortrait ? h * 0.065 : h * 0.08,
        width: usableW * 0.36,
        height: isPortrait ? 58 : 54,
        fill: theme.badgeBg,
        stroke: theme.badgeBg,
        trackId: 'V4',
        preset: 'pop-up',
        sketchMeta: {
          seed: index * 31 + 7,
          badgeText: `QUESTION ${index + 1} OF ${totalQuestions}`,
          accentColor: theme.badgeFg,
        },
      }),
    );
  }

  if (scoring.enabled && scoring.showRunningBadge) {
    const maxScore = totalQuestions * scoring.pointsPerCorrect;
    clips.push(
      makeShapeBoxClip({
        sceneId,
        name: `Q${index + 1} Score HUD`,
        kind: 'scoreboard-card',
        startTime,
        duration: sceneDur,
        x: isStacked ? w * 0.72 : marginLeft + usableW * 0.78,
        y: isPortrait ? h * 0.065 : h * 0.08,
        width: usableW * 0.40,
        height: isPortrait ? 58 : 54,
        fill: theme.headerBg,
        stroke: theme.accentColor,
        trackId: 'V4',
        preset: 'fade-in',
        sketchMeta: {
          seed: index * 19 + 3,
          accentColor: theme.accentColor,
          scoreSummary: {
            totalQuestions,
            pointsPerCorrect: scoring.pointsPerCorrect,
            negativeMark: scoring.negativeMark,
            maxScore,
            questionIndex: index + 1,
          },
        },
      }),
    );
  }

  // Stage 2: Question stem appears immediately after 0.2s lead so viewer never sees an empty frame during intro
  const qVisibleStart = Math.min(questionStart, startTime + 0.22);
  const leftColW = isStacked ? usableW : usableW * 0.56;
  const leftColX = isStacked ? marginLeft + usableW / 2 : marginLeft + leftColW / 2;
  const qBoxY = isPortrait ? h * 0.18 : h * 0.22;
  const qBoxH = isPortrait ? h * 0.145 : h * 0.17;

  if (item.stages.questionAndOptions) {
    clips.push(
      makeShapeBoxClip({
        sceneId,
        name: `Q${index + 1} Question Card`,
        kind: theme.preferSketchShapes ? 'sketch-box' : 'concept-card',
        startTime: qVisibleStart,
        duration: sceneEnd - qVisibleStart,
        x: leftColX,
        y: qBoxY,
        width: leftColW,
        height: qBoxH,
        fill: theme.questionCardBg,
        stroke: theme.accentColor,
        strokeWidth: 3,
        trackId: 'V1',
        preset: 'slide-in',
        sketchMeta: { seed: index * 11 + 5, roughness: 1.3, accentColor: theme.accentColor },
      }),
      makeTextBoxClip({
        sceneId,
        name: `Q${index + 1} Question Text`,
        text: item.question,
        startTime: qVisibleStart + 0.08,
        duration: sceneEnd - (qVisibleStart + 0.08),
        x: leftColX,
        y: qBoxY,
        width: leftColW - 44,
        height: qBoxH - 22,
        fontSize: fitTextSize(isPortrait ? 34 : 30, item.question, 95, 21),
        fontWeight: 700,
        color: theme.questionTextColor,
        fontFamily: pickFontForMcqText(item.question, 'heading', theme),
        trackId: 'V3',
        preset: 'fade-in',
      }),
    );

    const optCount = item.options.length;
    const optAreaTop = qBoxY + qBoxH / 2 + (isPortrait ? 28 : 22);
    const optGap = isPortrait ? 16 : 14;
    const optH = isPortrait
      ? Math.min(104, Math.round((h * 0.34 - optGap * (optCount - 1)) / optCount))
      : Math.min(92, Math.round((h * 0.54 - optGap * (optCount - 1)) / optCount));

    item.options.forEach((optText, oIdx) => {
      const optY = optAreaTop + optH / 2 + oIdx * (optH + optGap);
      const staggerAppear = Math.min(timerStart - 0.25, questionStart + 0.25 + oIdx * 0.42);
      const preRevealDur = Math.max(0.4, revealStart - staggerAppear);
      const isCorrect = item.correctOptionIndex === oIdx;

      // Neutral phase before timer ends
      clips.push(
        makeShapeBoxClip({
          sceneId,
          name: `Q${index + 1} Option ${LETTERS[oIdx]} (Idle)`,
          kind: 'mcq-option-card',
          startTime: staggerAppear,
          duration: item.stages.answerReveal ? preRevealDur : sceneEnd - staggerAppear,
          x: leftColX,
          y: optY,
          width: leftColW,
          height: optH,
          fill: theme.optionBg,
          stroke: theme.optionBorder,
          trackId: 'V2',
          preset: 'slide-in',
          sketchMeta: {
            seed: index * 41 + oIdx,
            optionLetter: LETTERS[oIdx] ?? String(oIdx + 1),
            optionState: 'neutral',
            accentColor: theme.accentColor,
          },
        }),
      );

      // Reveal phase highlighting correct option & dimming others
      if (item.stages.answerReveal && sceneEnd - revealStart > 0.3) {
        clips.push(
          makeShapeBoxClip({
            sceneId,
            name: `Q${index + 1} Option ${LETTERS[oIdx]} (${isCorrect ? 'Correct' : 'Other'})`,
            kind: 'mcq-option-card',
            startTime: revealStart,
            duration: sceneEnd - revealStart,
            x: leftColX,
            y: optY,
            width: leftColW,
            height: optH,
            fill: isCorrect ? theme.revealCorrectBg : theme.optionBg,
            stroke: isCorrect ? theme.revealCorrectBorder : theme.optionBorder,
            trackId: 'V2',
            preset: isCorrect ? 'pop-up' : 'none',
            sketchMeta: {
              seed: index * 41 + oIdx,
              optionLetter: LETTERS[oIdx] ?? String(oIdx + 1),
              optionState: isCorrect ? 'correct' : 'dimmed',
              accentColor: theme.accentColor,
            },
          }),
        );
      }

      const textPadLeft = Math.max(76, Math.round(optH * 0.92));
      clips.push(
        makeTextBoxClip({
          sceneId,
          name: `Q${index + 1} Option ${LETTERS[oIdx]} Text`,
          text: optText,
          startTime: staggerAppear + 0.05,
          duration: sceneEnd - (staggerAppear + 0.05),
          x: leftColX + (textPadLeft - 18) / 2,
          y: optY,
          width: leftColW - textPadLeft - 24,
          height: optH - 12,
          fontSize: fitTextSize(isPortrait ? 28 : 25, optText, 55, 17),
          fontWeight: isCorrect ? 700 : 600,
          color: theme.optionTextColor,
          fontFamily: pickFontForMcqText(optText, 'body', theme),
          trackId: 'V3',
          preset: 'fade-in',
        }),
      );
    });
  }

  // Right column on 16:9 OR Lower Zone on 9:16/1:1 for Timer, Visual Diagram, Explanation & Shortcut
  const rightColW = isStacked ? usableW : usableW * 0.40;
  const rightColX = isStacked ? w / 2 : marginLeft + leftColW + usableW * 0.04 + rightColW / 2;

  // Stage 3: Animated Deterministic Countdown Timer
  if (item.stages.countdown && timerDur > 0) {
    const useBar = timerStyle === 'bar' || isStacked;
    const timerClipDur = Math.min(sceneEnd - timerStart, timerDur + 0.6);
    clips.push(
      makeShapeBoxClip({
        sceneId,
        name: `Q${index + 1} Countdown Timer`,
        kind: useBar ? 'countdown-bar' : 'countdown-ring',
        startTime: timerStart,
        duration: timerClipDur,
        x: isStacked ? w / 2 : rightColX,
        y: isPortrait ? h * 0.725 : isSquare ? h * 0.72 : h * 0.255,
        width: useBar ? Math.min(rightColW, w * 0.84) : 210,
        height: useBar ? 54 : 210,
        fill: '#FFFFFF',
        stroke: theme.accentColor,
        trackId: 'V4',
        preset: 'pop-up',
        sketchMeta: {
          seed: index * 17 + 1,
          accentColor: theme.accentColor,
          timerTotalSec: item.timerSeconds,
          timerWarningSec: item.finalBeepSec,
          timerCompleteLabel: item.correctOptionIndex !== null ? `ANS: ${LETTERS[item.correctOptionIndex]}` : 'TIME UP',
        },
      }),
    );
  }

  // Subject visual clue during Question/Timer (or alongside explanation)
  const subjectVis = resolveSubjectVisualUrl(item);
  if (subjectVis) {
    const diagEnd =
      item.stages.explanation && scripts.explanation
        ? Math.max(questionStart + 2, explainStart)
        : sceneEnd;
    if (!isStacked && diagEnd - questionStart > 1.0) {
      clips.push({
        id: createId('clip'),
        trackId: 'V2',
        sceneId,
        type: 'image',
        name: `Q${index + 1} Subject Diagram`,
        startTime: roundTime(questionStart + 0.35),
        duration: roundTime(Math.max(1, diagEnd - (questionStart + 0.35))),
        trimStart: 0,
        inlineSourceUrl: subjectVis.url,
        transform: {
          x: Math.round(rightColX),
          y: Math.round(h * 0.62),
          width: Math.round(rightColW * 0.88),
          height: Math.round(h * 0.40),
          scale: 1,
          rotation: 0,
          opacity: 1,
          crop: { top: 0, right: 0, bottom: 0, left: 0 },
        },
        animation: { preset: 'zoom', duration: 0.45, easing: 'ease-out' },
        effects: { ...DEFAULT_VISUAL_EFFECTS, frameDecoration: theme.preferSketchShapes ? 'taped' : 'none' },
        keyframes: [],
        audio: { volume: 1, fadeIn: 0, fadeOut: 0, muted: false, loop: false },
      });
    }
  }

  // Stage 4 & 5: Answer Reveal Banner + Explanation & Formula
  if (item.stages.answerReveal && item.correctOptionIndex !== null && sceneEnd - revealStart > 0.35) {
    const letter = LETTERS[item.correctOptionIndex] ?? String(item.correctOptionIndex + 1);
    clips.push(
      makeShapeBoxClip({
        sceneId,
        name: `Q${index + 1} Correct Stamp`,
        kind: 'badge-pill',
        startTime: revealStart,
        duration: sceneEnd - revealStart,
        x: isStacked ? w / 2 : rightColX,
        y: isPortrait ? h * 0.725 : h * 0.21,
        width: isStacked ? usableW * 0.68 : rightColW * 0.72,
        height: 58,
        fill: '#16A34A',
        stroke: '#15803D',
        trackId: 'V4',
        preset: 'pop-up',
        sketchMeta: {
          seed: index * 29 + 2,
          badgeText: `CORRECT ANSWER: ${letter}`,
          accentColor: '#FFFFFF',
        },
      }),
    );
  }

  if (item.stages.explanation && scripts.explanation && sceneEnd - explainStart > 0.4) {
    const explBody = [
      item.formulaOrStep ? `Formula / Method: ${item.formulaOrStep}` : '',
      item.explanation,
    ]
      .filter(Boolean)
      .join('\n\n');
    const explY = isPortrait ? h * 0.825 : isSquare ? h * 0.81 : h * 0.48;
    const explH = isPortrait ? 200 : isSquare ? 150 : 285;
    clips.push(
      makeShapeBoxClip({
        sceneId,
        name: `Q${index + 1} Explanation Box`,
        kind: theme.preferSketchShapes ? 'callout-banner' : 'concept-card',
        startTime: explainStart,
        duration: sceneEnd - explainStart,
        x: isStacked ? w / 2 : rightColX,
        y: explY,
        width: rightColW,
        height: explH,
        fill: theme.explanationCardBg,
        stroke: theme.accentColor,
        trackId: 'V2',
        preset: 'slide-in',
        sketchMeta: {
          seed: index * 53,
          accentColor: theme.accentColor,
          cardTitle: 'EXPLANATION & LOGIC',
        },
      }),
      makeTextBoxClip({
        sceneId,
        name: `Q${index + 1} Explanation Text`,
        text: explBody,
        startTime: explainStart + 0.1,
        duration: sceneEnd - (explainStart + 0.1),
        x: isStacked ? w / 2 : rightColX,
        y: explY + 18,
        width: rightColW - 36,
        height: explH - 54,
        fontSize: fitTextSize(isPortrait ? 24 : 23, explBody, 140, 16),
        fontWeight: 500,
        color: '#0F172A',
        fontFamily: pickFontForMcqText(explBody, 'body', theme),
        trackId: 'V3',
        preset: 'fade-in',
      }),
    );
  }

  // Stage 6: Extra Points / Shortcut / Exam Tip sticky card
  if (item.stages.extraPoints && scripts.extraPoints && sceneEnd - extraStart > 0.4) {
    const tipText = [
      item.shortcutOrTrick ? `Trick: ${item.shortcutOrTrick}` : '',
      item.extraExamFact ? `Exam Tip: ${item.extraExamFact}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const tipY = isPortrait ? h * 0.92 : isSquare ? h * 0.925 : h * 0.785;
    const tipH = isPortrait ? 130 : isSquare ? 108 : 165;
    clips.push(
      makeShapeBoxClip({
        sceneId,
        name: `Q${index + 1} Exam Tip Sticky`,
        kind: theme.preferSketchShapes ? 'sticky-note' : 'callout-banner',
        startTime: extraStart,
        duration: sceneEnd - extraStart,
        x: isStacked ? w / 2 : rightColX,
        y: tipY,
        width: rightColW,
        height: tipH,
        fill: theme.tipNoteBg,
        stroke: '#CA8A04',
        trackId: 'V2',
        preset: 'pop-up',
        sketchMeta: {
          seed: index * 61,
          tiltDeg: -1.4,
          accentColor: '#92400E',
          cardTitle: 'SHORTCUT & EXAM TIP',
        },
      }),
      makeTextBoxClip({
        sceneId,
        name: `Q${index + 1} Exam Tip Text`,
        text: tipText,
        startTime: extraStart + 0.08,
        duration: sceneEnd - (extraStart + 0.08),
        x: isStacked ? w / 2 : rightColX,
        y: tipY + (theme.preferSketchShapes ? 4 : 14),
        width: rightColW - 36,
        height: tipH - 40,
        fontSize: fitTextSize(isPortrait ? 22 : 21, tipText, 110, 15),
        fontWeight: 600,
        color: '#0F172A',
        fontFamily: pickFontForMcqText(tipText, 'body', theme),
        trackId: 'V3',
        preset: 'fade-in',
      }),
    );
  }

  const scene: Scene = {
    id: sceneId,
    title: `Q${index + 1}: ${item.question.slice(0, 34)}${item.question.length > 34 ? '...' : ''}`,
    order: index,
    startTime: roundTime(startTime),
    duration: sceneDur,
    backgroundColor: theme.backgroundColor,
    backgroundAccent: theme.accentColor,
    transitionIn: { type: index === 0 ? 'crossfade' : 'slide', duration: 0.45 },
    paperTheme: theme.paperTheme,
    marginNote: `MCQ ${index + 1}/${totalQuestions}`,
    layoutKind: 'mcq-stage',
    subject: item.subject,
    intent: 'quiz',
    narrationScript: scripts.combinedTranscript,
    narrationPauseAfter: 0.4,
    mcqMeta: item,
    mcqThemeId: themeId,
    mcqTimerStyle: timerStyle,
  };

  return {
    scene,
    clips,
    timerWindow: timerDur > 0 ? { startTime: roundTime(timerStart), duration: roundTime(timerDur) } : null,
  };
}

/**
 * Optional closing Scoreboard & Performance Summary Scene.
 */
export function buildMcqScoreSummarySceneAndClips(params: {
  items: McqQuestionItem[];
  scoring: McqDeckConfig['scoring'];
  aspectRatio: AspectRatio;
  themeId: McqThemeId;
  language: ContentLanguage;
  startTime: number;
  orderIndex: number;
  durationSec?: number;
}): { scene: Scene; clips: Clip[]; script: string } {
  const { items, scoring, aspectRatio, themeId, language, startTime, orderIndex } = params;
  const dims = ASPECT_RATIO_DIMENSIONS[aspectRatio];
  const w = dims.width;
  const h = dims.height;
  const theme = MCQ_THEMES[themeId] ?? MCQ_THEMES['competitive-exam'];
  const totalQ = items.length;
  const maxScore = roundTime(totalQ * scoring.pointsPerCorrect);
  const duration = Math.max(4.5, params.durationSec ?? 5.5);
  const sceneId = createId('scene');

  const titleTxt =
    language === 'hi'
      ? 'परीक्षा स्कोर सारांश'
      : language === 'ta'
        ? 'மதிப்பெண் சுருக்கம்'
        : 'Quiz Score Summary';
  const bodyTxt =
    `Total Questions: ${totalQ}\n` +
    `Correct Answer: +${scoring.pointsPerCorrect} Marks  |  Wrong: ${scoring.negativeMark > 0 ? `-${scoring.negativeMark}` : 'No Negative'}\n` +
    `Maximum Score: ${maxScore} Marks\n\n` +
    `80%+ Excellent  ·  60–79% Solid  ·  <60% Revise`;
  const script =
    language === 'hi'
      ? `इस क्विज़ में कुल ${totalQ} प्रश्न थे और अधिकतम अंक ${maxScore} हैं। नीचे कमेंट में अपना स्कोर लिखें!`
      : language === 'ta'
        ? `இந்த வினாடி வினாவில் மொத்தம் ${totalQ} கேள்விகள், அதிகபட்ச மதிப்பெண் ${maxScore}. உங்கள் மதிப்பெண்ணை கமெண்ட் செய்யுங்கள்!`
        : `That wraps up ${totalQ === 1 ? 'the quiz' : `all ${totalQ} questions`} for a maximum score of ${maxScore}. Drop your score in the comments below!`;

  const clips: Clip[] = [
    makeShapeBoxClip({
      sceneId,
      name: 'Scoreboard Summary Card',
      kind: 'scoreboard-card',
      startTime,
      duration,
      x: w / 2,
      y: h * 0.24,
      width: Math.min(w * 0.78, 960),
      height: 82,
      fill: theme.headerBg,
      stroke: theme.accentColor,
      trackId: 'V4',
      preset: 'pop-up',
      sketchMeta: {
        seed: 707,
        accentColor: theme.accentColor,
        scoreSummary: {
          totalQuestions: totalQ,
          pointsPerCorrect: scoring.pointsPerCorrect,
          negativeMark: scoring.negativeMark,
          maxScore,
        },
      },
    }),
    makeTextBoxClip({
      sceneId,
      name: 'Score Summary Heading',
      text: titleTxt,
      startTime: startTime + 0.1,
      duration: duration - 0.1,
      x: w / 2,
      y: h * 0.12,
      width: w * 0.8,
      height: 76,
      fontSize: aspectRatio === '9:16' ? 50 : 54,
      fontWeight: 800,
      color: theme.accentColor,
      textAlign: 'center',
      fontFamily: pickFontForMcqText(titleTxt, 'heading', theme),
      trackId: 'V3',
      preset: 'pop-up',
    }),
    makeShapeBoxClip({
      sceneId,
      name: 'Score Breakdown Box',
      kind: theme.preferSketchShapes ? 'sketch-box' : 'concept-card',
      startTime: startTime + 0.35,
      duration: duration - 0.35,
      x: w / 2,
      y: h * 0.54,
      width: Math.min(w * 0.78, 960),
      height: aspectRatio === '9:16' ? 420 : 320,
      fill: '#FFFFFF',
      stroke: theme.accentColor,
      trackId: 'V2',
      preset: 'slide-in',
      sketchMeta: { seed: 708, accentColor: theme.accentColor, cardTitle: 'SCORING & GRADING' },
    }),
    makeTextBoxClip({
      sceneId,
      name: 'Score Breakdown Text',
      text: bodyTxt,
      startTime: startTime + 0.45,
      duration: duration - 0.45,
      x: w / 2,
      y: h * 0.56,
      width: Math.min(w * 0.72, 880),
      height: 240,
      fontSize: aspectRatio === '9:16' ? 30 : 31,
      fontWeight: 600,
      color: '#0F172A',
      textAlign: 'center',
      fontFamily: '"DM Sans", sans-serif',
      trackId: 'V3',
      preset: 'fade-in',
    }),
    makeShapeBoxClip({
      sceneId,
      name: 'Comment Score CTA Pill',
      kind: 'cta-pill',
      startTime: startTime + 1.1,
      duration: Math.max(1, duration - 1.1),
      x: w / 2,
      y: h * 0.84,
      width: Math.min(w * 0.65, 620),
      height: 76,
      fill: '#DC2626',
      stroke: '#991B1B',
      trackId: 'V4',
      preset: 'pop-up',
      sketchMeta: { seed: 709, badgeText: 'COMMENT YOUR SCORE BELOW!', ctaKind: 'comment' },
    }),
  ];

  const scene: Scene = {
    id: sceneId,
    title: titleTxt,
    order: orderIndex,
    startTime: roundTime(startTime),
    duration,
    backgroundColor: theme.backgroundColor,
    backgroundAccent: theme.accentColor,
    transitionIn: { type: 'crossfade', duration: 0.5 },
    paperTheme: theme.paperTheme,
    marginNote: 'Score Summary',
    layoutKind: 'mcq-score-summary',
    subject: items[0]?.subject ?? 'general',
    intent: 'summary',
    narrationScript: script,
    narrationPauseAfter: 0.4,
  };

  return { scene, clips, script };
}

/**
 * Builds an empty-audio base MCQ project ready to populate with narration & countdown WAV assets.
 */
export function buildBaseMcqProjectShell(params: {
  name: string;
  aspectRatio: AspectRatio;
  fps: number;
  language: ContentLanguage;
  mcqConfig: McqDeckConfig;
  scenes: Scene[];
  clips: Clip[];
}): Project {
  const dims = ASPECT_RATIO_DIMENSIONS[params.aspectRatio];
  const now = Date.now();
  return {
    id: createId('proj'),
    schemaVersion: 2,
    name: params.name.trim() || 'MCQ Educational Quiz',
    description: `${params.scenes.length} interactive MCQ scenes with synchronized countdown & reveals`,
    createdAt: now,
    updatedAt: now,
    settings: {
      width: dims.width,
      height: dims.height,
      fps: params.fps,
      aspectRatio: params.aspectRatio,
      backgroundColor: MCQ_THEMES[params.mcqConfig.themeId]?.backgroundColor ?? '#FFFFFF',
      defaultExportResolution: '1080p',
      defaultLanguage: params.language,
      captions: { ...DEFAULT_CAPTION_SETTINGS, enabled: true },
    },
    scenes: recalculateSceneTimings(params.scenes),
    tracks: DEFAULT_TRACKS.map((t) => ({ ...t })),
    clips: params.clips,
    assetIds: [],
    mcqConfig: params.mcqConfig,
  };
}

export interface SynthesizedMcqSceneAudio {
  stageDurations: McqStageDurations;
  narrationBlob?: Blob;
  narrationDuration: number;
  narrationEngine: 'piper-onnx' | 'synthesized-fallback' | 'gemini-cloud-tts' | 'kokoro-onnx';
  narrationSegments?: TtsTimedSegment[];
  countdownBlob?: Blob;
  countdownDuration: number;
  transcript: string;
  warning?: string;
}

/**
 * Shared 6-stage audio orchestrator used by both McqCreatorModal and useEditorStore.rebuildMcqScene.
 * Generates stage-exact TTS WAVs on A1 and an exact-length deterministic countdown WAV on A3
 * so visual timer countdown and answer reveal align to exact sample boundaries.
 */
export async function synthesizeMcqSceneAudioBundle(params: {
  item: McqQuestionItem;
  index: number;
  totalQuestions: number;
  language: ContentLanguage;
  voiceId: string;
  speakingSpeed: number;
  cloudApiKey?: string;
  onProgress?: (message: string) => void;
}): Promise<SynthesizedMcqSceneAudio> {
  const { item, index, totalQuestions, language, voiceId, speakingSpeed, cloudApiKey, onProgress } = params;
  const scripts = buildMcqStageScripts(item, index, totalQuestions, language);

  const speakSeg = async (txt: string, stageLabel: string) => {
    if (!txt.trim()) return null;
    onProgress?.(`Q${index + 1}/${totalQuestions}: ${stageLabel}...`);
    return generatePiperNarration(txt, voiceId, undefined, { speakingSpeed, cloudApiKey });
  };

  let firstWarning: string | undefined;
  let engineUsed: SynthesizedMcqSceneAudio['narrationEngine'] = 'piper-onnx';

  const introRes = item.stages.intro ? await speakSeg(scripts.intro, 'Intro voice') : null;
  if (introRes?.warning && !firstWarning) firstWarning = introRes.warning;
  if (introRes) engineUsed = introRes.engine;

  const qOptRes = item.stages.questionAndOptions
    ? await speakSeg(scripts.questionAndOptions, 'Question & options')
    : null;
  if (qOptRes?.warning && !firstWarning) firstWarning = qOptRes.warning;
  if (qOptRes) engineUsed = qOptRes.engine;

  const timerSec = item.stages.countdown ? Math.max(3, item.timerSeconds) : 0;
  const warnRes =
    timerSec >= 5 && item.voiceTimeWarning
      ? await speakSeg(scripts.timeWarning, 'Countdown warning')
      : null;

  const revealRes = item.stages.answerReveal
    ? await speakSeg(scripts.answerReveal, 'Answer reveal')
    : null;
  if (revealRes?.warning && !firstWarning) firstWarning = revealRes.warning;
  if (revealRes) engineUsed = revealRes.engine;

  const explainRes =
    item.stages.explanation && scripts.explanation
      ? await speakSeg(scripts.explanation, 'Explanation')
      : null;
  if (explainRes?.warning && !firstWarning) firstWarning = explainRes.warning;

  const extraRes =
    item.stages.extraPoints && scripts.extraPoints
      ? await speakSeg(scripts.extraPoints, 'Exam tips')
      : null;
  if (extraRes?.warning && !firstWarning) firstWarning = extraRes.warning;

  const segments: Array<{ blob?: Blob; silenceSec?: number; timed?: TtsTimedSegment[] }> = [
    introRes ? { blob: introRes.blob, timed: introRes.segments } : { silenceSec: 0 },
    qOptRes ? { blob: qOptRes.blob, timed: qOptRes.segments } : { silenceSec: 0 },
  ];

  if (timerSec > 0) {
    if (warnRes && warnRes.duration < timerSec - 1) {
      const preWarnSil = Math.max(0.5, timerSec - warnRes.duration - 1.2);
      const postWarnSil = Math.max(0.2, timerSec - preWarnSil - warnRes.duration);
      segments.push(
        { silenceSec: preWarnSil },
        { blob: warnRes.blob, timed: warnRes.segments },
        { silenceSec: postWarnSil },
      );
    } else {
      segments.push({ silenceSec: timerSec });
    }
  }

  segments.push(
    revealRes ? { blob: revealRes.blob, timed: revealRes.segments } : { silenceSec: 0 },
    explainRes ? { blob: explainRes.blob, timed: explainRes.segments } : { silenceSec: 0 },
    extraRes ? { blob: extraRes.blob, timed: extraRes.segments } : { silenceSec: 0 },
  );

  const merged = await concatenateWavSegments(segments);
  const narrationSegments: TtsTimedSegment[] = [];
  segments.forEach((seg, segIdx) => {
    if (!seg.timed || seg.timed.length === 0) return;
    const baseOffset = merged.offsetsSec[segIdx] ?? 0;
    for (const sub of seg.timed) {
      narrationSegments.push({
        text: sub.text,
        startOffsetSec: Number((baseOffset + sub.startOffsetSec).toFixed(3)),
        endOffsetSec: Number((baseOffset + sub.endOffsetSec).toFixed(3)),
      });
    }
  });

  const introDur = introRes?.duration ?? 0;
  const qOptDur = qOptRes?.duration ?? (item.stages.questionAndOptions ? 2.0 : 0);
  const revealDur = revealRes?.duration ?? (item.stages.answerReveal ? 1.5 : 0);
  const explainDur = explainRes?.duration ?? 0;
  const extraDur = extraRes?.duration ?? 0;

  let countdownBlob: Blob | undefined;
  let countdownDuration = 0;
  if (timerSec > 0 && (item.tickSound || item.finalBeepSec > 0 || item.stages.answerReveal)) {
    const cd = synthesizeCountdownWav({
      durationSec: timerSec,
      tickEnabled: item.tickSound,
      finalWarningSec: item.finalBeepSec,
      revealChime: item.stages.answerReveal,
    });
    countdownBlob = cd.blob;
    countdownDuration = cd.duration;
  }

  return {
    stageDurations: {
      intro: introDur,
      questionAndOptions: qOptDur,
      countdown: timerSec,
      answerReveal: revealDur,
      explanation: explainDur,
      extraPoints: extraDur,
    },
    narrationBlob: merged.blob,
    narrationDuration: merged.duration,
    narrationEngine: engineUsed,
    narrationSegments,
    countdownBlob,
    countdownDuration,
    transcript: scripts.combinedTranscript,
    warning: firstWarning,
  };
}
