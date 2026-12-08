import {
  ASPECT_RATIO_DIMENSIONS,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_TRACKS,
  DEFAULT_VISUAL_EFFECTS,
  type AspectRatio,
  type Clip,
  type Project,
  type Scene,
} from '../types/project';
import { createId, recalculateSceneTimings } from '../engine/timelineMath';

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

export interface BuiltInIllustration {
  id: string;
  name: string;
  category: 'science' | 'math' | 'history' | 'general';
  dataUrl: string;
}

export const EDUCATIONAL_ILLUSTRATIONS: BuiltInIllustration[] = [
  {
    id: 'ill_atom',
    name: 'Atom Model',
    category: 'science',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" fill="none">
        <ellipse cx="120" cy="120" rx="96" ry="38" stroke="#2563EB" stroke-width="6" transform="rotate(30 120 120)"/>
        <ellipse cx="120" cy="120" rx="96" ry="38" stroke="#0EA5E9" stroke-width="6" transform="rotate(-30 120 120)"/>
        <ellipse cx="120" cy="120" rx="96" ry="38" stroke="#6366F1" stroke-width="6" transform="rotate(90 120 120)"/>
        <circle cx="120" cy="120" r="22" fill="#2563EB"/>
        <circle cx="204" cy="168" r="9" fill="#0EA5E9"/>
        <circle cx="48" cy="78" r="9" fill="#6366F1"/>
        <circle cx="120" cy="24" r="9" fill="#2563EB"/>
      </svg>
    `),
  },
  {
    id: 'ill_leaf',
    name: 'Photosynthesis Leaf',
    category: 'science',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" fill="none">
        <path d="M40 200C40 100 110 40 200 40C200 130 140 200 40 200Z" fill="#DCFCE7" stroke="#16A34A" stroke-width="8" stroke-linejoin="round"/>
        <path d="M40 200L178 62" stroke="#15803D" stroke-width="6" stroke-linecap="round"/>
        <path d="M90 150L90 104M128 112L128 78M112 128L154 128" stroke="#15803D" stroke-width="5" stroke-linecap="round"/>
        <circle cx="56" cy="56" r="20" fill="#FDE047" stroke="#EAB308" stroke-width="5"/>
      </svg>
    `),
  },
  {
    id: 'ill_triangle',
    name: 'Right Triangle Proof',
    category: 'math',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 220" fill="none">
        <polygon points="40,180 40,40 220,180" fill="#EFF6FF" stroke="#2563EB" stroke-width="7" stroke-linejoin="round"/>
        <rect x="40" y="152" width="28" height="28" fill="none" stroke="#2563EB" stroke-width="5"/>
        <text x="16" y="118" fill="#1E293B" font-family="sans-serif" font-size="24" font-weight="700">a</text>
        <text x="122" y="208" fill="#1E293B" font-family="sans-serif" font-size="24" font-weight="700">b</text>
        <text x="138" y="96" fill="#2563EB" font-family="sans-serif" font-size="24" font-weight="700">c</text>
      </svg>
    `),
  },
  {
    id: 'ill_chart',
    name: 'Growth Bar Chart',
    category: 'math',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 220" fill="none">
        <line x1="30" y1="190" x2="236" y2="190" stroke="#334155" stroke-width="6" stroke-linecap="round"/>
        <line x1="30" y1="190" x2="30" y2="30" stroke="#334155" stroke-width="6" stroke-linecap="round"/>
        <rect x="54" y="128" width="36" height="58" rx="6" fill="#93C5FD"/>
        <rect x="110" y="92" width="36" height="94" rx="6" fill="#3B82F6"/>
        <rect x="166" y="48" width="36" height="138" rx="6" fill="#1D4ED8"/>
      </svg>
    `),
  },
  {
    id: 'ill_globe',
    name: 'World Geography Globe',
    category: 'history',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" fill="none">
        <circle cx="120" cy="120" r="88" fill="#E0F2FE" stroke="#0284C7" stroke-width="7"/>
        <ellipse cx="120" cy="120" rx="44" ry="88" stroke="#0284C7" stroke-width="5"/>
        <line x1="32" y1="120" x2="208" y2="120" stroke="#0284C7" stroke-width="5"/>
        <path d="M46 78C90 92 150 92 194 78" stroke="#0284C7" stroke-width="4"/>
        <path d="M46 162C90 148 150 148 194 162" stroke="#0284C7" stroke-width="4"/>
      </svg>
    `),
  },
  {
    id: 'ill_lightbulb',
    name: 'Key Idea Bulb',
    category: 'general',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" fill="none">
        <path d="M120 34C82 34 54 62 54 98C54 122 68 140 84 154C90 160 92 168 92 176H148C148 168 150 160 156 154C172 140 186 122 186 98C186 62 158 34 120 34Z" fill="#FEF3C7" stroke="#D97706" stroke-width="7" stroke-linejoin="round"/>
        <rect x="94" y="182" width="52" height="14" rx="6" fill="#94A3B8"/>
        <rect x="102" y="202" width="36" height="12" rx="6" fill="#64748B"/>
      </svg>
    `),
  },
  {
    id: 'ill_book',
    name: 'Open Textbook',
    category: 'general',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 200" fill="none">
        <path d="M24 44C68 32 108 42 130 62C152 42 192 32 236 44V166C192 154 152 162 130 180C108 162 68 154 24 166V44Z" fill="#FFFFFF" stroke="#2563EB" stroke-width="7" stroke-linejoin="round"/>
        <line x1="130" y1="62" x2="130" y2="180" stroke="#2563EB" stroke-width="5"/>
        <line x1="48" y1="84" x2="108" y2="92" stroke="#94A3B8" stroke-width="6" stroke-linecap="round"/>
        <line x1="48" y1="112" x2="108" y2="120" stroke="#94A3B8" stroke-width="6" stroke-linecap="round"/>
        <line x1="152" y1="92" x2="212" y2="84" stroke="#94A3B8" stroke-width="6" stroke-linecap="round"/>
        <line x1="152" y1="120" x2="212" y2="112" stroke="#94A3B8" stroke-width="6" stroke-linecap="round"/>
      </svg>
    `),
  },
  {
    id: 'ill_check',
    name: 'Quiz Checkmark',
    category: 'general',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 220" fill="none">
        <circle cx="110" cy="110" r="84" fill="#DCFCE7" stroke="#16A34A" stroke-width="8"/>
        <path d="M70 112L98 140L154 80" stroke="#15803D" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    `),
  },
  {
    id: 'ill_cpu',
    name: 'CPU & Hardware Bus',
    category: 'science',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" fill="none">
        <rect x="64" y="64" width="112" height="112" rx="16" fill="#CCFBF1" stroke="#0F766E" stroke-width="7"/>
        <rect x="88" y="88" width="64" height="64" rx="8" fill="#FFFFFF" stroke="#0D9488" stroke-width="4"/>
        <text x="120" y="128" text-anchor="middle" fill="#115E59" font-family="sans-serif" font-size="24" font-weight="800">CPU</text>
        <path d="M90 36V64M120 36V64M150 36V64M90 176V204M120 176V204M150 176V204M36 90H64M36 120H64M36 150H64M176 90H204M176 120H204M176 150H204" stroke="#0F766E" stroke-width="7" stroke-linecap="round"/>
      </svg>
    `),
  },
  {
    id: 'ill_network',
    name: 'Network Nodes',
    category: 'science',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" fill="none">
        <line x1="120" y1="62" x2="60" y2="176" stroke="#2563EB" stroke-width="6"/>
        <line x1="120" y1="62" x2="180" y2="176" stroke="#2563EB" stroke-width="6"/>
        <line x1="60" y1="176" x2="180" y2="176" stroke="#0D9488" stroke-width="6"/>
        <circle cx="120" cy="62" r="26" fill="#DBEAFE" stroke="#1D4ED8" stroke-width="6"/>
        <circle cx="60" cy="176" r="24" fill="#CCFBF1" stroke="#0F766E" stroke-width="6"/>
        <circle cx="180" cy="176" r="24" fill="#FEF3C7" stroke="#D97706" stroke-width="6"/>
      </svg>
    `),
  },
  {
    id: 'ill_shield',
    name: 'Cyber Defense Shield',
    category: 'science',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" fill="none">
        <path d="M120 32L196 64V124C196 168 162 200 120 214C78 200 44 168 44 124V64L120 32Z" fill="#DCFCE7" stroke="#16A34A" stroke-width="7" stroke-linejoin="round"/>
        <path d="M90 122L112 144L154 98" stroke="#15803D" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    `),
  },
  {
    id: 'ill_grammar',
    name: 'Grammar Sentence Tag',
    category: 'general',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" fill="none">
        <rect x="28" y="88" width="184" height="58" rx="14" fill="#EEF2FF" stroke="#4338CA" stroke-width="6"/>
        <rect x="44" y="42" width="66" height="32" rx="16" fill="#FDE68A" stroke="#D97706" stroke-width="4"/>
        <text x="77" y="64" text-anchor="middle" fill="#78350F" font-family="sans-serif" font-size="14" font-weight="800">NOUN</text>
        <rect x="128" y="42" width="68" height="32" rx="16" fill="#DCFCE7" stroke="#16A34A" stroke-width="4"/>
        <text x="162" y="64" text-anchor="middle" fill="#14532D" font-family="sans-serif" font-size="14" font-weight="800">VERB</text>
        <text x="120" y="124" text-anchor="middle" fill="#312E81" font-family="sans-serif" font-size="22" font-weight="800">A + B</text>
      </svg>
    `),
  },
  {
    id: 'ill_compass',
    name: 'Logic & Direction Compass',
    category: 'math',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" fill="none">
        <circle cx="120" cy="120" r="84" fill="#FFFBEB" stroke="#B45309" stroke-width="7"/>
        <polygon points="120,48 138,120 120,104 102,120" fill="#DC2626"/>
        <polygon points="120,192 138,120 120,136 102,120" fill="#334155"/>
        <text x="120" y="42" text-anchor="middle" fill="#DC2626" font-family="sans-serif" font-size="18" font-weight="800">N</text>
        <text x="120" y="220" text-anchor="middle" fill="#334155" font-family="sans-serif" font-size="18" font-weight="800">S</text>
      </svg>
    `),
  },
  {
    id: 'ill_venn',
    name: 'Syllogism Venn',
    category: 'math',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" fill="none">
        <circle cx="94" cy="120" r="58" fill="#DBEAFE" fill-opacity="0.7" stroke="#2563EB" stroke-width="6"/>
        <circle cx="146" cy="120" r="58" fill="#FDE68A" fill-opacity="0.65" stroke="#D97706" stroke-width="6"/>
        <text x="72" y="126" text-anchor="middle" fill="#1E3A8A" font-family="sans-serif" font-size="20" font-weight="800">A</text>
        <text x="168" y="126" text-anchor="middle" fill="#78350F" font-family="sans-serif" font-size="20" font-weight="800">B</text>
      </svg>
    `),
  },
  {
    id: 'ill_formula',
    name: 'Equation & Algebra',
    category: 'math',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" fill="none">
        <rect x="28" y="54" width="184" height="132" rx="18" fill="#F5F3FF" stroke="#6D28D9" stroke-width="7"/>
        <text x="120" y="128" text-anchor="middle" fill="#4C1D95" font-family="sans-serif" font-size="36" font-weight="800">x² + y</text>
        <text x="120" y="160" text-anchor="middle" fill="#6D28D9" font-family="sans-serif" font-size="16" font-weight="700">SOLVE STEP BY STEP</text>
      </svg>
    `),
  },
  {
    id: 'ill_polity',
    name: 'Government & Pillars',
    category: 'history',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" fill="none">
        <polygon points="120,38 36,84 204,84" fill="#FED7AA" stroke="#9A3412" stroke-width="6" stroke-linejoin="round"/>
        <rect x="54" y="84" width="24" height="88" fill="#FFFFFF" stroke="#9A3412" stroke-width="5"/>
        <rect x="108" y="84" width="24" height="88" fill="#FFFFFF" stroke="#9A3412" stroke-width="5"/>
        <rect x="162" y="84" width="24" height="88" fill="#FFFFFF" stroke="#9A3412" stroke-width="5"/>
        <rect x="34" y="172" width="172" height="24" rx="6" fill="#9A3412"/>
      </svg>
    `),
  },
  {
    id: 'ill_timeline',
    name: 'Historical Timeline',
    category: 'history',
    dataUrl: svgToDataUrl(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" fill="none">
        <line x1="28" y1="120" x2="212" y2="120" stroke="#9A3412" stroke-width="7" stroke-linecap="round"/>
        <circle cx="58" cy="120" r="16" fill="#FEF3C7" stroke="#9A3412" stroke-width="5"/>
        <circle cx="120" cy="120" r="16" fill="#DBEAFE" stroke="#1D4ED8" stroke-width="5"/>
        <circle cx="182" cy="120" r="16" fill="#DCFCE7" stroke="#15803D" stroke-width="5"/>
      </svg>
    `),
  },
];

export type SceneTemplateKind =
  | 'title'
  | 'definition'
  | 'explanation'
  | 'steps'
  | 'comparison'
  | 'quiz'
  | 'summary'
  | 'outro-cta';

export interface SceneTemplateOption {
  kind: SceneTemplateKind;
  name: string;
  description: string;
  accent: string;
}

export const SCENE_TEMPLATES: SceneTemplateOption[] = [
  { kind: 'title', name: 'Title Slide', description: 'Lesson title, subtitle & divider', accent: '#2563EB' },
  { kind: 'definition', name: 'Definition Slide', description: 'Key term highlight card & formula', accent: '#0284C7' },
  { kind: 'explanation', name: 'Explanation Slide', description: 'Concept text paired with visual illustration', accent: '#059669' },
  { kind: 'steps', name: 'Step-by-Step Process', description: '3 numbered sequential stages', accent: '#7C3AED' },
  { kind: 'comparison', name: 'Comparison Slide', description: 'Side-by-side two-column contrast', accent: '#D97706' },
  { kind: 'quiz', name: 'Quiz Slide', description: 'Question prompt with 3 answer choices', accent: '#DC2626' },
  { kind: 'summary', name: 'Summary Slide', description: 'Key takeaways checklist recap', accent: '#0F766E' },
  { kind: 'outro-cta', name: 'Outro CTA (Like · Sub)', description: 'Closing Like, Subscribe & Comment screen', accent: '#DC2626' },
];

export function makeTextClip(params: {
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
  color?: string;
  backgroundColor?: string;
  backgroundPadding?: number;
  borderRadius?: number;
  textAlign?: 'left' | 'center' | 'right';
  fontFamily?: string;
  preset?: Clip['animation']['preset'];
}): Clip {
  return {
    id: createId('clip'),
    trackId: 'V3',
    sceneId: params.sceneId,
    type: 'text',
    name: params.name,
    startTime: params.startTime,
    duration: params.duration,
    trimStart: 0,
    transform: {
      x: params.x,
      y: params.y,
      width: params.width,
      height: params.height,
      scale: 1,
      rotation: 0,
      opacity: 1,
      crop: { top: 0, right: 0, bottom: 0, left: 0 },
    },
    textStyle: {
      text: params.text,
      fontFamily: params.fontFamily ?? '"Plus Jakarta Sans", sans-serif',
      fontSize: params.fontSize,
      fontWeight: params.fontWeight ?? 700,
      color: params.color ?? '#0f172a',
      backgroundColor: params.backgroundColor ?? 'transparent',
      backgroundPadding: params.backgroundPadding ?? 18,
      borderRadius: params.borderRadius ?? 14,
      textAlign: params.textAlign ?? 'center',
      lineHeight: 1.25,
      letterSpacing: 0,
    },
    animation: {
      preset: params.preset ?? 'fade-in',
      duration: 0.6,
      easing: 'ease-out',
    },
    effects: { ...DEFAULT_VISUAL_EFFECTS },
    keyframes: [],
    audio: { ...DEFAULT_AUDIO_SETTINGS },
  };
}

export function makeShapeClip(params: {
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
  stroke?: string;
  strokeWidth?: number;
  borderRadius?: number;
  trackId?: 'V1' | 'V2' | 'V4';
  sketchMeta?: NonNullable<Clip['shapeStyle']>['sketchMeta'];
}): Clip {
  return {
    id: createId('clip'),
    trackId: params.trackId ?? 'V2',
    sceneId: params.sceneId,
    type: 'shape',
    name: params.name,
    startTime: params.startTime,
    duration: params.duration,
    trimStart: 0,
    transform: {
      x: params.x,
      y: params.y,
      width: params.width,
      height: params.height,
      scale: 1,
      rotation: 0,
      opacity: 1,
      crop: { top: 0, right: 0, bottom: 0, left: 0 },
    },
    shapeStyle: {
      kind: params.kind,
      fill: params.fill,
      stroke: params.stroke ?? '#cbd5e1',
      strokeWidth: params.strokeWidth ?? 0,
      borderRadius: params.borderRadius ?? 20,
      sketchMeta: params.sketchMeta,
    },
    animation: { preset: 'fade', duration: 0.45, easing: 'ease-out' },
    effects: { ...DEFAULT_VISUAL_EFFECTS },
    keyframes: [],
    audio: { ...DEFAULT_AUDIO_SETTINGS },
  };
}

export function makeIllustrationClip(params: {
  sceneId: string;
  name: string;
  dataUrl: string;
  startTime: number;
  duration: number;
  x: number;
  y: number;
  width: number;
  height: number;
  preset?: Clip['animation']['preset'];
}): Clip {
  return {
    id: createId('clip'),
    trackId: 'V2',
    sceneId: params.sceneId,
    type: 'image',
    name: params.name,
    startTime: params.startTime,
    duration: params.duration,
    trimStart: 0,
    inlineSourceUrl: params.dataUrl,
    transform: {
      x: params.x,
      y: params.y,
      width: params.width,
      height: params.height,
      scale: 1,
      rotation: 0,
      opacity: 1,
      crop: { top: 0, right: 0, bottom: 0, left: 0 },
    },
    animation: { preset: params.preset ?? 'zoom', duration: 0.65, easing: 'ease-out' },
    effects: { ...DEFAULT_VISUAL_EFFECTS },
    keyframes: [],
    audio: { ...DEFAULT_AUDIO_SETTINGS },
  };
}

export function buildSceneFromTemplate(
  kind: SceneTemplateKind,
  startTime: number,
  order: number,
  width: number,
  height: number,
  overrides?: { title?: string; heading?: string; body?: string; illustrationId?: string; accent?: string },
): { scene: Scene; clips: Clip[] } {
  const sceneId = createId('scene');
  const duration = 5;
  const cx = width / 2;
  const cy = height / 2;
  const scaleFactor = Math.min(width, height) / 1080;
  const fs = (n: number) => Math.round(n * scaleFactor);
  const accent = overrides?.accent ?? '#2563EB';

  const scene: Scene = {
    id: sceneId,
    title: overrides?.title ?? SCENE_TEMPLATES.find((t) => t.kind === kind)?.name ?? 'New Scene',
    order,
    startTime,
    duration,
    backgroundColor: '#FFFFFF',
    backgroundAccent: accent,
    layoutKind: kind === 'outro-cta' ? 'outro-cta' : undefined,
    transitionIn: { type: order === 0 ? 'none' : 'crossfade', duration: order === 0 ? 0 : 0.5 },
  };

  const clips: Clip[] = [];
  const ill =
    EDUCATIONAL_ILLUSTRATIONS.find((i) => i.id === overrides?.illustrationId) ??
    EDUCATIONAL_ILLUSTRATIONS[0];

  switch (kind) {
    case 'title': {
      clips.push(
        makeShapeClip({
          sceneId,
          name: 'Accent Divider',
          kind: 'divider',
          startTime,
          duration,
          x: cx,
          y: cy - height * 0.14,
          width: width * 0.12,
          height: 10,
          fill: accent,
        }),
        makeTextClip({
          sceneId,
          name: 'Lesson Title',
          text: overrides?.heading ?? 'Understanding the Core Concept',
          startTime,
          duration,
          x: cx,
          y: cy - height * 0.02,
          width: width * 0.78,
          height: height * 0.22,
          fontSize: fs(82),
          fontWeight: 800,
          preset: 'slide-in',
        }),
        makeTextClip({
          sceneId,
          name: 'Lesson Subtitle',
          text: overrides?.body ?? 'A clear, visual lesson broken down step by step',
          startTime: startTime + 0.3,
          duration: duration - 0.3,
          x: cx,
          y: cy + height * 0.14,
          width: width * 0.68,
          height: height * 0.12,
          fontSize: fs(38),
          fontWeight: 500,
          color: '#475569',
          fontFamily: '"DM Sans", sans-serif',
          preset: 'fade-in',
        }),
      );
      break;
    }
    case 'definition': {
      clips.push(
        makeShapeClip({
          sceneId,
          name: 'Definition Card',
          kind: 'rounded-rect',
          startTime,
          duration,
          x: cx,
          y: cy + height * 0.03,
          width: width * 0.78,
          height: height * 0.52,
          fill: '#F8FAFC',
          stroke: '#E2E8F0',
          strokeWidth: 3,
          borderRadius: 28,
        }),
        makeTextClip({
          sceneId,
          name: 'Term Header',
          text: overrides?.heading ?? 'Key Definition',
          startTime,
          duration,
          x: cx,
          y: cy - height * 0.12,
          width: width * 0.68,
          height: height * 0.12,
          fontSize: fs(64),
          color: accent,
          preset: 'pop-up',
        }),
        makeTextClip({
          sceneId,
          name: 'Definition Body',
          text:
            overrides?.body ??
            'A clear, memorable statement explaining the term in everyday language with its key formula or rule.',
          startTime: startTime + 0.25,
          duration: duration - 0.25,
          x: cx,
          y: cy + height * 0.08,
          width: width * 0.66,
          height: height * 0.24,
          fontSize: fs(40),
          fontWeight: 500,
          color: '#1E293B',
          fontFamily: '"DM Sans", sans-serif',
          preset: 'word-reveal',
        }),
      );
      break;
    }
    case 'explanation': {
      const isPortrait = height > width;
      clips.push(
        makeIllustrationClip({
          sceneId,
          name: ill.name,
          dataUrl: ill.dataUrl,
          startTime,
          duration,
          x: isPortrait ? cx : width * 0.73,
          y: isPortrait ? height * 0.3 : cy,
          width: isPortrait ? width * 0.48 : width * 0.34,
          height: isPortrait ? width * 0.48 : height * 0.56,
          preset: 'zoom',
        }),
        makeTextClip({
          sceneId,
          name: 'Concept Heading',
          text: overrides?.heading ?? 'How It Works',
          startTime,
          duration,
          x: isPortrait ? cx : width * 0.3,
          y: isPortrait ? height * 0.56 : height * 0.34,
          width: isPortrait ? width * 0.82 : width * 0.46,
          height: height * 0.12,
          fontSize: fs(62),
          textAlign: isPortrait ? 'center' : 'left',
          preset: 'slide-in',
        }),
        makeTextClip({
          sceneId,
          name: 'Concept Explanation',
          text:
            overrides?.body ??
            'Visual cues paired with short phrases help learners retain complex ideas up to twice as effectively.',
          startTime: startTime + 0.25,
          duration: duration - 0.25,
          x: isPortrait ? cx : width * 0.3,
          y: isPortrait ? height * 0.72 : height * 0.55,
          width: isPortrait ? width * 0.82 : width * 0.46,
          height: height * 0.26,
          fontSize: fs(36),
          fontWeight: 400,
          color: '#334155',
          fontFamily: '"DM Sans", sans-serif',
          textAlign: isPortrait ? 'center' : 'left',
          preset: 'fade-in',
        }),
      );
      break;
    }
    case 'steps': {
      clips.push(
        makeTextClip({
          sceneId,
          name: 'Steps Title',
          text: overrides?.heading ?? 'Three Simple Steps',
          startTime,
          duration,
          x: cx,
          y: height * 0.18,
          width: width * 0.8,
          height: height * 0.12,
          fontSize: fs(60),
          preset: 'fade-in',
        }),
        makeShapeClip({
          sceneId,
          name: 'Step 1 Card',
          kind: 'rounded-rect',
          startTime: startTime + 0.15,
          duration: duration - 0.15,
          x: width * 0.22,
          y: cy + height * 0.08,
          width: width * 0.24,
          height: height * 0.44,
          fill: '#EFF6FF',
          stroke: '#BFDBFE',
          strokeWidth: 3,
        }),
        makeTextClip({
          sceneId,
          name: 'Step 1 Text',
          text: '01\nObserve the input',
          startTime: startTime + 0.2,
          duration: duration - 0.2,
          x: width * 0.22,
          y: cy + height * 0.08,
          width: width * 0.21,
          height: height * 0.26,
          fontSize: fs(34),
          color: '#1E3A8A',
          preset: 'slide-in',
        }),
        makeShapeClip({
          sceneId,
          name: 'Step 2 Card',
          kind: 'rounded-rect',
          startTime: startTime + 0.55,
          duration: duration - 0.55,
          x: cx,
          y: cy + height * 0.08,
          width: width * 0.24,
          height: height * 0.44,
          fill: '#F0FDF4',
          stroke: '#BBF7D0',
          strokeWidth: 3,
        }),
        makeTextClip({
          sceneId,
          name: 'Step 2 Text',
          text: '02\nApply the rule',
          startTime: startTime + 0.6,
          duration: duration - 0.6,
          x: cx,
          y: cy + height * 0.08,
          width: width * 0.21,
          height: height * 0.26,
          fontSize: fs(34),
          color: '#14532D',
          preset: 'slide-in',
        }),
        makeShapeClip({
          sceneId,
          name: 'Step 3 Card',
          kind: 'rounded-rect',
          startTime: startTime + 0.95,
          duration: duration - 0.95,
          x: width * 0.78,
          y: cy + height * 0.08,
          width: width * 0.24,
          height: height * 0.44,
          fill: '#FEF3C7',
          stroke: '#FDE68A',
          strokeWidth: 3,
        }),
        makeTextClip({
          sceneId,
          name: 'Step 3 Text',
          text: '03\nVerify result',
          startTime: startTime + 1.0,
          duration: duration - 1.0,
          x: width * 0.78,
          y: cy + height * 0.08,
          width: width * 0.21,
          height: height * 0.26,
          fontSize: fs(34),
          color: '#78350F',
          preset: 'slide-in',
        }),
      );
      break;
    }
    case 'comparison': {
      clips.push(
        makeTextClip({
          sceneId,
          name: 'Comparison Heading',
          text: overrides?.heading ?? 'Side-by-Side Comparison',
          startTime,
          duration,
          x: cx,
          y: height * 0.16,
          width: width * 0.8,
          height: height * 0.12,
          fontSize: fs(58),
          preset: 'fade-in',
        }),
        makeShapeClip({
          sceneId,
          name: 'Left Panel',
          kind: 'rounded-rect',
          startTime,
          duration,
          x: width * 0.28,
          y: cy + height * 0.08,
          width: width * 0.38,
          height: height * 0.56,
          fill: '#F8FAFC',
          stroke: '#CBD5E1',
          strokeWidth: 3,
        }),
        makeShapeClip({
          sceneId,
          name: 'Right Panel',
          kind: 'rounded-rect',
          startTime,
          duration,
          x: width * 0.72,
          y: cy + height * 0.08,
          width: width * 0.38,
          height: height * 0.56,
          fill: '#EFF6FF',
          stroke: '#93C5FD',
          strokeWidth: 3,
        }),
        makeTextClip({
          sceneId,
          name: 'Concept A',
          text: 'Concept A\n• Primary feature\n• Typical example',
          startTime: startTime + 0.2,
          duration: duration - 0.2,
          x: width * 0.28,
          y: cy + height * 0.08,
          width: width * 0.32,
          height: height * 0.4,
          fontSize: fs(36),
          textAlign: 'left',
          preset: 'fade-in',
        }),
        makeTextClip({
          sceneId,
          name: 'Concept B',
          text: 'Concept B\n• Key difference\n• Real-world use',
          startTime: startTime + 0.4,
          duration: duration - 0.4,
          x: width * 0.72,
          y: cy + height * 0.08,
          width: width * 0.32,
          height: height * 0.4,
          fontSize: fs(36),
          color: '#1E3A8A',
          textAlign: 'left',
          preset: 'fade-in',
        }),
      );
      break;
    }
    case 'quiz': {
      clips.push(
        makeTextClip({
          sceneId,
          name: 'Quiz Question',
          text: overrides?.heading ?? 'Quick Check: Which factor drives this process?',
          startTime,
          duration,
          x: cx,
          y: height * 0.24,
          width: width * 0.8,
          height: height * 0.16,
          fontSize: fs(52),
          preset: 'slide-in',
        }),
        makeTextClip({
          sceneId,
          name: 'Option A',
          text: 'A. Sunlight & Carbon Dioxide',
          startTime: startTime + 0.3,
          duration: duration - 0.3,
          x: cx,
          y: height * 0.48,
          width: width * 0.62,
          height: height * 0.1,
          fontSize: fs(36),
          backgroundColor: '#DCFCE7',
          color: '#166534',
          preset: 'pop-up',
        }),
        makeTextClip({
          sceneId,
          name: 'Option B',
          text: 'B. Nitrogen Gas Alone',
          startTime: startTime + 0.55,
          duration: duration - 0.55,
          x: cx,
          y: height * 0.64,
          width: width * 0.62,
          height: height * 0.1,
          fontSize: fs(36),
          backgroundColor: '#F1F5F9',
          color: '#334155',
          preset: 'fade-in',
        }),
        makeTextClip({
          sceneId,
          name: 'Option C',
          text: 'C. Pure Thermal Conduction',
          startTime: startTime + 0.8,
          duration: duration - 0.8,
          x: cx,
          y: height * 0.8,
          width: width * 0.62,
          height: height * 0.1,
          fontSize: fs(36),
          backgroundColor: '#F1F5F9',
          color: '#334155',
          preset: 'fade-in',
        }),
      );
      break;
    }
    case 'summary': {
      clips.push(
        makeIllustrationClip({
          sceneId,
          name: 'Checkmark',
          dataUrl: EDUCATIONAL_ILLUSTRATIONS[7].dataUrl,
          startTime,
          duration,
          x: cx,
          y: height * 0.22,
          width: fs(150),
          height: fs(150),
          preset: 'pop-up',
        }),
        makeTextClip({
          sceneId,
          name: 'Summary Title',
          text: overrides?.heading ?? 'Key Takeaways',
          startTime: startTime + 0.15,
          duration: duration - 0.15,
          x: cx,
          y: height * 0.42,
          width: width * 0.72,
          height: height * 0.12,
          fontSize: fs(60),
          preset: 'fade-in',
        }),
        makeTextClip({
          sceneId,
          name: 'Summary Points',
          text:
            overrides?.body ??
            '1. Remember the core principle\n2. Practice with a real example\n3. Review the quick quiz to lock it in',
          startTime: startTime + 0.35,
          duration: duration - 0.35,
          x: cx,
          y: height * 0.68,
          width: width * 0.72,
          height: height * 0.3,
          fontSize: fs(36),
          fontWeight: 500,
          color: '#334155',
          fontFamily: '"DM Sans", sans-serif',
          preset: 'slide-in',
        }),
      );
      break;
    }
    case 'outro-cta': {
      clips.push(
        makeTextClip({
          sceneId,
          name: 'Outro Heading',
          text: overrides?.heading ?? 'Thanks for Learning!',
          startTime,
          duration,
          x: cx,
          y: height * 0.2,
          width: width * 0.8,
          height: height * 0.14,
          fontSize: fs(68),
          color: '#0F172A',
          preset: 'slide-in',
        }),
        makeTextClip({
          sceneId,
          name: 'Outro Subtitle',
          text: overrides?.body ?? 'If this lesson helped you, support & keep practicing:',
          startTime: startTime + 0.15,
          duration: duration - 0.15,
          x: cx,
          y: height * 0.33,
          width: width * 0.76,
          height: height * 0.1,
          fontSize: fs(34),
          fontWeight: 500,
          color: '#475569',
          fontFamily: '"DM Sans", sans-serif',
          preset: 'fade-in',
        }),
        makeShapeClip({
          sceneId,
          name: 'Like CTA Pill',
          kind: 'cta-pill',
          startTime: startTime + 0.3,
          duration: duration - 0.3,
          x: width * 0.23,
          y: height * 0.57,
          width: width * 0.24,
          height: height * 0.13,
          fill: '#EFF6FF',
          stroke: '#2563EB',
          strokeWidth: 3,
          trackId: 'V4',
          sketchMeta: { seed: 951, ctaKind: 'like', badgeText: 'LIKE THIS LESSON' },
        }),
        makeShapeClip({
          sceneId,
          name: 'Comment CTA Pill',
          kind: 'cta-pill',
          startTime: startTime + 0.55,
          duration: duration - 0.55,
          x: cx,
          y: height * 0.57,
          width: width * 0.24,
          height: height * 0.13,
          fill: '#FFFBEB',
          stroke: '#D97706',
          strokeWidth: 3,
          trackId: 'V4',
          sketchMeta: { seed: 952, ctaKind: 'comment', badgeText: 'COMMENT BELOW' },
        }),
        makeShapeClip({
          sceneId,
          name: 'Subscribe CTA Pill',
          kind: 'cta-pill',
          startTime: startTime + 0.8,
          duration: duration - 0.8,
          x: width * 0.77,
          y: height * 0.57,
          width: width * 0.24,
          height: height * 0.13,
          fill: '#DC2626',
          stroke: '#991B1B',
          strokeWidth: 3,
          trackId: 'V4',
          sketchMeta: { seed: 953, ctaKind: 'subscribe', badgeText: 'SUBSCRIBE' },
        }),
      );
      break;
    }
  }

  return { scene, clips };
}

export interface ProjectTemplateBlueprint {
  id: string;
  name: string;
  category: string;
  description: string;
  aspectRatio: AspectRatio;
  accent: string;
  sceneCount: number;
  build: (aspectRatio?: AspectRatio) => Project;
}

export function createEmptyProject(params: {
  name: string;
  aspectRatio: AspectRatio;
  fps: number;
  backgroundColor: string;
  resolutionScale?: '1080p' | '720p';
}): Project {
  const dims = ASPECT_RATIO_DIMENSIONS[params.aspectRatio];
  const width = params.resolutionScale === '720p' ? Math.round((dims.width * 2) / 3) : dims.width;
  const height = params.resolutionScale === '720p' ? Math.round((dims.height * 2) / 3) : dims.height;
  const now = Date.now();

  const first = buildSceneFromTemplate('title', 0, 0, width, height, {
    title: 'Intro Slide',
    heading: params.name || 'New Educational Video',
    body: 'Edit this text or add media, shapes, and voice narration',
  });
  first.scene.backgroundColor = params.backgroundColor;

  return {
    id: createId('proj'),
    schemaVersion: 1,
    name: params.name.trim() || 'Untitled Lesson',
    description: 'Created in ChalkCut Studio',
    createdAt: now,
    updatedAt: now,
    settings: {
      width,
      height,
      fps: params.fps || 30,
      aspectRatio: params.aspectRatio,
      backgroundColor: params.backgroundColor || '#FFFFFF',
      defaultExportResolution: params.resolutionScale ?? '1080p',
      defaultLanguage: 'en',
    },
    scenes: [first.scene],
    tracks: DEFAULT_TRACKS.map((t) => ({ ...t })),
    clips: first.clips,
    assetIds: [],
  };
}

function buildMultiSceneProject(
  name: string,
  description: string,
  aspectRatio: AspectRatio,
  accent: string,
  specs: Array<{
    kind: SceneTemplateKind;
    title: string;
    heading: string;
    body?: string;
    illustrationId?: string;
  }>,
): Project {
  const dims = ASPECT_RATIO_DIMENSIONS[aspectRatio];
  const now = Date.now();
  const scenes: Scene[] = [];
  const clips: Clip[] = [];
  let cursor = 0;

  specs.forEach((spec, index) => {
    const built = buildSceneFromTemplate(spec.kind, cursor, index, dims.width, dims.height, {
      title: spec.title,
      heading: spec.heading,
      body: spec.body,
      illustrationId: spec.illustrationId,
      accent,
    });
    scenes.push(built.scene);
    clips.push(...built.clips);
    cursor += built.scene.duration;
  });

  return {
    id: createId('proj'),
    schemaVersion: 1,
    name,
    description,
    createdAt: now,
    updatedAt: now,
    settings: {
      width: dims.width,
      height: dims.height,
      fps: 30,
      aspectRatio,
      backgroundColor: '#FFFFFF',
      defaultExportResolution: '1080p',
      defaultLanguage: 'en',
    },
    scenes: recalculateSceneTimings(scenes),
    tracks: DEFAULT_TRACKS.map((t) => ({ ...t })),
    clips,
    assetIds: [],
  };
}

export const PROJECT_TEMPLATES: ProjectTemplateBlueprint[] = [
  {
    id: 'tpl_science',
    name: 'Science Lesson: Photosynthesis',
    category: 'Science',
    description: '4-scene biology explainer with leaf diagram, formula, and quick check quiz.',
    aspectRatio: '16:9',
    accent: '#16A34A',
    sceneCount: 4,
    build: (ar = '16:9') =>
      buildMultiSceneProject(
        'Science Lesson: Photosynthesis',
        'How green plants convert sunlight into chemical energy',
        ar,
        '#16A34A',
        [
          { kind: 'title', title: 'Intro', heading: 'How Photosynthesis Works', body: '6CO₂ + 6H₂O + Light → C₆H₁₂O₆ + 6O₂' },
          { kind: 'explanation', title: 'Chloroplasts', heading: 'Capturing Sunlight', body: 'Chlorophyll pigments inside plant leaves absorb red and blue light to split water molecules.', illustrationId: 'ill_leaf' },
          { kind: 'quiz', title: 'Quick Check', heading: 'Which inputs are required for photosynthesis?' },
          { kind: 'summary', title: 'Recap', heading: 'Lesson Summary', body: '1. Light energy powers glucose synthesis\n2. Oxygen is released as a byproduct\n3. Essential foundation of Earth’s food web' },
        ],
      ),
  },
  {
    id: 'tpl_math',
    name: 'Math Explanation: Pythagoras',
    category: 'Mathematics',
    description: 'Visual proof of a² + b² = c² with triangle diagram and 3-step example.',
    aspectRatio: '16:9',
    accent: '#2563EB',
    sceneCount: 3,
    build: (ar = '16:9') =>
      buildMultiSceneProject(
        'Pythagorean Theorem Explained',
        'Visual right-triangle proof and step-by-step calculation',
        ar,
        '#2563EB',
        [
          { kind: 'title', title: 'Title', heading: 'The Pythagorean Theorem', body: 'a² + b² = c² for every right-angled triangle' },
          { kind: 'explanation', title: 'Visual Model', heading: 'Sides of a Right Triangle', body: 'Legs a and b meet at 90°. The longest side opposite the right angle is the hypotenuse c.', illustrationId: 'ill_triangle' },
          { kind: 'steps', title: 'Solve Example', heading: 'Find Hypotenuse for 3 and 4' },
        ],
      ),
  },
  {
    id: 'tpl_history',
    name: 'History Lesson: Trade Routes',
    category: 'History',
    description: 'World geography and historical comparison slide deck.',
    aspectRatio: '16:9',
    accent: '#D97706',
    sceneCount: 3,
    build: (ar = '16:9') =>
      buildMultiSceneProject(
        'Ancient Maritime & Silk Routes',
        'How trade connected India, East Asia, and the Mediterranean',
        ar,
        '#D97706',
        [
          { kind: 'title', title: 'Opening', heading: 'Ancient Global Trade Routes', body: 'Connecting ideas, spices, textiles, and astronomy across continents' },
          { kind: 'explanation', title: 'Geography', heading: 'Monsoon Winds & Harbors', body: 'Seasonal Indian Ocean monsoon winds enabled reliable two-way maritime voyages.', illustrationId: 'ill_globe' },
          { kind: 'comparison', title: 'Land vs Sea', heading: 'Overland Silk Road vs Maritime Route' },
        ],
      ),
  },
  {
    id: 'tpl_language',
    name: 'Language Learning: Multilingual',
    category: 'Language',
    description: 'English, Tamil (தமிழ்) and Hindi (हिन्दी) phrase builder with clean typography.',
    aspectRatio: '16:9',
    accent: '#7C3AED',
    sceneCount: 3,
    build: (ar = '16:9') =>
      buildMultiSceneProject(
        'Daily Greetings: EN / தமிழ் / हिन्दी',
        'Multilingual vocabulary cards for Tamil, Hindi, and English learners',
        ar,
        '#7C3AED',
        [
          { kind: 'title', title: 'Intro', heading: 'Everyday Greetings', body: 'Hello  ·  வணக்கம் (Vanakkam)  ·  नमस्ते (Namaste)' },
          { kind: 'definition', title: 'Phrase Card', heading: 'வணக்கம்  /  नमस्ते', body: 'A respectful greeting used at any time of day in Tamil and Hindi.' },
          { kind: 'summary', title: 'Practice', heading: 'Speak Out Loud', body: '1. Listen to the voice narration\n2. Repeat each syllable slowly\n3. Use it in a real conversation today' },
        ],
      ),
  },
  {
    id: 'tpl_tutorial',
    name: 'Step-by-Step Software Tutorial',
    category: 'Tutorial',
    description: 'Clean walkthrough structure for how-to guides and classroom demos.',
    aspectRatio: '16:9',
    accent: '#0284C7',
    sceneCount: 3,
    build: (ar = '16:9') =>
      buildMultiSceneProject(
        'Quick How-To Tutorial',
        'Structured walkthrough template',
        ar,
        '#0284C7',
        [
          { kind: 'title', title: 'Intro', heading: 'How to Build Better Study Notes', body: 'A 3-step repeatable workflow' },
          { kind: 'steps', title: 'Workflow', heading: 'Follow These Three Steps' },
          { kind: 'summary', title: 'Wrap-up', heading: 'Ready to Practice' },
        ],
      ),
  },
  {
    id: 'tpl_explainer',
    name: 'Concept Explainer Short (9:16)',
    category: 'Explainer',
    description: 'Vertical 9:16 micro-lesson optimized for mobile learners and shorts.',
    aspectRatio: '9:16',
    accent: '#059669',
    sceneCount: 3,
    build: (ar = '9:16') =>
      buildMultiSceneProject(
        '60-Second Concept Explainer',
        'Vertical mobile-first educational explainer',
        ar,
        '#059669',
        [
          { kind: 'title', title: 'Hook', heading: 'Why Do Atoms Bond?', body: 'Explained in 15 seconds' },
          { kind: 'explanation', title: 'Visual', heading: 'Electron Shells', body: 'Atoms share or transfer outer electrons to reach a stable shell.', illustrationId: 'ill_atom' },
          { kind: 'summary', title: 'Takeaway', heading: 'Remember This' },
        ],
      ),
  },
  {
    id: 'tpl_presentation',
    name: 'Classroom Presentation Deck',
    category: 'Presentation',
    description: 'Structured lecture deck with data visual and key takeaways.',
    aspectRatio: '16:9',
    accent: '#0F172A',
    sceneCount: 3,
    build: (ar = '16:9') =>
      buildMultiSceneProject(
        'Classroom Lecture Deck',
        'Clean presentation slides ready for voiceover',
        ar,
        '#2563EB',
        [
          { kind: 'title', title: 'Cover', heading: 'Data Literacy Fundamentals', body: 'Reading charts accurately without bias' },
          { kind: 'explanation', title: 'Chart', heading: 'Check the Y-Axis Baseline', body: 'Truncated axes can exaggerate small differences in bar charts.', illustrationId: 'ill_chart' },
          { kind: 'summary', title: 'Key Rules', heading: '3 Questions for Every Chart' },
        ],
      ),
  },
  {
    id: 'tpl_quiz',
    name: 'Interactive Classroom Quiz',
    category: 'Quiz',
    description: 'Question-and-answer revision video for active recall.',
    aspectRatio: '16:9',
    accent: '#DC2626',
    sceneCount: 3,
    build: (ar = '16:9') =>
      buildMultiSceneProject(
        'Active Recall Quiz',
        'Interactive multiple-choice revision video',
        ar,
        '#DC2626',
        [
          { kind: 'title', title: 'Quiz Intro', heading: 'Quick Knowledge Check', body: 'Pause the video before each answer appears' },
          { kind: 'quiz', title: 'Question 1', heading: 'Which organelle produces cellular ATP?' },
          { kind: 'summary', title: 'Score & Review', heading: 'Great Job Completing the Quiz' },
        ],
      ),
  },
  {
    id: 'tpl_step_lesson',
    name: 'Step-by-Step Micro Lesson',
    category: 'Step-by-Step',
    description: 'Square 1:1 lesson layout for social feeds and LMS embeds.',
    aspectRatio: '1:1',
    accent: '#0F766E',
    sceneCount: 3,
    build: (ar = '1:1') =>
      buildMultiSceneProject(
        'Step-by-Step Problem Solving',
        'Square 1:1 guided lesson format',
        ar,
        '#0F766E',
        [
          { kind: 'title', title: 'Intro', heading: 'Problem Solving Blueprint', body: 'Break any tough question into small wins' },
          { kind: 'steps', title: 'Method', heading: 'The 3-Stage Framework' },
          { kind: 'summary', title: 'Recap', heading: 'Apply It Today' },
        ],
      ),
  },
];
