import test from 'node:test';
import assert from 'node:assert/strict';
import { concatenateWavSegments, decodePcmWavBuffer, encodeFloat32ToWavBlob, synthesizeCountdownWav } from './audioSynth';
import { evaluateCountdownState } from './timelineMath';
import { DEFAULT_MCQ_STAGE_FLAGS, parseMcqMaterial } from './mcqParserEngine';
import {
  buildMcqQuestionSceneAndClips,
  buildMcqScoreSummarySceneAndClips,
  buildMcqStageScripts,
} from './mcqSceneBuilder';
import { MCQ_THEME_LIST } from './mcqThemeRegistry';

const PARSE_DEFAULTS = {
  defaultTimerSeconds: 10,
  tickSound: true,
  finalBeepSec: 3,
  voiceTimeWarning: false,
  stages: { ...DEFAULT_MCQ_STAGE_FLAGS },
};

test('parseMcqMaterial extracts questions, verified answers, explanations, formulas, and flags missing/ambiguous keys', () => {
  const raw = `Q1. Which unit executes arithmetic inside a CPU?
A. Control Unit
B. ALU
C. Register File
D. ROM
Ans: B
Formula: ALU Output = Op(A, B)
Explanation: Arithmetic Logic Unit handles arithmetic & logic.
Shortcut: A = Arithmetic = ALU!

Q2. What is the capital of Mars colony Beta?
A. Olympus
B. Mariner
C. Tharsis
D. Elysium

Q3. Conflicting answer key example
(A) One
(B) Two
(C) Three
Ans: A or C`;

  const res = parseMcqMaterial(raw, PARSE_DEFAULTS);
  assert.equal(res.items.length, 3);

  assert.equal(res.items[0].answerStatus, 'verified');
  assert.equal(res.items[0].correctOptionIndex, 1);
  assert.equal(res.items[0].subject, 'computer-science');
  assert.ok(res.items[0].formulaOrStep.includes('ALU Output'));
  assert.ok(res.items[0].shortcutOrTrick.includes('ALU'));

  // Never invent missing or conflicting keys
  assert.equal(res.items[1].answerStatus, 'missing');
  assert.equal(res.items[1].correctOptionIndex, null);
  assert.equal(res.items[2].answerStatus, 'ambiguous');
  assert.equal(res.items[2].correctOptionIndex, null);
  assert.ok(res.warnings.some((w) => w.includes('manual answer verification')));
});

test('parseMcqMaterial resolves trailing Answer Key block cleanly', () => {
  const raw = `1. 15% of 200 equals what?
A) 20
B) 30
C) 40
D) 50

2. First CPU microprocessor?
A) Intel 4004
B) Ryzen
C) M1
D) ARM

Answer Key:
1. B  2. A`;

  const res = parseMcqMaterial(raw, PARSE_DEFAULTS);
  assert.equal(res.items.length, 2);
  assert.equal(res.items[0].answerStatus, 'verified');
  assert.equal(res.items[0].correctOptionIndex, 1);
  assert.equal(res.items[1].answerStatus, 'verified');
  assert.equal(res.items[1].correctOptionIndex, 0);
});

test('evaluateCountdownState produces exact deterministic second & warning states', () => {
  const timerClip = {
    startTime: 4.0,
    duration: 10.5,
    shapeStyle: {
      kind: 'countdown-ring' as const,
      fill: '#FFFFFF',
      stroke: '#2563EB',
      strokeWidth: 3,
      borderRadius: 0,
      sketchMeta: { seed: 1, timerTotalSec: 10, timerWarningSec: 3 },
    },
  };

  const sStart = evaluateCountdownState(timerClip, 4.01);
  assert.equal(sStart.remainingSec, 10);
  assert.equal(sStart.isWarning, false);
  assert.equal(sStart.isFinished, false);

  const sMid = evaluateCountdownState(timerClip, 8.2);
  assert.equal(sMid.remainingSec, 6);

  const sWarn = evaluateCountdownState(timerClip, 12.1);
  assert.equal(sWarn.remainingSec, 2);
  assert.equal(sWarn.isWarning, true);

  const sDone = evaluateCountdownState(timerClip, 14.05);
  assert.equal(sDone.remainingSec, 0);
  assert.equal(sDone.isFinished, true);
});

