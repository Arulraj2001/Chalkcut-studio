/**
 * Role-Aware Bulk Styling Engine for MCQ Video & Text-to-Video Projects.
 *
 * Allows creators editing a single element (text, font family/size/weight/color, box fill/border/radius,
 * box dimensions, alignment, shadow/effects, entrance animation) or scene style (paper theme, background,
 * transition, MCQ visual theme) in Simple Scene Mode or Timeline Mode to broadcast those exact edits
 * safely to matching elements across ALL slides in the project without clobbering slide text, option labels,
 * Answer Reveal states, or timeline timings.
 */

import type { Clip, McqThemeId, PaperTheme, Project, Scene, TransitionConfig } from '../types/project';
import { MCQ_THEMES } from './mcqThemeRegistry';

export type ClipSemanticRole =
  | 'mcq-question-card'
  | 'mcq-question-text'
  | 'mcq-option-card'
  | 'mcq-option-text'
  | 'mcq-explanation-card'
  | 'mcq-explanation-text'
  | 'mcq-shortcut-card'
  | 'mcq-shortcut-text'
  | 'mcq-badge'
  | 'mcq-timer'
  | 'mcq-scoreboard'
  | 'heading-text'
  | 'subtitle-text'
  | 'body-text'
  | 'card-details-text'
  | 'sticky-text'
  | 'content-card'
  | 'callout-card'
  | 'sticky-note'
  | 'sketch-table'
  | 'badge-pill'
  | 'cta-pill'
  | 'diagram-image'
  | 'generic-text'
  | 'generic-shape'
  | 'generic-media';

export type BulkTargetScope = 'matching-role' | 'all-text' | 'all-shapes';

export type BulkPropertyCategory =
  | 'typography'
  | 'boxStyle'
  | 'boxSize'
  | 'position'
  | 'effects'
  | 'animation';

