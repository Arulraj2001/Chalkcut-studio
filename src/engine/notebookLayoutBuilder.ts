import {
  ASPECT_RATIO_DIMENSIONS,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_TRACKS,
  DEFAULT_VISUAL_EFFECTS,
  type AspectRatio,
  type Clip,
  type PaperTheme,
  type Project,
  type Scene,
  type SlideLayoutKind,
} from '../types/project';
import { EDUCATIONAL_ILLUSTRATIONS, makeIllustrationClip, makeTextClip } from '../data/templates';
import { createId, recalculateSceneTimings, roundTime } from './timelineMath';
import type { ContentLanguage, GeneratedDeckPlan, GeneratedSlidePlan } from './textToSlidesEngine';

function pickFontForText(text: string, role: 'heading' | 'body', paperTheme: PaperTheme): string {
  if (/[\u0B80-\u0BFF]/.test(text)) {
    return '"Noto Sans Tamil", "DM Sans", sans-serif';
  }
  if (/[\u0900-\u097F]/.test(text)) {
    return '"Kalam", "Noto Sans Devanagari", cursive';
  }
  if (paperTheme === 'clean') {
    return role === 'heading' ? '"Plus Jakarta Sans", sans-serif' : '"DM Sans", sans-serif';
  }
  return role === 'heading'
    ? '"Caveat", "Kalam", cursive'
    : '"Patrick Hand", "Kalam", cursive';
}

function makeSketchClip(params: {
  sceneId: string;
  name: string;
  kind: NonNullable<Clip['shapeStyle']>['kind'];
  startTime: number;
  duration: number;
  x: number;
  y: number;
  width: number;
  height: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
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
    duration: roundTime(Math.max(0.4, params.duration)),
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
      fill: params.fill ?? 'transparent',
      stroke: params.stroke ?? '#0F172A',
      strokeWidth: params.strokeWidth ?? 3.5,
      borderRadius: 12,
      sketchMeta: params.sketchMeta ?? {
        seed: Math.floor(Math.random() * 90000) + 100,
        roughness: 1.7,
      },
    },
    animation: {
      preset: params.preset ?? 'draw-on',
      duration: 0.75,
      easing: 'ease-out',
    },
    effects: { ...DEFAULT_VISUAL_EFFECTS },
    keyframes: [],
    audio: { ...DEFAULT_AUDIO_SETTINGS },
  };
}

/**
 * Staggers element entry times evenly across the first ~62% of the scene duration
 * so arrows, highlights, boxes, and bullets draw progressively as the teacher speaks.
 */
export function applyStaggeredTimingToClips(
  clips: Clip[],
  sceneStartTime: number,
  sceneDuration: number,
): Clip[] {
  const safeDur = Math.max(2, sceneDuration);
  const visual = clips.filter((c) => c.type !== 'audio');
  const audio = clips.filter((c) => c.type === 'audio');
  const maxStaggerWindow = Math.min(safeDur * 0.62, Math.max(1.2, visual.length * 0.55));
  const step = visual.length > 1 ? maxStaggerWindow / (visual.length - 1) : 0;

  const staggeredVisual = visual.map((clip, idx) => {
    const offset = roundTime(Math.min(safeDur - 0.8, idx * step));
    const startTime = roundTime(sceneStartTime + offset);
    const duration = roundTime(Math.max(0.5, safeDur - offset));
    return {
      ...clip,
      startTime,
      duration,
    };
  });

  return [...staggeredVisual, ...audio];
}

