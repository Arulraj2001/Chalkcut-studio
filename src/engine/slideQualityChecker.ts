/**
 * Slide Quality Checker — Pre-Export & Review Validator.
 *
 * Inspects every generated/edited slide for:
 *  - Empty or incomplete slides
 *  - Incomplete sentences / clipped endings
 *  - Text overflow relative to box geometry
 *  - Unreadable tiny text (< 21px at 1080p)
 *  - Overlapping foreground elements (text-text or text-image collisions)
 *  - Missing image/audio/media assets
 *  - Repeated adjacent slide content
 *  - Excessive empty space (< 12% visual area coverage)
 */

import type { Clip, Project, Scene } from '../types/project';
import { buildProjectFromDeckPlan } from './notebookLayoutBuilder';
import type { GeneratedDeckPlan } from './textToSlidesEngine';

export type QualityIssueCategory =
  | 'empty-slide'
  | 'incomplete-sentence'
  | 'text-overflow'
  | 'tiny-text'
  | 'element-overlap'
  | 'missing-asset'
  | 'repeated-content'
  | 'excessive-empty-space';

export interface SlideQualityIssue {
  id: string;
  sceneId: string;
  sceneIndex: number;
  sceneTitle: string;
  severity: 'error' | 'warning';
  category: QualityIssueCategory;
  message: string;
  suggestion: string;
}

export interface ProjectQualityReport {
  totalScenes: number;
  errorCount: number;
  warningCount: number;
  passed: boolean;
  issues: SlideQualityIssue[];
}

function rectOf(clip: Clip) {
  const { x, y, width, height } = clip.transform;
  return {
    left: x - width / 2,
    right: x + width / 2,
    top: y - height / 2,
    bottom: y + height / 2,
    area: Math.max(1, width * height),
  };
}

function intersectionArea(a: ReturnType<typeof rectOf>, b: ReturnType<typeof rectOf>): number {
  const xOverlap = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const yOverlap = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return xOverlap * yOverlap;
}

function tokenJaccard(a: string, b: string): number {
  const tokA = new Set(a.toLowerCase().split(/\W+/).filter((w) => w.length > 2));
  const tokB = new Set(b.toLowerCase().split(/\W+/).filter((w) => w.length > 2));
  if (tokA.size === 0 || tokB.size === 0) return 0;
  let inter = 0;
  for (const w of tokA) if (tokB.has(w)) inter++;
  return inter / Math.max(tokA.size, tokB.size);
}

function isIncompleteEnding(text: string): boolean {
  const clean = text.trim();
  if (!clean || clean.length < 18) return false;
  if (/\.\.\.\s*$|…\s*$/.test(clean)) return true;
  if (/\b(?:and|or|the|a|an|of|to|in|for|with|from|by|as|that|which)$/i.test(clean)) return true;
  const openParens = (clean.match(/\(/g) || []).length;
  const closeParens = (clean.match(/\)/g) || []).length;
  return openParens > closeParens;
}