export function inferClipSemanticRole(clip: Clip): { role: ClipSemanticRole; label: string } {
  const n = clip.name;
  const skKind = clip.shapeStyle?.kind;

  // --- MCQ Specific Semantic Roles ---
  if (/^Q\d+\s+Question Card/i.test(n)) return { role: 'mcq-question-card', label: 'MCQ Question Boxes' };
  if (/^Q\d+\s+Question Text/i.test(n)) return { role: 'mcq-question-text', label: 'MCQ Question Texts' };
  if (skKind === 'mcq-option-card' || /^Q\d+\s+Option\s+[A-E]\s*\(/i.test(n)) {
    return { role: 'mcq-option-card', label: 'MCQ Option Boxes' };
  }
  if (/^Q\d+\s+Option\s+[A-E]\s+Text/i.test(n)) {
    return { role: 'mcq-option-text', label: 'MCQ Option Texts' };
  }
  if (/^Q\d+\s+Explanation Box/i.test(n) || /^Explanation Box/i.test(n)) {
    return { role: 'mcq-explanation-card', label: 'MCQ Explanation Boxes' };
  }
  if (/^Q\d+\s+Explanation Text/i.test(n)) {
    return { role: 'mcq-explanation-text', label: 'MCQ Explanation Texts' };
  }
  if (/^Q\d+\s+Shortcut|^Q\d+\s+Tip Card/i.test(n)) {
    return { role: 'mcq-shortcut-card', label: 'MCQ Tip / Shortcut Cards' };
  }
  if (/^Q\d+\s+Shortcut Text|^Q\d+\s+Tip Text/i.test(n)) {
    return { role: 'mcq-shortcut-text', label: 'MCQ Tip / Shortcut Texts' };
  }
  if (skKind === 'countdown-ring' || skKind === 'countdown-bar' || /Countdown Timer/i.test(n)) {
    return { role: 'mcq-timer', label: 'Countdown Timers' };
  }
  if (skKind === 'scoreboard-card' || /Score HUD|Scoreboard/i.test(n)) {
    return { role: 'mcq-scoreboard', label: 'Scoreboard Cards' };
  }
  if (/^Q\d+\s+(Header Badge|Correct Stamp)/i.test(n)) {
    return { role: 'mcq-badge', label: 'MCQ Question Badges' };
  }

  // --- Text-to-Video & Shared Educational Roles ---
  if (clip.type === 'text') {
    if (/Heading|Main Title|Table Header|Score Summary Heading|Stage Heading/i.test(n)) {
      return { role: 'heading-text', label: 'Slide Headings' };
    }
    if (/Subtitle/i.test(n)) return { role: 'subtitle-text', label: 'Subtitles' };
    if (/Sticky Note Text/i.test(n)) return { role: 'sticky-text', label: 'Sticky Note Texts' };
    if (/Example Details|Shortcut Note Text|Breakdown Text|Details/i.test(n)) {
      return { role: 'card-details-text', label: 'Callout / Example Texts' };
    }
    if (/Body|List|Points|Expression|Rules/i.test(n)) {
      return { role: 'body-text', label: 'Slide Body Texts' };
    }
    return { role: 'generic-text', label: 'Matching Text Boxes' };
  }

  if (clip.type === 'shape' || clip.type === 'overlay') {
    if (skKind === 'sketch-table') return { role: 'sketch-table', label: 'Sketch Tables' };
    if (skKind === 'sticky-note') return { role: 'sticky-note', label: 'Sticky Notes' };
    if (skKind === 'badge-pill') return { role: 'badge-pill', label: 'Topic Badge Pills' };
    if (skKind === 'cta-pill') return { role: 'cta-pill', label: 'CTA / Greeting Pills' };
    if (skKind === 'callout-banner' || skKind === 'before-after-card') {
      return { role: 'callout-card', label: 'Callout / Tip Banners' };
    }
    if (skKind === 'concept-card' || skKind === 'formula-card' || skKind === 'sketch-box' || skKind === 'rounded-rect') {
      return { role: 'content-card', label: 'Slide Card Boxes' };
    }
    return { role: 'generic-shape', label: 'Matching Shapes' };
  }

  if (clip.type === 'image') {
    return { role: 'diagram-image', label: 'Diagrams & Illustrations' };
  }
  return { role: 'generic-media', label: 'Media Clips' };
}

function extractOptionSlotLetter(clipName: string): string | null {
  const m = clipName.match(/^Q\d+\s+Option\s+([A-E])\b/i);
  return m ? m[1].toUpperCase() : null;
}

function isClipTargeted(
  candidate: Clip,
  source: Clip,
  sourceRole: ClipSemanticRole,
  scope: BulkTargetScope,
): boolean {
  if (candidate.id === source.id) return false;
  if (candidate.type === 'audio') return false;

  if (scope === 'all-text') {
    return candidate.type === 'text' && Boolean(candidate.textStyle);
  }
  if (scope === 'all-shapes') {
    return (candidate.type === 'shape' || candidate.type === 'overlay') && Boolean(candidate.shapeStyle);
  }

  const candRole = inferClipSemanticRole(candidate).role;
  if (candRole === sourceRole) return true;

  // Treat same-kind shapes when generic matches generic
  if (
    sourceRole === 'generic-shape' &&
    candRole === 'generic-shape' &&
    candidate.shapeStyle?.kind === source.shapeStyle?.kind
  ) {
    return true;
  }
  return false;
}

export function countMatchingClipsForBulk(
  project: Project,
  sourceClip: Clip,
  scope: BulkTargetScope,
): number {
  const sourceRole = inferClipSemanticRole(sourceClip).role;
  let count = 0;
  for (const c of project.clips) {
    if (isClipTargeted(c, sourceClip, sourceRole, scope)) count++;
  }
  return count;
}

/**
 * Applies selected property groups from `sourceClip` to matching clips across ALL scenes cleanly.
 * Preserves per-slide text content, MCQ option letters/states (`correct` green highlight vs neutral),
 * table rows, timeline events, startTimes, durations, and keyframes.
 */
export function applyStyleToMatchingClips(params: {
  project: Project;
  sourceClip: Clip;
  scope: BulkTargetScope;
  categories: BulkPropertyCategory[];
  includeCorrectOptionStates?: boolean;
}): { nextProject: Project; updatedCount: number } {
  const { project, sourceClip, scope, categories, includeCorrectOptionStates = false } = params;
  const catSet = new Set(categories);
  if (catSet.size === 0) return { nextProject: project, updatedCount: 0 };

  const sourceRole = inferClipSemanticRole(sourceClip).role;
  const sourceOptSlot = extractOptionSlotLetter(sourceClip.name);
  const sourceOptState = sourceClip.shapeStyle?.sketchMeta?.optionState;
  const isStackedMcqOption = sourceRole === 'mcq-option-card' || sourceRole === 'mcq-option-text';

  let updatedCount = 0;
  const nextClips = project.clips.map((c) => {
    if (!isClipTargeted(c, sourceClip, sourceRole, scope)) return c;

    let patched: Clip = { ...c };

    if (catSet.has('typography') && sourceClip.textStyle && patched.textStyle) {
      const sT = sourceClip.textStyle;
      patched = {
        ...patched,
        textStyle: {
          ...patched.textStyle,
          fontFamily: sT.fontFamily,
          fontSize: sT.fontSize,
          fontWeight: sT.fontWeight,
          color: sT.color,
          backgroundColor: sT.backgroundColor,
          backgroundPadding: sT.backgroundPadding,
          borderRadius: sT.borderRadius,
          textAlign: sT.textAlign,
          lineHeight: sT.lineHeight,
          letterSpacing: sT.letterSpacing,
          // NEVER overwrite per-slide text string!
          text: patched.textStyle.text,
        },
      };
    }

    if (catSet.has('boxStyle') && sourceClip.shapeStyle && patched.shapeStyle) {
      const sS = sourceClip.shapeStyle;
      const candOptState = patched.shapeStyle.sketchMeta?.optionState;
      // Preserve Answer Reveal green cards ('correct') when source is neutral/dimmed unless user explicitly includes them
      const preserveRevealColors =
        patched.shapeStyle.kind === 'mcq-option-card' &&
        candOptState === 'correct' &&
        sourceOptState !== 'correct' &&
        !includeCorrectOptionStates;

      patched = {
        ...patched,
        shapeStyle: {
          ...patched.shapeStyle,
          fill: preserveRevealColors ? patched.shapeStyle.fill : sS.fill,
          stroke: preserveRevealColors ? patched.shapeStyle.stroke : sS.stroke,
          strokeWidth: sS.strokeWidth,
          borderRadius: sS.borderRadius,
          sketchMeta: patched.shapeStyle.sketchMeta
            ? {
                ...patched.shapeStyle.sketchMeta,
                accentColor: preserveRevealColors
                  ? patched.shapeStyle.sketchMeta.accentColor
                  : (sS.sketchMeta?.accentColor ?? patched.shapeStyle.sketchMeta.accentColor),
                cardVariant: sS.sketchMeta?.cardVariant ?? patched.shapeStyle.sketchMeta.cardVariant,
                roughness: sS.sketchMeta?.roughness ?? patched.shapeStyle.sketchMeta.roughness,
                doubleStroke: sS.sketchMeta?.doubleStroke ?? patched.shapeStyle.sketchMeta.doubleStroke,
              }
            : undefined,
        },
      };
    }

    if (catSet.has('boxSize')) {
      patched = {
        ...patched,
        transform: {
          ...patched.transform,
          width: sourceClip.transform.width,
          height: sourceClip.transform.height,
          scale: sourceClip.transform.scale,
          rotation: sourceClip.transform.rotation,
          opacity: sourceClip.transform.opacity,
        },
      };
    }

    if (catSet.has('position')) {
      const candOptSlot = extractOptionSlotLetter(c.name);
      // For stacked MCQ options A/B/C/D: always align X; align Y ONLY when matching the exact slot (e.g. B -> B)!
      const allowY =
        !isStackedMcqOption || (sourceOptSlot !== null && candOptSlot === sourceOptSlot);
      patched = {
        ...patched,
        transform: {
          ...patched.transform,
          x: sourceClip.transform.x,
          y: allowY ? sourceClip.transform.y : patched.transform.y,
        },
      };
    }

    if (catSet.has('effects')) {
      patched = {
        ...patched,
        effects: {
          ...sourceClip.effects,
        },
      };
    }

    if (catSet.has('animation')) {
      patched = {
        ...patched,
        animation: {
          ...sourceClip.animation,
        } as Clip['animation'],
      };
    }

    updatedCount++;
    return patched;
  });

  return {
    nextProject: { ...project, clips: nextClips },
    updatedCount,
  };
}

export type SceneBulkField = 'paperTheme' | 'backgroundColor' | 'transitionIn' | 'mcqThemeId';

/**
 * Applies selected scene-level aesthetics (paper theme, background, transitions, or MCQ theme)
 * cleanly across every scene in the project while preserving custom text, positions, and A1 audio.
 */
export function applySceneStyleToAllScenes(params: {
  project: Project;
  fields: SceneBulkField[];
  paperTheme?: PaperTheme;
  backgroundColor?: string;
  transitionIn?: TransitionConfig;
  mcqThemeId?: McqThemeId;
}): { nextProject: Project; updatedScenes: number } {
  const { project, fields, paperTheme, backgroundColor, transitionIn, mcqThemeId } = params;
  const fieldSet = new Set(fields);
  if (fieldSet.size === 0 || project.scenes.length === 0) {
    return { nextProject: project, updatedScenes: 0 };
  }

  const mcqTheme = mcqThemeId ? MCQ_THEMES[mcqThemeId] : undefined;

  const nextScenes: Scene[] = project.scenes.map((sc, idx) => {
    let updated: Scene = { ...sc };
    if (fieldSet.has('paperTheme') && paperTheme !== undefined) {
      updated.paperTheme = paperTheme;
    }
    if (fieldSet.has('backgroundColor') && backgroundColor !== undefined) {
      updated.backgroundColor = backgroundColor;
    }
    if (fieldSet.has('transitionIn') && transitionIn !== undefined && idx > 0) {
      updated.transitionIn = { ...transitionIn };
    }
    if (fieldSet.has('mcqThemeId') && mcqTheme && sc.mcqMeta) {
      updated.mcqThemeId = mcqTheme.id;
      updated.paperTheme = mcqTheme.paperTheme;
      updated.backgroundColor = mcqTheme.backgroundColor;
      updated.backgroundAccent = mcqTheme.accentColor;
    }
    return updated;
  });

  let nextClips = project.clips;
  if (fieldSet.has('mcqThemeId') && mcqTheme) {
    const mcqSceneIds = new Set(nextScenes.filter((s) => Boolean(s.mcqMeta)).map((s) => s.id));
    nextClips = project.clips.map((c) => {
      if (!c.sceneId || !mcqSceneIds.has(c.sceneId)) return c;
      const role = inferClipSemanticRole(c).role;
      if (role === 'mcq-question-card' && c.shapeStyle) {
        return {
          ...c,
          shapeStyle: {
            ...c.shapeStyle,
            fill: mcqTheme.questionCardBg,
            stroke: mcqTheme.accentColor,
            sketchMeta: c.shapeStyle.sketchMeta
              ? { ...c.shapeStyle.sketchMeta, accentColor: mcqTheme.accentColor }
              : undefined,
          },
        };
      }
      if (role === 'mcq-question-text' && c.textStyle) {
        return { ...c, textStyle: { ...c.textStyle, color: mcqTheme.questionTextColor } };
      }
      if (role === 'mcq-option-card' && c.shapeStyle) {
        const optState = c.shapeStyle.sketchMeta?.optionState ?? 'neutral';
        return {
          ...c,
          shapeStyle: {
            ...c.shapeStyle,
            fill: optState === 'correct' ? mcqTheme.revealCorrectBg : mcqTheme.optionBg,
            stroke: optState === 'correct' ? mcqTheme.revealCorrectBorder : mcqTheme.optionBorder,
            sketchMeta: c.shapeStyle.sketchMeta
              ? { ...c.shapeStyle.sketchMeta, accentColor: mcqTheme.accentColor }
              : undefined,
          },
        };
      }
      if (role === 'mcq-option-text' && c.textStyle) {
        return { ...c, textStyle: { ...c.textStyle, color: mcqTheme.optionTextColor } };
      }
      if (role === 'mcq-explanation-card' && c.shapeStyle) {
        return {
          ...c,
          shapeStyle: {
            ...c.shapeStyle,
            fill: mcqTheme.explanationCardBg,
            stroke: mcqTheme.accentColor,
            sketchMeta: c.shapeStyle.sketchMeta
              ? { ...c.shapeStyle.sketchMeta, accentColor: mcqTheme.accentColor }
              : undefined,
          },
        };
      }
      if (role === 'mcq-badge' && c.shapeStyle && /^Q\d+\s+Header Badge/i.test(c.name)) {
        return {
          ...c,
          shapeStyle: {
            ...c.shapeStyle,
            fill: mcqTheme.badgeBg,
            stroke: mcqTheme.badgeBg,
            sketchMeta: c.shapeStyle.sketchMeta
              ? { ...c.shapeStyle.sketchMeta, accentColor: mcqTheme.badgeFg }
              : undefined,
          },
        };
      }
      if (role === 'mcq-scoreboard' && c.shapeStyle) {
        return {
          ...c,
          shapeStyle: {
            ...c.shapeStyle,
            fill: mcqTheme.headerBg,
            stroke: mcqTheme.accentColor,
            sketchMeta: c.shapeStyle.sketchMeta
              ? { ...c.shapeStyle.sketchMeta, accentColor: mcqTheme.accentColor }
              : undefined,
          },
        };
      }
      return c;
    });
  }

  return {
    nextProject: {
      ...project,
      scenes: nextScenes,
      clips: nextClips,
      mcqConfig:
        fieldSet.has('mcqThemeId') && mcqTheme && project.mcqConfig
          ? { ...project.mcqConfig, themeId: mcqTheme.id }
          : project.mcqConfig,
    },
    updatedScenes: nextScenes.length,
  };
}
