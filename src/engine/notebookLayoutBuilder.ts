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
  type SubjectDomain,
} from '../types/project';
import { EDUCATIONAL_ILLUSTRATIONS, makeIllustrationClip, makeTextClip } from '../data/templates';
import { createId, recalculateSceneTimings, roundTime } from './timelineMath';
import {
  extractChartDataFromText,
  extractComparisonPairs,
  extractFormulaParts,
  extractSentenceBreakdown,
  extractTimelineEvents,
  SUBJECT_PALETTES,
} from './subjectClassifier';
import { buildDataChartSvgUrl } from './chartSvgBuilder';
import { buildDomainDiagramDataUrl, selectDomainDiagramForSlide } from './diagramGenerators';
import type { ContentLanguage, GeneratedDeckPlan, GeneratedSlidePlan } from './textToSlidesEngine';

function fitFontSize(basePx: number, text: string, comfortableChars: number, minPx = 22): number {
  const safeMin = basePx >= 24 ? Math.max(22, minPx) : minPx;
  const len = text.trim().length;
  if (len <= comfortableChars) return basePx;
  const ratio = Math.max(0.66, Math.sqrt(comfortableChars / len));
  return Math.max(safeMin, Math.round(basePx * ratio));
}

function extractShortcutKeys(text: string): string[] {
  const matches = text.match(
    /\b(?:Ctrl|Alt|Shift|Win|Cmd|Esc|Tab|Enter|Backspace|Delete|Del|Space|Home|End|PgUp|PgDn|F[1-9]|F1[0-2])(?:\s*\+\s*[A-Za-z0-9+\-]+)+\b/gi,
  );
  if (!matches || matches.length === 0) return [];
  const first = matches[0];
  return first
    .split(/\s*\+\s*/)
    .map((k) => k.trim().toUpperCase())
    .filter(Boolean)
    .slice(0, 4);
}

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
 * Anchors visual clips to semantic narration beats:
 *  - Base titles, headers, structural card frames, and title swaths appear at 0.00s (no blank dead frames).
 *  - Core body points, nodes, arrows, and diagrams step smoothly across 0.25s .. ~55% of scene duration.
 *  - Reveal elements (Quiz circle, Stamp, Answer pill, Takeaway/Warning bar) trigger around 62–72% of duration.
 */