test('synthesizeCountdownWav and concatenateWavSegments align exact durations and offsets', async () => {
  const cd = synthesizeCountdownWav({
    durationSec: 5,
    tickEnabled: true,
    finalWarningSec: 3,
    revealChime: true,
  });
  assert.ok(Math.abs(cd.duration - 5.45) < 0.05);
  const decoded = decodePcmWavBuffer(await cd.blob.arrayBuffer());
  assert.ok(decoded && decoded.samples.length > 5 * decoded.sampleRate);

  const seg1 = encodeFloat32ToWavBlob(new Float32Array(22050).fill(0.1), 22050); // 1.0s
  const seg2 = encodeFloat32ToWavBlob(new Float32Array(11025).fill(0.1), 22050); // 0.5s
  const merged = await concatenateWavSegments([
    { blob: seg1 },
    { silenceSec: 2.0 },
    { blob: seg2 },
  ]);
  assert.equal(merged.offsetsSec[0], 0);
  assert.equal(merged.offsetsSec[1], 1);
  assert.equal(merged.offsetsSec[2], 3);
  assert.ok(Math.abs(merged.duration - 3.5) < 0.02);
});

test('MCQ themes, 6-stage layouts across aspect ratios, stage toggling, and scoring summary build cleanly', () => {
  assert.equal(MCQ_THEME_LIST.length, 6);

  const parsed = parseMcqMaterial(
    `Q1. Time = Distance / Speed formula test?
A. Speed * Time
B. Distance / Time
C. Distance / Speed
D. Speed / Distance
Ans: C
Explanation: Time = Distance divided by Speed.
Shortcut: T = D / S triangle!`,
    PARSE_DEFAULTS,
  );
  const qItem = parsed.items[0];
  const scripts = buildMcqStageScripts(qItem, 0, 2, 'en');
  assert.ok(scripts.combinedTranscript.includes('Option C'));

  const scoring = {
    enabled: true,
    pointsPerCorrect: 2,
    negativeMark: 0.5,
    showRunningBadge: true,
    includeScoreSummary: true,
  };

  for (const aspectRatio of ['16:9', '9:16', '1:1'] as const) {
    const built = buildMcqQuestionSceneAndClips({
      item: qItem,
      index: 0,
      totalQuestions: 2,
      sceneId: `sc_${aspectRatio}`,
      startTime: 0,
      aspectRatio,
      themeId: 'notebook-quiz',
      timerStyle: 'ring',
      scoring,
      language: 'en',
    });
    assert.ok(built.timerWindow && built.timerWindow.duration === 10);
    assert.ok(built.clips.some((c) => c.shapeStyle?.kind === 'mcq-option-card' && c.shapeStyle.sketchMeta?.optionState === 'correct'));
    assert.ok(built.clips.some((c) => c.shapeStyle?.kind === 'scoreboard-card'));
    assert.ok(
      built.clips.some((c) => c.shapeStyle?.kind === (aspectRatio === '16:9' ? 'countdown-ring' : 'countdown-bar')),
    );
  }

  // Disabling countdown + explanation omits those stage clips cleanly
  const trimmedQ = {
    ...qItem,
    stages: { ...qItem.stages, countdown: false, explanation: false, extraPoints: false },
  };
  const trimmedBuilt = buildMcqQuestionSceneAndClips({
    item: trimmedQ,
    index: 0,
    totalQuestions: 1,
    sceneId: 'sc_trimmed',
    startTime: 0,
    aspectRatio: '16:9',
    themeId: 'minimal-professional',
    timerStyle: 'ring',
    scoring: { ...scoring, enabled: false },
    language: 'en',
  });
  assert.equal(trimmedBuilt.timerWindow, null);
  assert.equal(trimmedBuilt.clips.some((c) => c.shapeStyle?.kind === 'countdown-ring'), false);

  const summary = buildMcqScoreSummarySceneAndClips({
    items: [qItem, qItem],
    scoring,
    aspectRatio: '16:9',
    themeId: 'competitive-exam',
    language: 'en',
    startTime: 20,
    orderIndex: 2,
  });
  assert.equal(summary.scene.layoutKind, 'mcq-score-summary');
  assert.ok(summary.clips.some((c) => c.shapeStyle?.kind === 'scoreboard-card' && c.shapeStyle.sketchMeta?.scoreSummary?.maxScore === 4));
});