export function checkProjectSlideQuality(
  project: Project,
  assetUrlMap?: Record<string, string>,
): ProjectQualityReport {
  const issues: SlideQualityIssue[] = [];
  const scaleFactor = Math.min(project.settings.width, project.settings.height) / 1080;
  const minBodyFont = Math.max(15, Math.round(20 * scaleFactor));
  const canvasArea = Math.max(1, project.settings.width * project.settings.height);

  let prevSlideText = '';

  project.scenes.forEach((scene: Scene, idx: number) => {
    const sceneEnd = scene.startTime + scene.duration;
    const midTime = scene.startTime + scene.duration * 0.65;

    const sceneClips = project.clips.filter((c) => {
      if (c.sceneId === scene.id) return true;
      const cEnd = c.startTime + c.duration;
      return c.startTime < sceneEnd - 0.05 && cEnd > scene.startTime + 0.05;
    });

    const visualClips = sceneClips.filter((c) => c.type !== 'audio');
    const textClips = visualClips.filter((c) => c.type === 'text' && c.textStyle?.text.trim());
    const tableClips = visualClips.filter((c) => c.shapeStyle?.kind === 'sketch-table');

    // 1. Empty or incomplete slide
    if (visualClips.length === 0 || (textClips.length === 0 && tableClips.length === 0)) {
      issues.push({
        id: `q_${scene.id}_empty`,
        sceneId: scene.id,
        sceneIndex: idx,
        sceneTitle: scene.title,
        severity: 'error',
        category: 'empty-slide',
        message: 'Slide has no readable body text, table, or diagram elements.',
        suggestion: 'Add bullets, choose a richer layout, or remove this empty scene.',
      });
    }

    // 2. Repeated content across consecutive slides
    const combinedBody = textClips
      .filter((c) => !/header|title|badge|margin/i.test(c.name))
      .map((c) => c.textStyle?.text || '')
      .join(' ')
      .trim();
    if (prevSlideText && combinedBody && combinedBody.length > 35) {
      const sim = tokenJaccard(prevSlideText, combinedBody);
      if (sim > 0.84) {
        issues.push({
          id: `q_${scene.id}_dup`,
          sceneId: scene.id,
          sceneIndex: idx,
          sceneTitle: scene.title,
          severity: 'warning',
          category: 'repeated-content',
          message: 'Content closely repeats the previous slide.',
          suggestion: 'Merge duplicate slides or replace with distinct examples/recap points.',
        });
      }
    }
    if (combinedBody.length > 25) prevSlideText = combinedBody;

    // 3. Per-text checks: tiny text, incomplete sentences, potential text overflow
    for (const tc of textClips) {
      const ts = tc.textStyle!;
      const isSmallLabel = /badge|tag|label|margin|caption|stamp/i.test(tc.name);

      if (!isSmallLabel && ts.fontSize < minBodyFont) {
        issues.push({
          id: `q_${tc.id}_tiny`,
          sceneId: scene.id,
          sceneIndex: idx,
          sceneTitle: scene.title,
          severity: 'warning',
          category: 'tiny-text',
          message: `"${tc.name}" uses small ${ts.fontSize}px text (recommended >= ${minBodyFont}px).`,
          suggestion: 'Split dense text across two slides or raise font size in Properties.',
        });
      }

      if (!isSmallLabel && isIncompleteEnding(ts.text)) {
        issues.push({
          id: `q_${tc.id}_incomplete`,
          sceneId: scene.id,
          sceneIndex: idx,
          sceneTitle: scene.title,
          severity: 'warning',
          category: 'incomplete-sentence',
          message: `"${tc.name}" ends mid-phrase or with unmatched punctuation.`,
          suggestion: 'Edit the slide text so the thought finishes cleanly.',
        });
      }

      // Estimate rendered line count inside container box
      const usableW = Math.max(40, tc.transform.width - ts.backgroundPadding * 2);
      const charsPerLine = Math.max(8, usableW / (ts.fontSize * 0.56));
      let totalLines = 0;
      for (const para of ts.text.split('\n')) {
        totalLines += Math.max(1, Math.ceil(para.length / charsPerLine));
      }
      const neededHeight = totalLines * ts.fontSize * (ts.lineHeight || 1.28);
      if (neededHeight > tc.transform.height * 1.24) {
        issues.push({
          id: `q_${tc.id}_overflow`,
          sceneId: scene.id,
          sceneIndex: idx,
          sceneTitle: scene.title,
          severity: 'warning',
          category: 'text-overflow',
          message: `"${tc.name}" (${totalLines} est. lines) may overflow its ${Math.round(tc.transform.height)}px box.`,
          suggestion: 'Shorten points, split into 2 slides, or expand box height.',
        });
      }
    }

    // 4. Overlapping foreground elements at midpoint (text vs text or text vs image)
    const activeMid = visualClips.filter(
      (c) => midTime >= c.startTime && midTime < c.startTime + c.duration && (c.type === 'text' || c.type === 'image'),
    );
    for (let i = 0; i < activeMid.length; i++) {
      for (let j = i + 1; j < activeMid.length; j++) {
        const a = activeMid[i];
        const b = activeMid[j];
        const rA = rectOf(a);
        const rB = rectOf(b);
        const inter = intersectionArea(rA, rB);
        const minArea = Math.min(rA.area, rB.area);
        if (inter / minArea > 0.16) {
          issues.push({
            id: `q_${a.id}_${b.id}_overlap`,
            sceneId: scene.id,
            sceneIndex: idx,
            sceneTitle: scene.title,
            severity: 'warning',
            category: 'element-overlap',
            message: `"${a.name}" overlaps "${b.name}" visually.`,
            suggestion: 'Adjust layout or move/resize elements cleanly in Simple Scene Mode.',
          });
        }
      }
    }

    // 5. Bottom Caption Safe-Zone check when captions are enabled
    const capSettings = project.settings.captions;
    if (capSettings?.enabled && capSettings.position !== 'top') {
      const capTopBoundary = project.settings.height * 0.895;
      for (const vc of visualClips) {
        if (vc.type === 'text' || vc.shapeStyle?.kind === 'callout-banner' || vc.shapeStyle?.kind === 'sticky-note') {
          const r = rectOf(vc);
          if (r.bottom > capTopBoundary) {
            issues.push({
              id: `q_${vc.id}_caption_overlap`,
              sceneId: scene.id,
              sceneIndex: idx,
              sceneTitle: scene.title,
              severity: 'warning',
              category: 'element-overlap',
              message: `"${vc.name}" enters the bottom caption safe zone and may collide with subtitles.`,
              suggestion: 'Move the bottom card slightly upward or switch captions to top.',
            });
          }
        }
      }
    }

    // 6. Missing media assets
    if (assetUrlMap) {
      for (const clip of sceneClips) {
        if (
          (clip.type === 'image' || clip.type === 'video' || clip.type === 'audio') &&
          clip.assetId &&
          !assetUrlMap[clip.assetId] &&
          !clip.inlineSourceUrl
        ) {
          issues.push({
            id: `q_${clip.id}_missing`,
            sceneId: scene.id,
            sceneIndex: idx,
            sceneTitle: scene.title,
            severity: 'error',
            category: 'missing-asset',
            message: `Media asset for "${clip.name}" is unavailable.`,
            suggestion: 'Re-attach the image/audio clip or regenerate slide voice-over.',
          });
        }
      }
    }

    // 6. Excessive empty space check
    const coveredArea = visualClips.reduce((sum, c) => sum + c.transform.width * c.transform.height, 0);
    if (visualClips.length > 0 && coveredArea / canvasArea < 0.08 && scene.layoutKind !== 'outro-cta') {
      issues.push({
        id: `q_${scene.id}_sparse`,
        sceneId: scene.id,
        sceneIndex: idx,
        sceneTitle: scene.title,
        severity: 'warning',
        category: 'excessive-empty-space',
        message: 'Slide looks overly sparse (< 8% visual coverage).',
        suggestion: 'Switch to Diagram Focal or add an illustration / example point.',
      });
    }
  });

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  return {
    totalScenes: project.scenes.length,
    errorCount,
    warningCount,
    passed: errorCount === 0,
    issues,
  };
}

/**
 * Evaluates a GeneratedDeckPlan (before voice synthesis) by materializing its exact layout
 * clips cleanly in memory so users see overflow/overlap/completeness alerts during Step 2 Review.
 */
export function checkDeckPlanQuality(plan: GeneratedDeckPlan): ProjectQualityReport {
  const previewProj = buildProjectFromDeckPlan({
    plan,
    aspectRatio: '16:9',
    fps: 30,
    language: 'en',
    interSlidePauseSec: 0.4,
  });
  return checkProjectSlideQuality(previewProj);
}