export function buildClipsForSlidePlan(params: {
  slide: GeneratedSlidePlan;
  sceneId: string;
  startTime: number;
  duration: number;
  width: number;
  height: number;
  paperTheme: PaperTheme;
}): Clip[] {
  const { slide, sceneId, startTime, duration, width, height, paperTheme } = params;
  const isSpiral = paperTheme === 'spiral-lined' || paperTheme === 'spiral-dotgrid';
  const leftPad = isSpiral ? width * 0.175 : width * 0.06;
  const rightPad = width * 0.05;
  const cw = width - leftPad - rightPad;
  const cx = leftPad + cw / 2;
  const cy = height / 2;
  const scaleFactor = Math.min(width, height) / 1080;
  const fs = (n: number) => Math.max(18, Math.round(n * scaleFactor));
  const isPortrait = height > width;

  const headingFont = pickFontForText(slide.title, 'heading', paperTheme);
  const bodyFont = pickFontForText(slide.bullets.join(' '), 'body', paperTheme);
  const ill =
    EDUCATIONAL_ILLUSTRATIONS.find((i) => i.id === slide.illustrationId) ??
    EDUCATIONAL_ILLUSTRATIONS[5];
  const diagramSrc = slide.customDiagramDataUrl || ill.dataUrl;

  const clips: Clip[] = [];
  const layout = slide.layoutKind;

  if (layout === 'title') {
    clips.push(
      makeSketchClip({
        sceneId,
        name: 'Title Highlight Swath',
        kind: 'highlighter',
        startTime,
        duration,
        x: cx,
        y: cy - height * 0.02,
        width: cw * 0.72,
        height: fs(76),
        fill: '#FEF08A',
        preset: 'highlight-wipe',
      }),
      makeTextClip({
        sceneId,
        name: 'Main Title',
        text: slide.title,
        startTime,
        duration,
        x: cx,
        y: cy - height * 0.08,
        width: cw * 0.88,
        height: height * 0.24,
        fontSize: fs(88),
        fontWeight: 700,
        color: '#1D4ED8',
        fontFamily: headingFont,
        preset: 'slide-in',
      }),
      makeTextClip({
        sceneId,
        name: 'Subtitle',
        text: slide.subtitle || slide.bullets[0] || 'Visual Lesson & Revision Notes',
        startTime,
        duration,
        x: cx,
        y: cy + height * 0.11,
        width: cw * 0.8,
        height: height * 0.14,
        fontSize: fs(42),
        fontWeight: 500,
        color: '#0F172A',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
      makeSketchClip({
        sceneId,
        name: 'Study Sticky Note',
        kind: 'sticky-note',
        startTime,
        duration,
        x: leftPad + cw * 0.82,
        y: height * 0.78,
        width: cw * 0.24,
        height: height * 0.22,
        fill: '#FEF08A',
        preset: 'pop-up',
        sketchMeta: { seed: 101, tiltDeg: -4 },
      }),
      makeTextClip({
        sceneId,
        name: 'Sticky Note Text',
        text: slide.keyTakeaway || 'Watch & revise key terms!',
        startTime,
        duration,
        x: leftPad + cw * 0.82,
        y: height * 0.78,
        width: cw * 0.2,
        height: height * 0.16,
        fontSize: fs(28),
        fontWeight: 600,
        color: '#1E293B',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
    );
  } else if (layout === 'two-column-sketch' || layout === 'comparison') {
    const mid = Math.ceil(slide.bullets.length / 2);
    const leftBullets = slide.bullets.slice(0, Math.max(1, mid));
    const rightBullets = slide.bullets.slice(Math.max(1, mid));

    clips.push(
      makeTextClip({
        sceneId,
        name: 'Slide Topic Heading',
        text: slide.title,
        startTime,
        duration,
        x: cx,
        y: height * 0.11,
        width: cw * 0.9,
        height: height * 0.11,
        fontSize: fs(62),
        fontWeight: 700,
        color: '#0F172A',
        fontFamily: headingFont,
        preset: 'slide-in',
      }),
      makeSketchClip({
        sceneId,
        name: 'Header Underline',
        kind: 'sketch-underline',
        startTime,
        duration,
        x: cx,
        y: height * 0.175,
        width: cw * 0.5,
        height: 22,
        stroke: '#2563EB',
        strokeWidth: 4,
      }),
      makeSketchClip({
        sceneId,
        name: 'Left Sketch Frame',
        kind: 'sketch-box',
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.25,
        y: isPortrait ? height * 0.38 : height * 0.54,
        width: isPortrait ? cw * 0.92 : cw * 0.45,
        height: isPortrait ? height * 0.28 : height * 0.62,
        stroke: '#0F172A',
        strokeWidth: 3.5,
        sketchMeta: { seed: 202, roughness: 1.9, doubleStroke: true },
      }),
      makeTextClip({
        sceneId,
        name: 'Left Points',
        text: leftBullets.map((b, i) => `${i + 1}. ${b}`).join('\n\n'),
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.25,
        y: isPortrait ? height * 0.38 : height * 0.54,
        width: isPortrait ? cw * 0.82 : cw * 0.39,
        height: isPortrait ? height * 0.22 : height * 0.52,
        fontSize: fs(36),
        fontWeight: 500,
        color: '#1E3A8A',
        textAlign: 'left',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
      makeSketchClip({
        sceneId,
        name: 'Right Sketch Frame',
        kind: 'sketch-box',
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.75,
        y: isPortrait ? height * 0.71 : height * 0.54,
        width: isPortrait ? cw * 0.92 : cw * 0.45,
        height: isPortrait ? height * 0.28 : height * 0.62,
        stroke: '#0F172A',
        strokeWidth: 3.5,
        sketchMeta: { seed: 303, roughness: 1.9, doubleStroke: true },
      }),
    );

    if (rightBullets.length > 0) {
      clips.push(
        makeTextClip({
          sceneId,
          name: 'Right Points',
          text: rightBullets.map((b) => `• ${b}`).join('\n\n'),
          startTime,
          duration,
          x: isPortrait ? cx : leftPad + cw * 0.75,
          y: isPortrait ? height * 0.71 : height * 0.54,
          width: isPortrait ? cw * 0.82 : cw * 0.39,
          height: isPortrait ? height * 0.22 : height * 0.52,
          fontSize: fs(36),
          fontWeight: 500,
          color: '#0F172A',
          textAlign: 'left',
          fontFamily: bodyFont,
          preset: 'fade-in',
        }),
      );
    } else {
      const illClip = makeIllustrationClip({
        sceneId,
        name: 'Diagram Visual',
        dataUrl: diagramSrc,
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.75,
        y: isPortrait ? height * 0.71 : height * 0.52,
        width: cw * 0.32,
        height: height * 0.36,
        preset: 'zoom',
      });
      illClip.effects.frameDecoration = 'paperclip';
      clips.push(illClip);
    }

    if (!isPortrait) {
      clips.push(
        makeSketchClip({
          sceneId,
          name: 'Connector Arrow',
          kind: 'sketch-arrow',
          startTime,
          duration,
          x: cx,
          y: height * 0.52,
          width: cw * 0.08,
          height: 60,
          stroke: '#DC2626',
          strokeWidth: 4,
          sketchMeta: { seed: 404, arrowDirection: 'right' },
        }),
      );
    }
  } else if (layout === 'mind-map' || layout === 'steps') {
    const pts = slide.bullets.slice(0, 3);
    clips.push(
      makeTextClip({
        sceneId,
        name: 'Mind-Map Title',
        text: slide.title,
        startTime,
        duration,
        x: cx,
        y: height * 0.11,
        width: cw * 0.9,
        height: height * 0.11,
        fontSize: fs(60),
        fontWeight: 700,
        color: '#0F172A',
        fontFamily: headingFont,
        preset: 'slide-in',
      }),
      makeSketchClip({
        sceneId,
        name: 'Central Concept Box',
        kind: 'sketch-box',
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.24,
        y: isPortrait ? height * 0.28 : height * 0.46,
        width: isPortrait ? cw * 0.72 : cw * 0.34,
        height: height * 0.18,
        stroke: '#0F172A',
        strokeWidth: 4,
        sketchMeta: { seed: 505, doubleStroke: true },
      }),
      makeTextClip({
        sceneId,
        name: 'Central Concept Label',
        text: slide.highlightTerm || slide.title,
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.24,
        y: isPortrait ? height * 0.28 : height * 0.46,
        width: isPortrait ? cw * 0.64 : cw * 0.3,
        height: height * 0.14,
        fontSize: fs(42),
        fontWeight: 700,
        color: '#0F172A',
        fontFamily: headingFont,
        preset: 'pop-up',
      }),
    );

    pts.forEach((pt, idx) => {
      const rowY = isPortrait ? height * (0.45 + idx * 0.12) : height * (0.28 + idx * 0.17);
      const targetX = isPortrait ? cx : leftPad + cw * 0.72;
      if (!isPortrait) {
        clips.push(
          makeSketchClip({
            sceneId,
            name: `Branch Arrow ${idx + 1}`,
            kind: 'sketch-arrow',
            startTime,
            duration,
            x: leftPad + cw * 0.47,
            y: rowY,
            width: cw * 0.1,
            height: 44,
            stroke: '#DC2626',
            strokeWidth: 4,
            sketchMeta: { seed: 600 + idx, arrowDirection: 'right' },
          }),
        );
      }
      if (idx === 0) {
        clips.push(
          makeSketchClip({
            sceneId,
            name: 'Point 1 Highlighter',
            kind: 'highlighter',
            startTime,
            duration,
            x: targetX,
            y: rowY,
            width: cw * 0.42,
            height: fs(48),
            fill: '#FEF08A',
            preset: 'highlight-wipe',
          }),
        );
      }
      clips.push(
        makeTextClip({
          sceneId,
          name: `Branch Point ${idx + 1}`,
          text: `${idx + 1}. ${pt}`,
          startTime,
          duration,
          x: targetX,
          y: rowY,
          width: isPortrait ? cw * 0.86 : cw * 0.42,
          height: height * 0.13,
          fontSize: fs(34),
          fontWeight: 600,
          color: '#1E3A8A',
          textAlign: 'left',
          fontFamily: bodyFont,
          preset: 'fade-in',
        }),
      );
    });

    clips.push(
      makeSketchClip({
        sceneId,
        name: 'Takeaway Callout Box',
        kind: 'sketch-box',
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.64,
        y: height * 0.82,
        width: isPortrait ? cw * 0.88 : cw * 0.56,
        height: height * 0.16,
        stroke: '#16A34A',
        strokeWidth: 4,
        sketchMeta: { seed: 699, doubleStroke: true },
      }),
      makeTextClip({
        sceneId,
        name: 'Takeaway Text',
        text: `✓ ${slide.keyTakeaway || slide.bullets[slide.bullets.length - 1] || slide.title}`,
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.64,
        y: height * 0.82,
        width: isPortrait ? cw * 0.82 : cw * 0.5,
        height: height * 0.12,
        fontSize: fs(33),
        fontWeight: 700,
        color: '#14532D',
        textAlign: 'left',
        fontFamily: bodyFont,
        preset: 'slide-in',
      }),
    );
  } else if (layout === 'sketch-table') {
    const rows =
      slide.tableRows && slide.tableRows.length >= 2
        ? slide.tableRows
        : [
            ['Topic', 'Key Update'],
            ...slide.bullets.slice(0, 3).map((b, i) => [`Point ${i + 1}`, b]),
          ];
    clips.push(
      makeTextClip({
        sceneId,
        name: 'Table Header',
        text: slide.title,
        startTime,
        duration,
        x: cx,
        y: height * 0.12,
        width: cw * 0.9,
        height: height * 0.11,
        fontSize: fs(60),
        fontWeight: 700,
        color: '#0F172A',
        fontFamily: headingFont,
        preset: 'slide-in',
      }),
      makeSketchClip({
        sceneId,
        name: 'Notebook Sketch Table',
        kind: 'sketch-table',
        startTime,
        duration,
        x: cx,
        y: height * 0.54,
        width: cw * 0.92,
        height: height * 0.66,
        stroke: '#1D4ED8',
        strokeWidth: 3.5,
        sketchMeta: {
          seed: 707,
          tableRows: rows,
          tableHeaderColor: '#1D4ED8',
        },
      }),
    );
  } else if (layout === 'quiz-circle' || layout === 'quiz') {
    const opts =
      slide.quizOptions && slide.quizOptions.length >= 2
        ? slide.quizOptions.slice(0, 4)
        : slide.bullets.slice(0, 3);
    const correctIdx = Math.min(opts.length - 1, Math.max(0, slide.correctOptionIndex ?? 0));
    const questionText = slide.quizQuestion || slide.title;
    const optionYs = opts.map((_, i) => height * (0.44 + i * 0.12));

    clips.push(
      makeTextClip({
        sceneId,
        name: 'Quiz Topic',
        text: slide.title,
        startTime,
        duration,
        x: cx,
        y: height * 0.11,
        width: cw * 0.9,
        height: height * 0.1,
        fontSize: fs(50),
        fontWeight: 700,
        color: '#0F172A',
        fontFamily: headingFont,
        preset: 'fade-in',
      }),
      makeTextClip({
        sceneId,
        name: 'Quiz Prompt',
        text: questionText,
        startTime,
        duration,
        x: cx,
        y: height * 0.25,
        width: cw * 0.88,
        height: height * 0.14,
        fontSize: fs(46),
        fontWeight: 700,
        color: '#1D4ED8',
        fontFamily: bodyFont,
        preset: 'slide-in',
      }),
    );

    opts.forEach((opt, i) => {
      clips.push(
        makeTextClip({
          sceneId,
          name: `Quiz Option ${i + 1}`,
          text: `${i + 1}. ${opt}`,
          startTime,
          duration,
          x: cx,
          y: optionYs[i],
          width: cw * 0.74,
          height: height * 0.09,
          fontSize: fs(38),
          fontWeight: i === correctIdx ? 700 : 500,
          color: '#0F172A',
          fontFamily: bodyFont,
          preset: 'fade-in',
        }),
      );
    });

    clips.push(
      makeSketchClip({
        sceneId,
        name: 'Correct Answer Red Circle',
        kind: 'sketch-circle',
        startTime,
        duration,
        x: cx,
        y: optionYs[correctIdx],
        width: cw * 0.56,
        height: height * 0.11,
        stroke: '#DC2626',
        strokeWidth: 5,
        trackId: 'V4',
        sketchMeta: { seed: 808, roughness: 2.1 },
      }),
      makeSketchClip({
        sceneId,
        name: 'Answer Stamp',
        kind: 'stamp',
        startTime,
        duration,
        x: leftPad + cw * 0.8,
        y: height * 0.8,
        width: cw * 0.26,
        height: height * 0.13,
        stroke: '#15803D',
        trackId: 'V4',
        preset: 'pop-up',
        sketchMeta: { seed: 809, stampText: 'CORRECT!', tiltDeg: -12 },
      }),
    );
  } else if (layout === 'sticky-recap' || layout === 'summary') {
    clips.push(
      makeTextClip({
        sceneId,
        name: 'Recap Heading',
        text: slide.title,
        startTime,
        duration,
        x: cx,
        y: height * 0.13,
        width: cw * 0.88,
        height: height * 0.11,
        fontSize: fs(64),
        fontWeight: 700,
        color: '#1D4ED8',
        fontFamily: headingFont,
        preset: 'slide-in',
      }),
      makeSketchClip({
        sceneId,
        name: 'Recap Sticky Banner',
        kind: 'sticky-note',
        startTime,
        duration,
        x: cx,
        y: height * 0.52,
        width: cw * 0.84,
        height: height * 0.5,
        fill: '#FEF08A',
        preset: 'pop-up',
        sketchMeta: { seed: 909, tiltDeg: -1 },
      }),
      makeTextClip({
        sceneId,
        name: 'Recap Checklist',
        text: slide.bullets.map((b) => `✓  ${b}`).join('\n\n'),
        startTime,
        duration,
        x: cx,
        y: height * 0.52,
        width: cw * 0.74,
        height: height * 0.42,
        fontSize: fs(36),
        fontWeight: 600,
        color: '#0F172A',
        textAlign: 'left',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
    );
  } else {
    // 'explanation' | 'definition' default: study notebook spread with taped illustration + curved arrow + callout
    const illClip = makeIllustrationClip({
      sceneId,
      name: 'Topic Illustration',
      dataUrl: diagramSrc,
      startTime,
      duration,
      x: isPortrait ? cx : leftPad + cw * 0.76,
      y: isPortrait ? height * 0.34 : height * 0.48,
      width: isPortrait ? cw * 0.48 : cw * 0.36,
      height: isPortrait ? height * 0.24 : height * 0.46,
      preset: 'zoom',
    });
    illClip.effects.frameDecoration = 'taped';

    clips.push(
      makeTextClip({
        sceneId,
        name: 'Explanation Title',
        text: slide.title,
        startTime,
        duration,
        x: cx,
        y: height * 0.11,
        width: cw * 0.9,
        height: height * 0.11,
        fontSize: fs(62),
        fontWeight: 700,
        color: '#0F172A',
        fontFamily: headingFont,
        preset: 'slide-in',
      }),
      makeSketchClip({
        sceneId,
        name: 'Topic Underline',
        kind: 'sketch-underline',
        startTime,
        duration,
        x: cx,
        y: height * 0.175,
        width: cw * 0.46,
        height: 22,
        stroke: '#2563EB',
        strokeWidth: 4,
      }),
      illClip,
      makeSketchClip({
        sceneId,
        name: 'Highlight Behind Key Point',
        kind: 'highlighter',
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.29,
        y: isPortrait ? height * 0.55 : height * 0.35,
        width: isPortrait ? cw * 0.76 : cw * 0.46,
        height: fs(52),
        fill: '#FEF08A',
        preset: 'highlight-wipe',
      }),
      makeTextClip({
        sceneId,
        name: 'Explanation Points',
        text: slide.bullets.map((b) => `• ${b}`).join('\n\n'),
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.29,
        y: isPortrait ? height * 0.65 : height * 0.49,
        width: isPortrait ? cw * 0.84 : cw * 0.48,
        height: isPortrait ? height * 0.3 : height * 0.46,
        fontSize: fs(36),
        fontWeight: 500,
        color: '#0F172A',
        textAlign: 'left',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
    );

    if (!isPortrait) {
      clips.push(
        makeSketchClip({
          sceneId,
          name: 'Curved Callout Arrow',
          kind: 'sketch-arrow',
          startTime,
          duration,
          x: leftPad + cw * 0.56,
          y: height * 0.48,
          width: cw * 0.08,
          height: 70,
          stroke: '#DC2626',
          strokeWidth: 4,
          sketchMeta: { seed: 414, arrowDirection: 'curved-right' },
        }),
      );
    }

    if (slide.warningNote || slide.keyTakeaway) {
      const isWarn = Boolean(slide.warningNote);
      clips.push(
        makeSketchClip({
          sceneId,
          name: isWarn ? 'Warning Callout Box' : 'Note Callout Box',
          kind: isWarn ? 'sketch-box' : 'sticky-note',
          startTime,
          duration,
          x: isPortrait ? cx : leftPad + cw * 0.38,
          y: height * 0.85,
          width: isPortrait ? cw * 0.86 : cw * 0.64,
          height: height * 0.13,
          fill: isWarn ? 'transparent' : '#FBCFE8',
          stroke: isWarn ? '#DC2626' : '#DB2777',
          strokeWidth: 3.5,
          sketchMeta: { seed: 515, doubleStroke: isWarn, tiltDeg: isWarn ? 0 : -1.5 },
        }),
        makeTextClip({
          sceneId,
          name: 'Bottom Note Text',
          text: slide.warningNote || slide.keyTakeaway || '',
          startTime,
          duration,
          x: isPortrait ? cx : leftPad + cw * 0.38,
          y: height * 0.85,
          width: isPortrait ? cw * 0.78 : cw * 0.58,
          height: height * 0.09,
          fontSize: fs(29),
          fontWeight: 700,
          color: isWarn ? '#991B1B' : '#1E293B',
          textAlign: 'left',
          fontFamily: bodyFont,
          preset: 'fade-in',
        }),
      );
    }
  }

  return applyStaggeredTimingToClips(clips, startTime, duration);
}

export function buildProjectFromDeckPlan(params: {
  plan: GeneratedDeckPlan;
  aspectRatio: AspectRatio;
  fps: number;
  language: ContentLanguage;
  interSlidePauseSec: number;
}): Project {
  const { plan, aspectRatio, fps, language, interSlidePauseSec } = params;
  const dims = ASPECT_RATIO_DIMENSIONS[aspectRatio];
  const now = Date.now();

  const scenes: Scene[] = [];
  const allClips: Clip[] = [];
  let cursor = 0;

  plan.slides.forEach((slide, idx) => {
    const sceneId = createId('scene');
    const duration = roundTime(Math.max(3, slide.estimatedSeconds + interSlidePauseSec));
    const scene: Scene = {
      id: sceneId,
      title: slide.title,
      order: idx,
      startTime: roundTime(cursor),
      duration,
      backgroundColor: plan.paperTheme === 'clean' ? '#FFFFFF' : '#FAF6EB',
      backgroundAccent: '#2563EB',
      transitionIn: {
        type: idx === 0 ? 'none' : idx % 3 === 0 ? 'slide' : 'crossfade',
        duration: idx === 0 ? 0 : 0.45,
      },
      paperTheme: plan.paperTheme,
      marginNote: slide.marginNote,
      layoutKind: slide.layoutKind,
      narrationScript: slide.narrationScript,
      narrationPauseAfter: interSlidePauseSec,
      notes: slide.narrationScript,
    };

    const sceneClips = buildClipsForSlidePlan({
      slide,
      sceneId,
      startTime: scene.startTime,
      duration: scene.duration,
      width: dims.width,
      height: dims.height,
      paperTheme: plan.paperTheme,
    });

    scenes.push(scene);
    allClips.push(...sceneClips);
    cursor += duration;
  });

  return {
    id: createId('proj'),
    schemaVersion: 1,
    name: plan.deckTitle,
    description: plan.description,
    createdAt: now,
    updatedAt: now,
    settings: {
      width: dims.width,
      height: dims.height,
      fps: fps || 30,
      aspectRatio,
      backgroundColor: plan.paperTheme === 'clean' ? '#FFFFFF' : '#FAF6EB',
      defaultExportResolution: '1080p',
      defaultLanguage: language,
    },
    scenes: recalculateSceneTimings(scenes),
    tracks: DEFAULT_TRACKS.map((t) => ({ ...t })),
    clips: allClips,
    assetIds: [],
  };
}

/**
 * Allows changing a slide's notebook layout inside Simple Scene Mode while preserving
 * the slide's text content, illustration, and A1 narration audio clip.
 */
export function relayoutSceneClips(params: {
  scene: Scene;
  sceneClips: Clip[];
  targetLayout: SlideLayoutKind;
  width: number;
  height: number;
}): Clip[] {
  const { scene, sceneClips, targetLayout, width, height } = params;
  const audioClips = sceneClips.filter((c) => c.type === 'audio');
  const textClips = sceneClips.filter((c) => c.type === 'text');
  const imageClip = sceneClips.find((c) => c.type === 'image');
  const tableClip = sceneClips.find((c) => c.shapeStyle?.kind === 'sketch-table');
  const existingTableRows = tableClip?.shapeStyle?.sketchMeta?.tableRows;

  const titleClip = textClips[0];
  const noteClipNames = new Set(['Bottom Note Text', 'Sticky Note Text', 'Takeaway Text']);
  const bodyClips = textClips.slice(1).filter((c) => !noteClipNames.has(c.name));
  const noteClip = textClips.find((c) => noteClipNames.has(c.name));

  let extractedLines = bodyClips
    .flatMap((c) => (c.textStyle?.text ?? '').split(/\n+/))
    .map((l) => l.replace(/^[•✓\d.)\s]+/, '').trim())
    .filter(Boolean);

  if (extractedLines.length === 0 && existingTableRows && existingTableRows.length > 1) {
    extractedLines = existingTableRows
      .slice(1)
      .map((r) => r.filter(Boolean).join(': '))
      .filter(Boolean);
  }

  const syntheticSlide: GeneratedSlidePlan = {
    id: scene.id,
    title: titleClip?.textStyle?.text || scene.title,
    layoutKind: targetLayout,
    bullets: extractedLines.length > 0 ? extractedLines.slice(0, 4) : [scene.title],
    marginNote: scene.marginNote,
    tableRows: existingTableRows,
    keyTakeaway: noteClip?.textStyle?.text?.replace(/^✓\s*/, '').trim(),
    customDiagramDataUrl: imageClip?.inlineSourceUrl,
    narrationScript: scene.narrationScript || scene.notes || scene.title,
    estimatedSeconds: scene.duration,
  };

  const rebuiltVisuals = buildClipsForSlidePlan({
    slide: syntheticSlide,
    sceneId: scene.id,
    startTime: scene.startTime,
    duration: scene.duration,
    width,
    height,
    paperTheme: scene.paperTheme ?? 'spiral-dotgrid',
  });

  return [...rebuiltVisuals, ...audioClips];
}