export function applyStaggeredTimingToClips(
  clips: Clip[],
  sceneStartTime: number,
  sceneDuration: number,
): Clip[] {
  const safeDur = Math.max(2, sceneDuration);
  const visual = clips.filter((c) => c.type !== 'audio');
  const audio = clips.filter((c) => c.type === 'audio');

  const isImmediate = (clip: Clip) =>
    clip.name.includes('Title') ||
    clip.name.includes('Heading') ||
    clip.name.includes('Header') ||
    clip.name.includes('Underline') ||
    clip.name.includes('Subtitle') ||
    clip.name.includes('Subject Badge') ||
    clip.name.includes('Quiz Topic') ||
    clip.name.includes('Quiz Prompt') ||
    clip.name.includes('Timeline Axis') ||
    clip.name.includes('Base Axis') ||
    clip.name.includes('Notebook Sketch Table') ||
    clip.name.includes('Problem Banner') ||
    clip.name.endsWith('Frame');

  const isReveal = (clip: Clip) =>
    clip.name.includes('Answer') ||
    clip.name.includes('Stamp') ||
    clip.name.includes('Reveal') ||
    clip.name.includes('Correct Answer');

  const isCallout = (clip: Clip) =>
    clip.name.includes('Warning') ||
    clip.name.includes('Takeaway') ||
    clip.name.includes('Note Callout') ||
    clip.name.includes('Bottom Note') ||
    clip.name.includes('Callout Banner');

  // Group paired elements (e.g. Step 1 Card + Step 1 Text, Tile 2 + Point 2, Sticky Note + Text)
  // so boxes never appear empty while waiting for their own text!
  const bodyClips = visual.filter((c) => !isImmediate(c) && !isReveal(c) && !isCallout(c));
  const groupKeys: string[] = [];
  const clipGroupKey = new Map<string, string>();
  const extractPairKey = (c: Clip): string => {
    if (c.name.startsWith('Study Sticky') || c.name.startsWith('Sticky Note')) return 'pair_sticky';
    if (c.name.startsWith('Welcome Greeting')) return 'pair_welcome';
    const ctaMatch = c.name.match(/^Outro\s+CTA\s+(\d+)/i);
    if (ctaMatch) return `pair_cta_${ctaMatch[1]}`;
    const m = c.name.match(/^(Step\s+\d+|Recap\s+\w+\s+\d+|Comparison\s+\w+|Definition|Example|Formula\s+Variables|Shortcut\s+Note|Clues|Puzzle|Milestone\s+\d+|Solution\s+Steps|Grammar)/i);
    if (m) return `pair_${m[1].toLowerCase().replace(/\s+/g, '_').replace(/tiles?|cards?|points?|text|details?|body|list|banner|deduction/g, '')}`;
    if (c.name === 'Insight Card' || c.name === 'Chart Takeaways') return 'pair_insight';
    if (c.name === 'Mechanism Card' || c.name === 'Diagram Points') return 'pair_mechanism';
    return c.id;
  };
  for (const c of bodyClips) {
    const key = extractPairKey(c);
    clipGroupKey.set(c.id, key);
    if (!groupKeys.includes(key)) groupKeys.push(key);
  }
  const bodyWindow = Math.min(2.4, safeDur * 0.32, Math.max(0.45, groupKeys.length * 0.35));
  const bodyStep = groupKeys.length > 1 ? bodyWindow / (groupKeys.length - 1) : 0;
  const groupIndexMap = new Map(groupKeys.map((k, idx) => [k, idx]));

  const staggeredVisual = visual.map((clip) => {
    let offset = 0;
    if (isImmediate(clip)) {
      offset = 0;
    } else if (isReveal(clip)) {
      offset = roundTime(Math.max(1.1, Math.min(safeDur - 1.0, safeDur * 0.62)));
    } else if (isCallout(clip)) {
      offset = roundTime(Math.max(0.65, Math.min(safeDur - 0.85, Math.min(2.6, safeDur * 0.42))));
    } else {
      const idx = groupIndexMap.get(clipGroupKey.get(clip.id) ?? clip.id) ?? 0;
      offset = roundTime(Math.min(safeDur - 0.85, 0.2 + idx * bodyStep));
    }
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

function addSubjectHeader(params: {
  clips: Clip[];
  sceneId: string;
  title: string;
  subject: SubjectDomain;
  startTime: number;
  duration: number;
  cx: number;
  leftPad: number;
  cw: number;
  height: number;
  headingFont: string;
  fs: (n: number) => number;
}) {
  const { clips, sceneId, title, subject, startTime, duration, cx, leftPad, cw, height, headingFont, fs } = params;
  const pal = SUBJECT_PALETTES[subject] ?? SUBJECT_PALETTES['general-awareness'];
  const titleSize = fitFontSize(fs(58), title, 38, fs(34));

  clips.push(
    makeSketchClip({
      sceneId,
      name: 'Subject Badge',
      kind: 'badge-pill',
      startTime,
      duration,
      x: leftPad + Math.min(cw * 0.16, fs(160)),
      y: height * 0.052,
      width: Math.min(cw * 0.34, Math.max(fs(190), pal.label.length * fs(13))),
      height: fs(34),
      fill: pal.badgeBg,
      stroke: pal.badgeText,
      strokeWidth: 2,
      preset: 'fade-in',
      sketchMeta: { seed: 12, badgeText: pal.label },
    }),
    makeTextClip({
      sceneId,
      name: 'Slide Topic Heading',
      text: title,
      startTime,
      duration,
      x: cx,
      y: height * 0.118,
      width: cw * 0.92,
      height: height * 0.105,
      fontSize: titleSize,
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
      y: height * 0.178,
      width: cw * 0.48,
      height: 20,
      stroke: pal.primary,
      strokeWidth: 4,
    }),
  );
}

function addBottomBanner(params: {
  clips: Clip[];
  sceneId: string;
  warningNote?: string;
  keyTakeaway?: string;
  startTime: number;
  duration: number;
  cx: number;
  cw: number;
  height: number;
  bodyFont: string;
  fs: (n: number) => number;
  y?: number;
}) {
  const { clips, sceneId, warningNote, keyTakeaway, startTime, duration, cx, cw, height, bodyFont, fs } = params;
  const text = (warningNote || keyTakeaway || '').trim();
  if (!text) return;
  const isWarn = Boolean(warningNote);
  const y = params.y ?? height * 0.875;

  clips.push(
    makeSketchClip({
      sceneId,
      name: isWarn ? 'Warning Callout Box' : 'Takeaway Callout Box',
      kind: 'callout-banner',
      startTime,
      duration,
      x: cx,
      y,
      width: cw * 0.9,
      height: height * 0.115,
      stroke: isWarn ? '#DC2626' : '#16A34A',
      preset: 'slide-in',
      sketchMeta: {
        seed: 518,
        cardVariant: isWarn ? 'warning' : 'correct',
        cardTitle: isWarn ? 'WATCH OUT / TRAP' : 'KEY TAKEAWAY',
      },
    }),
    makeTextClip({
      sceneId,
      name: isWarn ? 'Warning Note Text' : 'Takeaway Note Text',
      text,
      startTime,
      duration,
      x: cx + cw * 0.01,
      y: y + height * 0.008,
      width: cw * 0.84,
      height: height * 0.085,
      fontSize: fitFontSize(fs(28), text, 85, fs(21)),
      fontWeight: 700,
      color: isWarn ? '#991B1B' : '#14532D',
      textAlign: 'left',
      fontFamily: bodyFont,
      preset: 'fade-in',
    }),
  );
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

  const domain: SubjectDomain = slide.subject ?? 'general-awareness';
  const pal = SUBJECT_PALETTES[domain] ?? SUBJECT_PALETTES['general-awareness'];

  const headingFont = pickFontForText(slide.title, 'heading', paperTheme);
  const bodyFont = pickFontForText(slide.bullets.join(' '), 'body', paperTheme);
  const ill =
    EDUCATIONAL_ILLUSTRATIONS.find((i) => i.id === slide.illustrationId) ??
    EDUCATIONAL_ILLUSTRATIONS[5];
  const diagramSrc = slide.customDiagramDataUrl || slide.diagramUrl || ill.dataUrl;

  const clips: Clip[] = [];
  const layout = slide.layoutKind;

  if (layout === 'title') {
    clips.push(
      makeSketchClip({
        sceneId,
        name: 'Subject Badge',
        kind: 'badge-pill',
        startTime,
        duration,
        x: cx,
        y: cy - height * 0.22,
        width: Math.min(cw * 0.44, Math.max(fs(240), pal.label.length * fs(15))),
        height: fs(42),
        fill: pal.badgeBg,
        stroke: pal.badgeText,
        strokeWidth: 2.5,
        preset: 'pop-up',
        sketchMeta: { seed: 100, badgeText: pal.label },
      }),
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
        fill: pal.highlight,
        preset: 'highlight-wipe',
      }),
      makeTextClip({
        sceneId,
        name: 'Main Title',
        text: slide.title,
        startTime,
        duration,
        x: cx,
        y: cy - height * 0.06,
        width: cw * 0.88,
        height: height * 0.24,
        fontSize: fitFontSize(fs(84), slide.title, 34, fs(48)),
        fontWeight: 700,
        color: pal.primary,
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
        y: cy + height * 0.14,
        width: cw * 0.8,
        height: height * 0.14,
        fontSize: fitFontSize(fs(38), slide.subtitle || slide.bullets[0] || '', 70, fs(24)),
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
        y: height * 0.8,
        width: cw * 0.25,
        height: height * 0.21,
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
        y: height * 0.8,
        width: cw * 0.21,
        height: height * 0.16,
        fontSize: fitFontSize(fs(26), slide.keyTakeaway || '', 45, fs(18)),
        fontWeight: 600,
        color: '#1E293B',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
      makeSketchClip({
        sceneId,
        name: 'Welcome Greeting Pill',
        kind: 'cta-pill',
        startTime,
        duration,
        x: leftPad + cw * 0.28,
        y: height * 0.81,
        width: Math.min(cw * 0.48, fs(520)),
        height: fs(56),
        fill: '#EEF2FF',
        stroke: pal.primary,
        strokeWidth: 2.5,
        trackId: 'V4',
        preset: 'pop-up',
        sketchMeta: {
          seed: 102,
          ctaKind: 'welcome',
          badgeText:
            slide.welcomeGreeting ||
            (slide.channelName ? `WELCOME TO ${slide.channelName.toUpperCase()}!` : 'WELCOME TO THIS LESSON!'),
        },
      }),
    );
  } else if (layout === 'definition') {
    addSubjectHeader({ clips, sceneId, title: slide.title, subject: domain, startTime, duration, cx, leftPad, cw, height, headingFont, fs });
    const defText = slide.bullets[0] || slide.title;
    const exampleText = slide.bullets.slice(1, 3).join('\n• ') || slide.keyTakeaway || '';
    const centerY = !exampleText && !isPortrait ? height * 0.50 : isPortrait ? height * 0.52 : height * 0.43;
    const cardY = !exampleText && !isPortrait ? height * 0.50 : isPortrait ? height * 0.31 : height * 0.43;
    const cardH = !exampleText && !isPortrait ? height * 0.44 : isPortrait ? height * 0.2 : height * 0.36;
    const illClip = makeIllustrationClip({
      sceneId,
      name: 'Definition Visual',
      dataUrl: diagramSrc,
      startTime,
      duration,
      x: isPortrait ? cx : leftPad + cw * 0.78,
      y: centerY,
      width: isPortrait ? cw * 0.44 : cw * 0.34,
      height: cardH,
      preset: 'zoom',
    });
    illClip.effects.frameDecoration = 'taped';

    clips.push(
      makeSketchClip({
        sceneId,
        name: 'Definition Card',
        kind: 'concept-card',
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.3,
        y: cardY,
        width: isPortrait ? cw * 0.9 : cw * 0.56,
        height: cardH,
        fill: pal.cardTint,
        stroke: pal.primary,
        preset: 'fade-in',
        sketchMeta: {
          seed: 211,
          accentColor: pal.primary,
          cardTitle: slide.highlightTerm ? `CORE TERM: ${slide.highlightTerm}` : 'CORE DEFINITION',
        },
      }),
      makeTextClip({
        sceneId,
        name: 'Definition Body',
        text: defText,
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.3,
        y: cardY + height * 0.025,
        width: isPortrait ? cw * 0.82 : cw * 0.5,
        height: isPortrait ? height * 0.14 : cardH * 0.72,
        fontSize: fitFontSize(fs(34), defText, 95, fs(23)),
        fontWeight: 600,
        color: '#0F172A',
        textAlign: 'left',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
      illClip,
    );

    if (exampleText) {
      const hasBottomBanner = Boolean(slide.warningNote || slide.keyTakeaway);
      clips.push(
        makeSketchClip({
          sceneId,
          name: 'Example Card',
          kind: 'concept-card',
          startTime,
          duration,
          x: hasBottomBanner && !isPortrait ? leftPad + cw * 0.26 : cx,
          y: isPortrait ? height * 0.72 : height * 0.74,
          width: hasBottomBanner && !isPortrait ? cw * 0.47 : cw * 0.9,
          height: height * 0.17,
          fill: '#FFFFFF',
          stroke: pal.secondary,
          preset: 'slide-in',
          sketchMeta: { seed: 212, accentColor: pal.secondary, cardTitle: 'KEY EXAMPLE & USAGE' },
        }),
        makeTextClip({
          sceneId,
          name: 'Example Details',
          text: exampleText.startsWith('•') ? exampleText : `• ${exampleText}`,
          startTime,
          duration,
          x: hasBottomBanner && !isPortrait ? leftPad + cw * 0.26 : cx,
          y: (isPortrait ? height * 0.72 : height * 0.74) + height * 0.022,
          width: hasBottomBanner && !isPortrait ? cw * 0.42 : cw * 0.82,
          height: height * 0.11,
          fontSize: fitFontSize(fs(28), exampleText, 85, fs(20)),
          fontWeight: 500,
          color: '#1E293B',
          textAlign: 'left',
          fontFamily: bodyFont,
          preset: 'fade-in',
        }),
      );
      if (hasBottomBanner) {
        const isWarn = Boolean(slide.warningNote);
        const noteStr = slide.warningNote || slide.keyTakeaway || '';
        clips.push(
          makeSketchClip({
            sceneId,
            name: isWarn ? 'Warning Callout Box' : 'Takeaway Callout Box',
            kind: 'callout-banner',
            startTime,
            duration,
            x: isPortrait ? cx : leftPad + cw * 0.74,
            y: isPortrait ? height * 0.88 : height * 0.74,
            width: isPortrait ? cw * 0.9 : cw * 0.44,
            height: isPortrait ? height * 0.11 : height * 0.17,
            stroke: isWarn ? '#DC2626' : '#16A34A',
            preset: 'slide-in',
            sketchMeta: {
              seed: 213,
              cardVariant: isWarn ? 'warning' : 'shortcut',
              cardTitle: isWarn ? 'COMMON MISTAKE' : 'EXAM HOOK',
            },
          }),
          makeTextClip({
            sceneId,
            name: isWarn ? 'Warning Note Text' : 'Takeaway Note Text',
            text: noteStr,
            startTime,
            duration,
            x: isPortrait ? cx : leftPad + cw * 0.74,
            y: (isPortrait ? height * 0.88 : height * 0.74) + height * 0.015,
            width: isPortrait ? cw * 0.82 : cw * 0.38,
            height: height * 0.11,
            fontSize: fitFontSize(fs(27), noteStr, 65, fs(19)),
            fontWeight: 700,
            color: isWarn ? '#991B1B' : '#78350F',
            textAlign: 'left',
            fontFamily: bodyFont,
            preset: 'fade-in',
          }),
        );
      }
    }
  } else if (layout === 'steps-flow' || layout === 'steps') {
    addSubjectHeader({ clips, sceneId, title: slide.title, subject: domain, startTime, duration, cx, leftPad, cw, height, headingFont, fs });
    const steps = slide.bullets.slice(0, 4);
    const n = Math.max(1, steps.length);
    const keycaps = extractShortcutKeys(`${slide.title} ${steps.join(' ')}`);
    const hasBottom = Boolean(slide.warningNote || slide.keyTakeaway || keycaps.length > 0);
    const rowY = hasBottom ? height * 0.47 : height * 0.52;
    const cardH = hasBottom ? height * 0.44 : height * 0.54;

    if (isPortrait) {
      const stepH = Math.min(height * 0.145, (height * 0.62) / n);
      steps.forEach((step, idx) => {
        const y = height * 0.26 + idx * (stepH + height * 0.025);
        const accent = idx % 2 === 0 ? pal.primary : pal.secondary;
        clips.push(
          makeSketchClip({
            sceneId,
            name: `Step ${idx + 1} Card`,
            kind: 'concept-card',
            startTime,
            duration,
            x: cx,
            y,
            width: cw * 0.9,
            height: stepH,
            fill: idx % 2 === 0 ? '#FFFFFF' : pal.cardTint,
            stroke: accent,
            preset: 'pop-up',
            sketchMeta: { seed: 300 + idx, accentColor: accent, cardTitle: `STEP 0${idx + 1}` },
          }),
          makeTextClip({
            sceneId,
            name: `Step ${idx + 1} Text`,
            text: step,
            startTime,
            duration,
            x: cx,
            y: y + stepH * 0.12,
            width: cw * 0.82,
            height: stepH * 0.68,
            fontSize: fitFontSize(fs(28), step, 85, fs(19)),
            fontWeight: 600,
            color: '#0F172A',
            textAlign: 'left',
            fontFamily: bodyFont,
            preset: 'fade-in',
          }),
        );
      });
    } else {
      const gap = n >= 4 ? cw * 0.032 : cw * 0.048;
      const cardW = (cw * 0.94 - gap * (n - 1)) / n;
      const startX = leftPad + cw * 0.03 + cardW / 2;

      steps.forEach((step, idx) => {
        const cardX = startX + idx * (cardW + gap);
        const accent = idx % 2 === 0 ? pal.primary : pal.secondary;
        clips.push(
          makeSketchClip({
            sceneId,
            name: `Step ${idx + 1} Card`,
            kind: 'concept-card',
            startTime,
            duration,
            x: cardX,
            y: rowY,
            width: cardW,
            height: cardH,
            fill: idx % 2 === 0 ? '#FFFFFF' : pal.cardTint,
            stroke: accent,
            preset: 'pop-up',
            sketchMeta: { seed: 310 + idx, accentColor: accent, cardTitle: `STEP 0${idx + 1}` },
          }),
          makeTextClip({
            sceneId,
            name: `Step ${idx + 1} Text`,
            text: step,
            startTime,
            duration,
            x: cardX,
            y: rowY + cardH * 0.08,
            width: cardW * 0.86,
            height: cardH * 0.72,
            fontSize: fitFontSize(fs(n >= 4 ? 27 : 32), step, 80, fs(20)),
            fontWeight: 600,
            color: '#0F172A',
            textAlign: 'left',
            fontFamily: bodyFont,
            preset: 'fade-in',
          }),
        );

        if (idx < n - 1) {
          clips.push(
            makeSketchClip({
              sceneId,
              name: `Step Connector ${idx + 1}`,
              kind: 'sketch-arrow',
              startTime,
              duration,
              x: cardX + cardW / 2 + gap / 2,
              y: rowY,
              width: Math.max(28, gap * 0.85),
              height: 44,
              stroke: pal.primary,
              strokeWidth: 4,
              sketchMeta: { seed: 320 + idx, arrowDirection: 'right' },
            }),
          );
        }
      });
    }

    if (keycaps.length > 0) {
      const capW = Math.min(cw * 0.14, fs(150));
      const totalCapsW = keycaps.length * capW + (keycaps.length - 1) * fs(28);
      const capStartX = cx - totalCapsW / 2 + capW / 2;
      keycaps.forEach((k, kIdx) => {
        clips.push(
          makeSketchClip({
            sceneId,
            name: `Shortcut Keycap ${kIdx + 1}`,
            kind: 'keycap',
            startTime,
            duration,
            x: capStartX + kIdx * (capW + fs(28)),
            y: height * 0.775,
            width: capW,
            height: fs(54),
            stroke: pal.primary,
            preset: 'pop-up',
            sketchMeta: { seed: 340 + kIdx, badgeText: k },
          }),
        );
      });
    }

    addBottomBanner({
      clips,
      sceneId,
      warningNote: slide.warningNote,
      keyTakeaway: slide.keyTakeaway,
      startTime,
      duration,
      cx,
      cw,
      height,
      bodyFont,
      fs,
      y: height * 0.89,
    });
  } else if (layout === 'formula-board') {
    addSubjectHeader({ clips, sceneId, title: slide.title, subject: domain, startTime, duration, cx, leftPad, cw, height, headingFont, fs });
    const expr = slide.formulaSpec?.expression || slide.highlightTerm || slide.bullets[0] || slide.title;
    const varList: string[] = slide.formulaSpec?.variables?.length
      ? slide.formulaSpec.variables.map((v) => `${v.symbol} = ${v.meaning}`)
      : slide.bullets.slice(0, 3);
    const tipOrTrick =
      slide.formulaSpec?.shortcut ||
      slide.keyTakeaway ||
      slide.warningNote ||
      slide.bullets[slide.bullets.length - 1] ||
      '';

    clips.push(
      makeSketchClip({
        sceneId,
        name: 'Formula Card',
        kind: 'formula-card',
        startTime,
        duration,
        x: cx,
        y: height * 0.355,
        width: cw * 0.9,
        height: height * 0.23,
        fill: pal.cardTint,
        stroke: pal.primary,
        preset: 'pop-up',
        sketchMeta: { seed: 360, accentColor: pal.primary },
      }),
      makeTextClip({
        sceneId,
        name: 'Formula Expression',
        text: expr,
        startTime,
        duration,
        x: cx,
        y: height * 0.355,
        width: cw * 0.84,
        height: height * 0.18,
        fontSize: fitFontSize(fs(52), expr, 42, fs(28)),
        fontWeight: 700,
        color: pal.primary,
        fontFamily: '"JetBrains Mono", "Plus Jakarta Sans", monospace',
        preset: 'fade-in',
      }),
      makeSketchClip({
        sceneId,
        name: 'Formula Variables Card',
        kind: 'concept-card',
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.27,
        y: isPortrait ? height * 0.6 : height * 0.69,
        width: isPortrait ? cw * 0.9 : cw * 0.5,
        height: isPortrait ? height * 0.2 : height * 0.36,
        fill: '#FFFFFF',
        stroke: pal.secondary,
        preset: 'slide-in',
        sketchMeta: { seed: 361, accentColor: pal.secondary, cardTitle: 'VARIABLES & MEANING' },
      }),
      makeTextClip({
        sceneId,
        name: 'Formula Variables List',
        text: varList.map((v) => `• ${v}`).join('\n\n'),
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.27,
        y: (isPortrait ? height * 0.6 : height * 0.69) + height * 0.03,
        width: isPortrait ? cw * 0.82 : cw * 0.44,
        height: isPortrait ? height * 0.14 : height * 0.26,
        fontSize: fitFontSize(fs(30), varList.join(' '), 110, fs(20)),
        fontWeight: 500,
        color: '#0F172A',
        textAlign: 'left',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
      makeSketchClip({
        sceneId,
        name: 'Shortcut Note Banner',
        kind: 'callout-banner',
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.74,
        y: isPortrait ? height * 0.82 : height * 0.69,
        width: isPortrait ? cw * 0.9 : cw * 0.41,
        height: isPortrait ? height * 0.16 : height * 0.36,
        stroke: '#D97706',
        preset: 'slide-in',
        sketchMeta: {
          seed: 362,
          cardVariant: slide.warningNote ? 'warning' : 'shortcut',
          cardTitle: slide.warningNote ? 'WATCH OUT / UNIT CHECK' : 'EXAM SHORTCUT',
        },
      }),
      makeTextClip({
        sceneId,
        name: 'Shortcut Note Text',
        text: tipOrTrick,
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.74,
        y: (isPortrait ? height * 0.82 : height * 0.69) + height * 0.025,
        width: isPortrait ? cw * 0.82 : cw * 0.36,
        height: isPortrait ? height * 0.11 : height * 0.25,
        fontSize: fitFontSize(fs(30), tipOrTrick, 90, fs(20)),
        fontWeight: 700,
        color: slide.warningNote ? '#991B1B' : '#78350F',
        textAlign: 'left',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
    );
  } else if (layout === 'chart-insight' || layout === 'diagram-focal') {
    addSubjectHeader({ clips, sceneId, title: slide.title, subject: domain, startTime, duration, cx, leftPad, cw, height, headingFont, fs });
    const visualUrl =
      layout === 'chart-insight' && slide.chartSpec
        ? buildDataChartSvgUrl(slide.chartSpec)
        : diagramSrc;
    const isChart = layout === 'chart-insight';
    const visualClip = makeIllustrationClip({
      sceneId,
      name: isChart ? 'Insight Chart Frame' : 'Domain Diagram Frame',
      dataUrl: visualUrl,
      startTime,
      duration,
      x: isPortrait ? cx : leftPad + cw * 0.29,
      y: isPortrait ? height * 0.39 : height * 0.54,
      width: isPortrait ? cw * 0.86 : cw * 0.54,
      height: isPortrait ? height * 0.34 : height * 0.58,
      preset: 'zoom',
    });
    visualClip.effects.frameDecoration = isChart ? 'sketch-border' : 'taped';

    const pointsText = slide.bullets.map((b, i) => `${i + 1}. ${b}`).join('\n\n');
    const hasBottomNote = Boolean(slide.warningNote || slide.keyTakeaway);

    clips.push(
      visualClip,
      makeSketchClip({
        sceneId,
        name: isChart ? 'Insight Card' : 'Mechanism Card',
        kind: 'concept-card',
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.78,
        y: isPortrait ? height * 0.71 : hasBottomNote ? height * 0.44 : height * 0.53,
        width: isPortrait ? cw * 0.9 : cw * 0.38,
        height: isPortrait ? height * 0.22 : hasBottomNote ? height * 0.42 : height * 0.56,
        fill: '#FFFFFF',
        stroke: pal.primary,
        preset: 'slide-in',
        sketchMeta: {
          seed: 375,
          accentColor: pal.primary,
          cardTitle: isChart ? 'KEY DATA INSIGHTS' : 'STRUCTURE & POINTS',
        },
      }),
      makeTextClip({
        sceneId,
        name: isChart ? 'Chart Takeaways' : 'Diagram Points',
        text: pointsText,
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.78,
        y: (isPortrait ? height * 0.71 : hasBottomNote ? height * 0.44 : height * 0.53) + height * 0.03,
        width: isPortrait ? cw * 0.82 : cw * 0.33,
        height: isPortrait ? height * 0.16 : hasBottomNote ? height * 0.3 : height * 0.44,
        fontSize: fitFontSize(fs(31), pointsText, 140, fs(21)),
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
          name: 'Visual Pointer Arrow',
          kind: 'sketch-arrow',
          startTime,
          duration,
          x: leftPad + cw * 0.575,
          y: height * 0.5,
          width: cw * 0.04,
          height: 52,
          stroke: pal.secondary,
          strokeWidth: 4,
          sketchMeta: { seed: 376, arrowDirection: 'right' },
        }),
      );
    }

    if (hasBottomNote) {
      const isWarn = Boolean(slide.warningNote);
      const note = slide.warningNote || slide.keyTakeaway || '';
      clips.push(
        makeSketchClip({
          sceneId,
          name: isWarn ? 'Warning Callout Box' : 'Takeaway Callout Box',
          kind: 'callout-banner',
          startTime,
          duration,
          x: isPortrait ? cx : leftPad + cw * 0.78,
          y: isPortrait ? height * 0.89 : height * 0.76,
          width: isPortrait ? cw * 0.9 : cw * 0.38,
          height: isPortrait ? height * 0.1 : height * 0.15,
          stroke: isWarn ? '#DC2626' : '#16A34A',
          preset: 'slide-in',
          sketchMeta: {
            seed: 377,
            cardVariant: isWarn ? 'warning' : 'correct',
            cardTitle: isWarn ? 'CHECK CAREFULLY' : 'EXAM TAKEAWAY',
          },
        }),
        makeTextClip({
          sceneId,
          name: isWarn ? 'Warning Note Text' : 'Takeaway Note Text',
          text: note,
          startTime,
          duration,
          x: isPortrait ? cx : leftPad + cw * 0.78,
          y: (isPortrait ? height * 0.89 : height * 0.76) + height * 0.015,
          width: isPortrait ? cw * 0.82 : cw * 0.33,
          height: height * 0.1,
          fontSize: fitFontSize(fs(26), note, 70, fs(19)),
          fontWeight: 700,
          color: isWarn ? '#991B1B' : '#14532D',
          textAlign: 'left',
          fontFamily: bodyFont,
          preset: 'fade-in',
        }),
      );
    }
  } else if (layout === 'timeline-track') {
    addSubjectHeader({ clips, sceneId, title: slide.title, subject: domain, startTime, duration, cx, leftPad, cw, height, headingFont, fs });
    const events =
      slide.timelineEvents && slide.timelineEvents.length >= 2
        ? slide.timelineEvents.slice(0, 4)
        : slide.bullets.slice(0, 4).map((b, i) => ({
            year: `Stage ${i + 1}`,
            label: b,
          }));
    const n = events.length;
    const axisW = cw * 0.92;
    const axisLeft = cx - axisW / 2;
    const axisY = height * 0.49;

    clips.push(
      makeSketchClip({
        sceneId,
        name: 'Timeline Axis',
        kind: 'timeline-axis',
        startTime,
        duration,
        x: cx,
        y: axisY,
        width: axisW,
        height: height * 0.34,
        stroke: pal.primary,
        preset: 'draw-on',
        sketchMeta: {
          seed: 390,
          accentColor: pal.primary,
          timelineEvents: events,
        },
      }),
    );

    events.forEach((ev, idx) => {
      const above = idx % 2 === 0;
      const nodeX = n === 1 ? cx : axisLeft + 90 + ((axisW - 180) * idx) / (n - 1);
      const labelY = above ? axisY - height * 0.215 : axisY + height * 0.215;
      clips.push(
        makeTextClip({
          sceneId,
          name: `Milestone ${idx + 1} Detail`,
          text: ev.label,
          startTime,
          duration,
          x: nodeX,
          y: labelY,
          width: Math.max(cw * 0.2, Math.min(cw * 0.34, axisW / Math.max(1, n - 0.3))),
          height: height * 0.13,
          fontSize: fitFontSize(fs(27), ev.label, 55, fs(19)),
          fontWeight: 600,
          color: '#0F172A',
          fontFamily: bodyFont,
          preset: 'fade-in',
        }),
      );
    });

    addBottomBanner({
      clips,
      sceneId,
      warningNote: slide.warningNote,
      keyTakeaway: slide.keyTakeaway || 'Track chronological sequence carefully',
      startTime,
      duration,
      cx,
      cw,
      height,
      bodyFont,
      fs,
    });
  } else if (layout === 'sentence-breakdown') {
    addSubjectHeader({ clips, sceneId, title: slide.title, subject: domain, startTime, duration, cx, leftPad, cw, height, headingFont, fs });
    const specimen =
      slide.sentenceBreakdown?.sentence ||
      slide.bullets.find((b) => /\bexample\b/i.test(b)) ||
      slide.bullets[0] ||
      slide.title;
    const highlightedToken = slide.sentenceBreakdown?.tokens.find((t) => t.highlight);
    const focusLabel = highlightedToken
      ? `${highlightedToken.word} (${highlightedToken.role ?? 'KEY'})`
      : slide.highlightTerm || 'GRAMMAR RULE';
    const explanation =
      slide.bullets.slice(0, 3).map((b) => `• ${b}`).join('\n\n') || slide.title;

    clips.push(
      makeSketchClip({
        sceneId,
        name: 'Sentence Specimen Card',
        kind: 'concept-card',
        startTime,
        duration,
        x: cx,
        y: height * 0.34,
        width: cw * 0.9,
        height: height * 0.21,
        fill: '#FFFFFF',
        stroke: pal.primary,
        preset: 'pop-up',
        sketchMeta: { seed: 405, accentColor: pal.primary, cardTitle: 'SPECIMEN SENTENCE' },
      }),
      makeSketchClip({
        sceneId,
        name: 'Sentence Highlight Swath',
        kind: 'highlighter',
        startTime,
        duration,
        x: cx,
        y: height * 0.36,
        width: Math.min(cw * 0.72, Math.max(260, specimen.length * fs(16))),
        height: fs(46),
        fill: pal.highlight,
        preset: 'highlight-wipe',
      }),
      makeTextClip({
        sceneId,
        name: 'Specimen Sentence Text',
        text: specimen,
        startTime,
        duration,
        x: cx,
        y: height * 0.355,
        width: cw * 0.84,
        height: height * 0.14,
        fontSize: fitFontSize(fs(38), specimen, 65, fs(25)),
        fontWeight: 700,
        color: '#0F172A',
        fontFamily: headingFont,
        preset: 'fade-in',
      }),
      makeSketchClip({
        sceneId,
        name: 'Grammar Breakdown Card',
        kind: 'concept-card',
        startTime,
        duration,
        x: cx,
        y: height * 0.62,
        width: cw * 0.9,
        height: height * 0.26,
        fill: pal.cardTint,
        stroke: pal.secondary,
        preset: 'slide-in',
        sketchMeta: { seed: 406, accentColor: pal.secondary, cardTitle: focusLabel },
      }),
      makeTextClip({
        sceneId,
        name: 'Grammar Rules List',
        text: explanation,
        startTime,
        duration,
        x: cx,
        y: height * 0.64,
        width: cw * 0.82,
        height: height * 0.19,
        fontSize: fitFontSize(fs(31), explanation, 130, fs(21)),
        fontWeight: 500,
        color: '#0F172A',
        textAlign: 'left',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
    );

    addBottomBanner({
      clips,
      sceneId,
      warningNote: slide.warningNote,
      keyTakeaway: slide.keyTakeaway,
      startTime,
      duration,
      cx,
      cw,
      height,
      bodyFont,
      fs,
      y: height * 0.865,
    });
  } else if (layout === 'before-after' || layout === 'comparison') {
    addSubjectHeader({ clips, sceneId, title: slide.title, subject: domain, startTime, duration, cx, leftPad, cw, height, headingFont, fs });
    const spec = slide.comparisonSpec;
    const isErrorPair =
      spec?.isBeforeAfter ||
      /wrong|incorrect|error/i.test(`${spec?.leftHeader ?? ''} ${slide.title}`);
    const mid = Math.ceil(slide.bullets.length / 2);
    const leftPts: string[] = spec?.leftItems?.length
      ? spec.leftItems
      : slide.bullets.slice(0, Math.max(1, mid));
    const rightPts: string[] = spec?.rightItems?.length
      ? spec.rightItems
      : slide.bullets.slice(Math.max(1, mid));
    const leftTitle = spec?.leftHeader || (isErrorPair ? 'INCORRECT USAGE' : 'CONCEPT A');
    const rightTitle = spec?.rightHeader || (isErrorPair ? 'CORRECT USAGE' : 'CONCEPT B');
    const leftBody = leftPts.map((b: string) => `• ${b}`).join('\n\n');
    const rightBody = (rightPts.length > 0 ? rightPts : [slide.keyTakeaway || 'Applied Principle'])
      .map((b: string) => `• ${b}`)
      .join('\n\n');
    const cardY = isPortrait ? height * 0.37 : height * 0.52;
    const cardY2 = isPortrait ? height * 0.67 : height * 0.52;

    clips.push(
      makeSketchClip({
        sceneId,
        name: 'Comparison Left Card',
        kind: 'before-after-card',
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.23,
        y: cardY,
        width: isPortrait ? cw * 0.9 : cw * 0.42,
        height: isPortrait ? height * 0.25 : height * 0.54,
        stroke: isErrorPair ? '#DC2626' : pal.primary,
        preset: 'slide-in',
        sketchMeta: {
          seed: 421,
          cardVariant: isErrorPair ? 'incorrect' : 'default',
          cardTitle: leftTitle,
        },
      }),
      makeTextClip({
        sceneId,
        name: 'Comparison Left Points',
        text: leftBody,
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.23,
        y: cardY + height * 0.025,
        width: isPortrait ? cw * 0.82 : cw * 0.37,
        height: isPortrait ? height * 0.18 : height * 0.42,
        fontSize: fitFontSize(fs(32), leftBody, 110, fs(21)),
        fontWeight: 600,
        color: isErrorPair ? '#991B1B' : '#0F172A',
        textAlign: 'left',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
      makeSketchClip({
        sceneId,
        name: 'Comparison Right Card',
        kind: 'before-after-card',
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.77,
        y: cardY2,
        width: isPortrait ? cw * 0.9 : cw * 0.42,
        height: isPortrait ? height * 0.25 : height * 0.54,
        stroke: '#16A34A',
        preset: 'slide-in',
        sketchMeta: {
          seed: 422,
          cardVariant: isErrorPair ? 'correct' : 'shortcut',
          cardTitle: rightTitle,
        },
      }),
      makeTextClip({
        sceneId,
        name: 'Comparison Right Points',
        text: rightBody,
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.77,
        y: cardY2 + height * 0.025,
        width: isPortrait ? cw * 0.82 : cw * 0.37,
        height: isPortrait ? height * 0.18 : height * 0.42,
        fontSize: fitFontSize(fs(32), rightBody, 110, fs(21)),
        fontWeight: 600,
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
          name: 'Comparison Bridge Arrow',
          kind: 'sketch-arrow',
          startTime,
          duration,
          x: cx,
          y: height * 0.52,
          width: cw * 0.07,
          height: 54,
          stroke: pal.primary,
          strokeWidth: 4.5,
          sketchMeta: { seed: 423, arrowDirection: 'right' },
        }),
      );
    }

    addBottomBanner({
      clips,
      sceneId,
      warningNote: slide.warningNote,
      keyTakeaway: slide.keyTakeaway,
      startTime,
      duration,
      cx,
      cw,
      height,
      bodyFont,
      fs,
    });
  } else if (layout === 'grid-puzzle') {
    addSubjectHeader({ clips, sceneId, title: slide.title, subject: domain, startTime, duration, cx, leftPad, cw, height, headingFont, fs });
    const cluesText = slide.bullets.map((b, i) => `${i + 1}. ${b}`).join('\n\n');
    if (slide.tableRows && slide.tableRows.length >= 2) {
      clips.push(
        makeSketchClip({
          sceneId,
          name: 'Notebook Sketch Table',
          kind: 'sketch-table',
          startTime,
          duration,
          x: isPortrait ? cx : leftPad + cw * 0.27,
          y: isPortrait ? height * 0.38 : height * 0.53,
          width: isPortrait ? cw * 0.9 : cw * 0.5,
          height: isPortrait ? height * 0.32 : height * 0.56,
          stroke: pal.primary,
          strokeWidth: 3.5,
          sketchMeta: {
            seed: 440,
            tableRows: slide.tableRows,
            tableHeaderColor: pal.primary,
          },
        }),
      );
    } else {
      const diagClip = makeIllustrationClip({
        sceneId,
        name: 'Puzzle Diagram Frame',
        dataUrl: diagramSrc,
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.27,
        y: isPortrait ? height * 0.38 : height * 0.53,
        width: isPortrait ? cw * 0.72 : cw * 0.46,
        height: isPortrait ? height * 0.3 : height * 0.54,
        preset: 'zoom',
      });
      diagClip.effects.frameDecoration = 'sketch-border';
      clips.push(diagClip);
    }

    const dedText = slide.keyTakeaway || slide.warningNote || 'Lock definitive constraints first, then eliminate false branches.';
    clips.push(
      makeSketchClip({
        sceneId,
        name: 'Clues Deduction Card',
        kind: 'concept-card',
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.76,
        y: isPortrait ? height * 0.68 : height * 0.44,
        width: isPortrait ? cw * 0.9 : cw * 0.42,
        height: isPortrait ? height * 0.22 : height * 0.4,
        fill: '#FFFFFF',
        stroke: pal.primary,
        preset: 'slide-in',
        sketchMeta: { seed: 441, accentColor: pal.primary, cardTitle: 'CLUES & CONDITIONS' },
      }),
      makeTextClip({
        sceneId,
        name: 'Clues Text',
        text: cluesText,
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.76,
        y: (isPortrait ? height * 0.68 : height * 0.44) + height * 0.025,
        width: isPortrait ? cw * 0.82 : cw * 0.37,
        height: isPortrait ? height * 0.16 : height * 0.3,
        fontSize: fitFontSize(fs(29), cluesText, 130, fs(20)),
        fontWeight: 500,
        color: '#0F172A',
        textAlign: 'left',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
      makeSketchClip({
        sceneId,
        name: 'Puzzle Key Deduction',
        kind: 'callout-banner',
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.76,
        y: isPortrait ? height * 0.87 : height * 0.75,
        width: isPortrait ? cw * 0.9 : cw * 0.42,
        height: isPortrait ? height * 0.11 : height * 0.17,
        stroke: '#16A34A',
        preset: 'slide-in',
        sketchMeta: { seed: 442, cardVariant: 'correct', cardTitle: 'SOLVING STRATEGY' },
      }),
      makeTextClip({
        sceneId,
        name: 'Deduction Rule Text',
        text: dedText,
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.76,
        y: (isPortrait ? height * 0.87 : height * 0.75) + height * 0.015,
        width: isPortrait ? cw * 0.82 : cw * 0.37,
        height: height * 0.1,
        fontSize: fitFontSize(fs(26), dedText, 75, fs(19)),
        fontWeight: 700,
        color: '#14532D',
        textAlign: 'left',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
    );
  } else if (layout === 'worked-example') {
    addSubjectHeader({ clips, sceneId, title: slide.title, subject: domain, startTime, duration, cx, leftPad, cw, height, headingFont, fs });
    const probText = slide.quizQuestion || slide.bullets[0] || slide.title;
    const solSteps = (slide.bullets.length > 1 ? slide.bullets.slice(1) : slide.bullets)
      .map((b, i) => `Step ${i + 1}: ${b}`)
      .join('\n\n');
    const answerText = slide.keyTakeaway || slide.highlightTerm || slide.bullets[slide.bullets.length - 1] || 'Verified Solution';

    clips.push(
      makeSketchClip({
        sceneId,
        name: 'Problem Banner',
        kind: 'callout-banner',
        startTime,
        duration,
        x: cx,
        y: height * 0.3,
        width: cw * 0.9,
        height: height * 0.15,
        fill: pal.cardTint,
        stroke: pal.primary,
        preset: 'slide-in',
        sketchMeta: { seed: 460, cardVariant: 'default', cardTitle: 'PROBLEM / GIVEN' },
      }),
      makeTextClip({
        sceneId,
        name: 'Problem Prompt Text',
        text: probText,
        startTime,
        duration,
        x: cx,
        y: height * 0.31,
        width: cw * 0.84,
        height: height * 0.1,
        fontSize: fitFontSize(fs(32), probText, 95, fs(22)),
        fontWeight: 700,
        color: '#0F172A',
        textAlign: 'left',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
      makeSketchClip({
        sceneId,
        name: 'Solution Steps Card',
        kind: 'concept-card',
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.32,
        y: isPortrait ? height * 0.56 : height * 0.64,
        width: isPortrait ? cw * 0.9 : cw * 0.56,
        height: isPortrait ? height * 0.25 : height * 0.44,
        fill: '#FFFFFF',
        stroke: pal.secondary,
        preset: 'slide-in',
        sketchMeta: { seed: 461, accentColor: pal.secondary, cardTitle: 'STEP-BY-STEP SOLUTION' },
      }),
      makeTextClip({
        sceneId,
        name: 'Solution Steps Text',
        text: solSteps,
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.32,
        y: (isPortrait ? height * 0.56 : height * 0.64) + height * 0.025,
        width: isPortrait ? cw * 0.82 : cw * 0.5,
        height: isPortrait ? height * 0.18 : height * 0.34,
        fontSize: fitFontSize(fs(29), solSteps, 140, fs(20)),
        fontWeight: 500,
        color: '#0F172A',
        textAlign: 'left',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
      makeSketchClip({
        sceneId,
        name: 'Answer Reveal Card',
        kind: 'formula-card',
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.78,
        y: isPortrait ? height * 0.82 : height * 0.64,
        width: isPortrait ? cw * 0.9 : cw * 0.31,
        height: isPortrait ? height * 0.17 : height * 0.44,
        fill: '#F0FDF4',
        stroke: '#16A34A',
        preset: 'pop-up',
        sketchMeta: { seed: 462, accentColor: '#16A34A' },
      }),
      makeSketchClip({
        sceneId,
        name: 'Answer Stamp',
        kind: 'stamp',
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.78,
        y: isPortrait ? height * 0.76 : height * 0.51,
        width: fs(190),
        height: fs(56),
        stroke: '#15803D',
        trackId: 'V4',
        preset: 'pop-up',
        sketchMeta: { seed: 463, stampText: 'FINAL ANSWER', tiltDeg: -4 },
      }),
      makeTextClip({
        sceneId,
        name: 'Answer Result Text',
        text: answerText,
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.78,
        y: (isPortrait ? height * 0.82 : height * 0.68) + height * 0.02,
        width: isPortrait ? cw * 0.82 : cw * 0.27,
        height: isPortrait ? height * 0.1 : height * 0.22,
        fontSize: fitFontSize(fs(32), answerText, 65, fs(21)),
        fontWeight: 700,
        color: '#14532D',
        fontFamily: headingFont,
        preset: 'fade-in',
      }),
    );
  } else if (layout === 'qa-card') {
    addSubjectHeader({ clips, sceneId, title: slide.title, subject: domain, startTime, duration, cx, leftPad, cw, height, headingFont, fs });
    const qText = slide.quizQuestion || slide.bullets[0] || slide.title;
    const aText =
      slide.keyTakeaway ||
      (slide.bullets.length > 1 ? slide.bullets.slice(1).join('\n• ') : slide.bullets[0]) ||
      slide.title;

    clips.push(
      makeSketchClip({
        sceneId,
        name: 'Problem Banner',
        kind: 'concept-card',
        startTime,
        duration,
        x: cx,
        y: height * 0.37,
        width: cw * 0.9,
        height: height * 0.27,
        fill: pal.cardTint,
        stroke: pal.primary,
        preset: 'slide-in',
        sketchMeta: { seed: 480, accentColor: pal.primary, cardTitle: 'QUESTION / PROMPT' },
      }),
      makeTextClip({
        sceneId,
        name: 'Question Prompt',
        text: qText,
        startTime,
        duration,
        x: cx,
        y: height * 0.39,
        width: cw * 0.82,
        height: height * 0.18,
        fontSize: fitFontSize(fs(36), qText, 90, fs(24)),
        fontWeight: 700,
        color: '#0F172A',
        textAlign: 'left',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
      makeSketchClip({
        sceneId,
        name: 'Answer Reveal Banner',
        kind: 'callout-banner',
        startTime,
        duration,
        x: cx,
        y: height * 0.71,
        width: cw * 0.9,
        height: height * 0.26,
        stroke: '#16A34A',
        preset: 'pop-up',
        sketchMeta: { seed: 481, cardVariant: 'correct', cardTitle: 'ANSWER & EXPLANATION' },
      }),
      makeTextClip({
        sceneId,
        name: 'Answer Explanation Text',
        text: aText.startsWith('•') ? aText : `✓ ${aText}`,
        startTime,
        duration,
        x: cx,
        y: height * 0.725,
        width: cw * 0.82,
        height: height * 0.18,
        fontSize: fitFontSize(fs(32), aText, 120, fs(21)),
        fontWeight: 600,
        color: '#14532D',
        textAlign: 'left',
        fontFamily: bodyFont,
        preset: 'fade-in',
      }),
    );
  } else if (layout === 'two-column-sketch') {
    const mid = Math.ceil(slide.bullets.length / 2);
    const leftBullets = slide.bullets.slice(0, Math.max(1, mid));
    const rightBullets = slide.bullets.slice(Math.max(1, mid));
    addSubjectHeader({ clips, sceneId, title: slide.title, subject: domain, startTime, duration, cx, leftPad, cw, height, headingFont, fs });

    clips.push(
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
        stroke: pal.primary,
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
        fontSize: fitFontSize(fs(34), leftBullets.join(' '), 115, fs(22)),
        fontWeight: 500,
        color: pal.primary,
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
          fontSize: fitFontSize(fs(34), rightBullets.join(' '), 115, fs(22)),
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
          stroke: pal.secondary,
          strokeWidth: 4,
          sketchMeta: { seed: 404, arrowDirection: 'right' },
        }),
      );
    }
  } else if (layout === 'mind-map') {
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
      makeSketchClip({
        sceneId,
        name: 'Subject Badge',
        kind: 'badge-pill',
        startTime,
        duration,
        x: leftPad + Math.min(cw * 0.16, fs(160)),
        y: height * 0.052,
        width: Math.min(cw * 0.34, Math.max(fs(190), pal.label.length * fs(13))),
        height: fs(34),
        fill: pal.badgeBg,
        stroke: pal.badgeText,
        strokeWidth: 2,
        preset: 'fade-in',
        sketchMeta: { seed: 706, badgeText: pal.label },
      }),
      makeTextClip({
        sceneId,
        name: 'Table Header',
        text: slide.title,
        startTime,
        duration,
        x: cx,
        y: height * 0.12,
        width: cw * 0.9,
        height: height * 0.105,
        fontSize: fitFontSize(fs(58), slide.title, 38, fs(34)),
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
        y: height * 0.56,
        width: cw * 0.92,
        height: height * 0.64,
        stroke: pal.primary,
        strokeWidth: 3.5,
        sketchMeta: {
          seed: 707,
          tableRows: rows,
          tableHeaderColor: pal.primary,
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
    addSubjectHeader({ clips, sceneId, title: slide.title, subject: domain, startTime, duration, cx, leftPad, cw, height, headingFont, fs });
    const cards = slide.bullets.slice(0, 4);
    const tileFills = ['#FEF08A', '#EFF6FF', '#F0FDF4', '#FDF2F8'];
    const tileAccents = [pal.primary, pal.secondary, '#16A34A', '#DB2777'];
    const nCards = Math.max(1, cards.length);
    const cols = isPortrait ? 1 : nCards <= 2 ? nCards : 2;
    const rows = Math.ceil(nCards / cols);
    const hasFooter = Boolean(slide.keyTakeaway || slide.warningNote);
    const availH = hasFooter ? height * 0.56 : height * 0.67;
    const topY = height * 0.24;
    const gapX = cw * 0.035;
    const gapY = height * 0.03;
    const tileW = (cw * 0.92 - gapX * (cols - 1)) / cols;
    const tileH = (availH - gapY * (rows - 1)) / rows;
    const gridLeft = cx - (tileW * cols + gapX * (cols - 1)) / 2;

    cards.forEach((pt, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const x = gridLeft + c * (tileW + gapX) + tileW / 2;
      const y = topY + r * (tileH + gapY) + tileH / 2;
      const colonIdx = pt.indexOf(':');
      const cardTitle =
        colonIdx > 1 && colonIdx < 28 ? pt.slice(0, colonIdx).trim() : `TAKEAWAY 0${idx + 1}`;
      const cardBody =
        colonIdx > 1 && colonIdx < 28 ? pt.slice(colonIdx + 1).trim() || pt : pt;

      clips.push(
        makeSketchClip({
          sceneId,
          name: `Recap Tile ${idx + 1}`,
          kind: 'concept-card',
          startTime,
          duration,
          x,
          y,
          width: tileW,
          height: tileH,
          fill: tileFills[idx % tileFills.length],
          stroke: tileAccents[idx % tileAccents.length],
          preset: 'pop-up',
          sketchMeta: {
            seed: 910 + idx,
            accentColor: tileAccents[idx % tileAccents.length],
            cardTitle,
          },
        }),
        makeTextClip({
          sceneId,
          name: `Recap Point ${idx + 1}`,
          text: cardBody,
          startTime,
          duration,
          x,
          y: y + tileH * 0.09,
          width: tileW * 0.86,
          height: tileH * 0.66,
          fontSize: fitFontSize(fs(rows >= 2 ? 29 : 34), cardBody, 80, fs(20)),
          fontWeight: 600,
          color: '#0F172A',
          textAlign: 'left',
          fontFamily: bodyFont,
          preset: 'fade-in',
        }),
      );
    });

    addBottomBanner({
      clips,
      sceneId,
      warningNote: slide.warningNote,
      keyTakeaway: slide.keyTakeaway,
      startTime,
      duration,
      cx,
      cw,
      height,
      bodyFont,
      fs,
      y: height * 0.87,
    });
  } else if (layout === 'outro-cta') {
    addSubjectHeader({
      clips,
      sceneId,
      title: slide.title || 'Thanks for Watching!',
      subject: domain,
      startTime,
      duration,
      cx,
      leftPad,
      cw,
      height,
      headingFont,
      fs,
    });

    const ctaSpecs: Array<{
      ctaKind: 'like' | 'comment' | 'subscribe';
      pillText: string;
      cardTitle: string;
      cardFill: string;
      pillFill: string;
      accent: string;
      defaultCaption: string;
    }> = [
      {
        ctaKind: 'like',
        pillText: 'LIKE THIS LESSON',
        cardTitle: 'STEP 01 · SUPPORT',
        cardFill: '#EFF6FF',
        pillFill: '#DBEAFE',
        accent: '#2563EB',
        defaultCaption: 'Hit thumbs-up if this helped you learn!',
      },
      {
        ctaKind: 'comment',
        pillText: 'COMMENT BELOW',
        cardTitle: 'STEP 02 · DISCUSS',
        cardFill: '#FFFBEB',
        pillFill: '#FEF3C7',
        accent: '#D97706',
        defaultCaption: 'Drop your doubts or quiz score in comments!',
      },
      {
        ctaKind: 'subscribe',
        pillText: 'SUBSCRIBE',
        cardTitle: 'STEP 03 · STAY UPDATED',
        cardFill: '#FEF2F2',
        pillFill: '#DC2626',
        accent: '#DC2626',
        defaultCaption: 'Press Subscribe & Bell for the next class!',
      },
    ];

    const colCount = ctaSpecs.length;
    const gap = cw * 0.035;
    const cardW = isPortrait ? cw * 0.9 : (cw * 0.92 - gap * (colCount - 1)) / colCount;
    const startX = isPortrait ? cx : cx - (cardW * colCount + gap * (colCount - 1)) / 2 + cardW / 2;

    ctaSpecs.forEach((spec, idx) => {
      const cardX = isPortrait ? cx : startX + idx * (cardW + gap);
      const cardY = isPortrait ? height * (0.31 + idx * 0.19) : height * 0.49;
      const cardH = isPortrait ? height * 0.165 : height * 0.48;
      const caption =
        slide.bullets[idx]?.replace(/^(?:LIKE|COMMENT|SUBSCRIBE)\s*[—:-]\s*/i, '').trim() ||
        spec.defaultCaption;

      clips.push(
        makeSketchClip({
          sceneId,
          name: `Outro CTA ${idx + 1} Card`,
          kind: 'concept-card',
          startTime,
          duration,
          x: cardX,
          y: cardY,
          width: cardW,
          height: cardH,
          fill: spec.cardFill,
          stroke: spec.accent,
          preset: 'pop-up',
          sketchMeta: { seed: 960 + idx, accentColor: spec.accent, cardTitle: spec.cardTitle },
        }),
        makeSketchClip({
          sceneId,
          name: `Outro CTA ${idx + 1} Button`,
          kind: 'cta-pill',
          startTime,
          duration,
          x: cardX,
          y: isPortrait ? cardY - cardH * 0.1 : cardY - cardH * 0.06,
          width: cardW * 0.84,
          height: isPortrait ? fs(52) : fs(66),
          fill: spec.pillFill,
          stroke: spec.accent,
          strokeWidth: 3,
          trackId: 'V4',
          preset: 'pop-up',
          sketchMeta: { seed: 970 + idx, ctaKind: spec.ctaKind, badgeText: spec.pillText },
        }),
        makeTextClip({
          sceneId,
          name: `Outro CTA ${idx + 1} Caption`,
          text: caption,
          startTime,
          duration,
          x: cardX,
          y: isPortrait ? cardY + cardH * 0.25 : cardY + cardH * 0.26,
          width: cardW * 0.84,
          height: cardH * 0.3,
          fontSize: fitFontSize(fs(26), caption, 52, fs(18)),
          fontWeight: 600,
          color: '#0F172A',
          fontFamily: bodyFont,
          preset: 'fade-in',
        }),
      );
    });

    addBottomBanner({
      clips,
      sceneId,
      warningNote: slide.warningNote,
      keyTakeaway:
        slide.keyTakeaway ||
        (slide.channelName
          ? `Thanks for learning with ${slide.channelName}!`
          : 'Thanks for watching — keep revising!'),
      startTime,
      duration,
      cx,
      cw,
      height,
      bodyFont,
      fs,
      y: height * 0.865,
    });
  } else {
    // 'explanation' default: study notebook spread with subject header + taped illustration + callout banner
    addSubjectHeader({ clips, sceneId, title: slide.title, subject: domain, startTime, duration, cx, leftPad, cw, height, headingFont, fs });
    const illClip = makeIllustrationClip({
      sceneId,
      name: 'Topic Illustration',
      dataUrl: diagramSrc,
      startTime,
      duration,
      x: isPortrait ? cx : leftPad + cw * 0.76,
      y: isPortrait ? height * 0.35 : height * 0.49,
      width: isPortrait ? cw * 0.48 : cw * 0.36,
      height: isPortrait ? height * 0.23 : height * 0.46,
      preset: 'zoom',
    });
    illClip.effects.frameDecoration = 'taped';

    const expBulletText = slide.bullets.map((b) => `• ${b}`).join('\n\n');
    const expFontSize = fitFontSize(fs(35), expBulletText, 165, fs(23));

    clips.push(
      illClip,
      ...(slide.highlightTerm
        ? [
            makeSketchClip({
              sceneId,
              name: 'Highlight Keyword Badge',
              kind: 'badge-pill',
              startTime,
              duration,
              x: isPortrait ? cx : leftPad + cw * 0.22,
              y: isPortrait ? height * 0.48 : height * 0.25,
              width: Math.min(cw * 0.44, Math.max(fs(210), slide.highlightTerm.length * fs(14))),
              height: fs(38),
              fill: pal.highlight,
              stroke: pal.primary,
              strokeWidth: 2,
              preset: 'pop-up',
              sketchMeta: { seed: 720, badgeText: `KEY: ${slide.highlightTerm}` },
            }),
          ]
        : []),
      makeTextClip({
        sceneId,
        name: 'Explanation Points',
        text: expBulletText,
        startTime,
        duration,
        x: isPortrait ? cx : leftPad + cw * 0.29,
        y: isPortrait ? height * 0.66 : height * 0.54,
        width: isPortrait ? cw * 0.84 : cw * 0.48,
        height: isPortrait ? height * 0.28 : height * 0.48,
        fontSize: expFontSize,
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
          y: height * 0.49,
          width: cw * 0.08,
          height: 70,
          stroke: pal.secondary,
          strokeWidth: 4,
          sketchMeta: { seed: 414, arrowDirection: 'curved-right' },
        }),
      );
    }

    addBottomBanner({
      clips,
      sceneId,
      warningNote: slide.warningNote,
      keyTakeaway: slide.keyTakeaway,
      startTime,
      duration,
      cx,
      cw,
      height,
      bodyFont,
      fs,
      y: height * 0.865,
    });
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
    const slideSubject = slide.subject ?? plan.subject;
    const pal = SUBJECT_PALETTES[slideSubject] ?? SUBJECT_PALETTES['general-awareness'];
    const scene: Scene = {
      id: sceneId,
      title: slide.title,
      order: idx,
      startTime: roundTime(cursor),
      duration,
      backgroundColor: plan.paperTheme === 'clean' ? '#FFFFFF' : '#FAF6EB',
      backgroundAccent: pal.primary,
      transitionIn: {
        type: idx === 0 ? 'none' : idx % 3 === 0 ? 'slide' : 'crossfade',
        duration: idx === 0 ? 0 : 0.45,
      },
      paperTheme: plan.paperTheme,
      marginNote: slide.marginNote,
      layoutKind: slide.layoutKind,
      subject: slideSubject,
      intent: slide.intent,
      narrationScript: slide.narrationScript,
      narrationPauseAfter: interSlidePauseSec,
      notes: slide.narrationScript,
    };

    const sceneClips = buildClipsForSlidePlan({
      slide: { ...slide, subject: slideSubject },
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
 * the slide's text content, subject styling, structured diagram/chart, and A1 narration audio clip.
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
  const timelineClip = sceneClips.find((c) => c.shapeStyle?.kind === 'timeline-axis');
  const existingTableRows = tableClip?.shapeStyle?.sketchMeta?.tableRows;

  const titleClip =
    textClips.find((c) => c.name.includes('Heading') || c.name.includes('Title') || c.name.includes('Quiz Topic')) ||
    textClips[0];
  const noteClipNames = new Set([
    'Bottom Note Text',
    'Sticky Note Text',
    'Takeaway Text',
    'Takeaway Note Text',
    'Warning Note Text',
  ]);
  const bodyClips = textClips.filter((c) => c.id !== titleClip?.id && !noteClipNames.has(c.name));
  const noteClip = textClips.find((c) => noteClipNames.has(c.name));

  let extractedLines = bodyClips
    .flatMap((c) => (c.textStyle?.text ?? '').split(/\n+/))
    .map((l) => l.replace(/^[•✓\d.)\s]+|^Step\s+\d+:\s*/i, '').trim())
    .filter(Boolean);

  if (extractedLines.length === 0 && existingTableRows && existingTableRows.length > 1) {
    extractedLines = existingTableRows
      .slice(1)
      .map((r) => r.filter(Boolean).join(': '))
      .filter(Boolean);
  }

  const bullets = extractedLines.length > 0 ? extractedLines.slice(0, 4) : [scene.title];
  const subject: SubjectDomain = scene.subject ?? 'general-awareness';
  const joined = `${scene.title} ${bullets.join(' ')}`;
  const chartSpec = extractChartDataFromText(scene.title, bullets, existingTableRows) ?? undefined;
  const formulaSpec = extractFormulaParts(bullets) ?? undefined;
  const timelineEvents =
    timelineClip?.shapeStyle?.sketchMeta?.timelineEvents ?? extractTimelineEvents(bullets) ?? undefined;
  const comparisonSpec = extractComparisonPairs(scene.title, bullets) ?? undefined;
  const sentenceBreakdown =
    subject === 'english' ? extractSentenceBreakdown(scene.title, bullets) ?? undefined : undefined;

  let diagramUrl = imageClip?.inlineSourceUrl;
  if (!diagramUrl) {
    if (chartSpec) {
      diagramUrl = buildDataChartSvgUrl(chartSpec);
    } else {
      const diagId = selectDomainDiagramForSlide(scene.title, joined, subject);
      if (diagId) diagramUrl = buildDomainDiagramDataUrl(diagId);
    }
  }

  const syntheticSlide: GeneratedSlidePlan = {
    id: scene.id,
    title: titleClip?.textStyle?.text || scene.title,
    layoutKind: targetLayout,
    subject,
    intent: scene.intent,
    bullets,
    marginNote: scene.marginNote,
    tableRows: existingTableRows,
    keyTakeaway: noteClip?.textStyle?.text?.replace(/^✓\s*/, '').trim(),
    diagramUrl,
    customDiagramDataUrl: imageClip?.inlineSourceUrl,
    chartSpec,
    formulaSpec,
    timelineEvents,
    comparisonSpec,
    sentenceBreakdown,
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
