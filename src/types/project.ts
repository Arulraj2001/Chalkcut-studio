export type AspectRatio = '16:9' | '9:16' | '1:1';

export type EditorMode = 'simple' | 'timeline';

export type TrackKind = 'video' | 'audio';

export type TrackRole =
  | 'V1'
  | 'V2'
  | 'V3'
  | 'V4'
  | 'A1'
  | 'A2'
  | 'A3';

export type ClipType =
  | 'video'
  | 'image'
  | 'text'
  | 'shape'
  | 'overlay'
  | 'audio';

export type SubjectDomain =
  | 'general'
  | 'computer-science'
  | 'mathematics'
  | 'science'
  | 'history'
  | 'geography'
  | 'economics'
  | 'reasoning'
  | 'english'
  | 'data-interpretation'
  | 'quantitative'
  | 'general-awareness';

export type SlideIntent =
  | 'intro'
  | 'definition'
  | 'concept'
  | 'process'
  | 'comparison'
  | 'formula'
  | 'example'
  | 'diagram-explanation'
  | 'question'
  | 'quiz'
  | 'summary';

export type ShapeKind =
  | 'rectangle'
  | 'rounded-rect'
  | 'circle'
  | 'callout'
  | 'arrow'
  | 'divider'
  | 'sketch-box'
  | 'sketch-circle'
  | 'sketch-arrow'
  | 'sketch-underline'
  | 'highlighter'
  | 'sticky-note'
  | 'sketch-table'
  | 'stamp'
  | 'concept-card'
  | 'badge-pill'
  | 'formula-card'
  | 'callout-banner'
  | 'keycap'
  | 'timeline-axis'
  | 'before-after-card'
  | 'cta-pill'
  | 'countdown-ring'
  | 'countdown-bar'
  | 'mcq-option-card'
  | 'scoreboard-card';

export type PaperTheme = 'clean' | 'spiral-lined' | 'spiral-dotgrid' | 'study-spread';

export type SlideLayoutKind =
  | 'title'
  | 'definition'
  | 'explanation'
  | 'steps'
  | 'comparison'
  | 'quiz'
  | 'summary'
  | 'two-column-sketch'
  | 'mind-map'
  | 'sketch-table'
  | 'quiz-circle'
  | 'sticky-recap'
  | 'steps-flow'
  | 'formula-board'
  | 'chart-insight'
  | 'diagram-focal'
  | 'timeline-track'
  | 'sentence-breakdown'
  | 'before-after'
  | 'grid-puzzle'
  | 'worked-example'
  | 'qa-card'
  | 'outro-cta'
  | 'mcq-stage'
  | 'mcq-score-summary';

export type EasingType =
  | 'linear'
  | 'ease-in'
  | 'ease-out'
  | 'ease-in-out'
  | 'smooth';

export type TextAnimationPreset =
  | 'none'
  | 'fade-in'
  | 'fade-out'
  | 'typewriter'
  | 'slide-in'
  | 'zoom-in'
  | 'pop-up'
  | 'word-reveal';

export type MediaAnimationPreset =
  | 'none'
  | 'fade'
  | 'zoom'
  | 'pan'
  | 'slide'
  | 'ken-burns'
  | 'draw-on'
  | 'highlight-wipe';

export type TransitionType =
  | 'none'
  | 'crossfade'
  | 'fade-black'
  | 'slide'
  | 'push'
  | 'zoom'
  | 'wipe';

export type KeyframeProperty =
  | 'x'
  | 'y'
  | 'scale'
  | 'rotation'
  | 'opacity'
  | 'volume';

export interface Keyframe {
  id: string;
  /** Time offset in seconds relative to clip startTime */
  time: number;
  property: KeyframeProperty;
  value: number;
  easing: EasingType;
}

export interface ClipCrop {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ClipTransform {
  /** Center X in canvas pixels (0 .. project.width) */
  x: number;
  /** Center Y in canvas pixels (0 .. project.height) */
  y: number;
  /** Element box width in canvas pixels */
  width: number;
  /** Element box height in canvas pixels */
  height: number;
  scale: number;
  rotation: number;
  opacity: number;
  crop: ClipCrop;
}

export interface TextStyle {
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: 400 | 500 | 600 | 700 | 800;
  color: string;
  backgroundColor: string;
  backgroundPadding: number;
  borderRadius: number;
  textAlign: 'left' | 'center' | 'right';
  lineHeight: number;
  letterSpacing: number;
}

export interface SketchMetadata {
  seed: number;
  roughness?: number;
  doubleStroke?: boolean;
  arrowDirection?: 'right' | 'left' | 'down' | 'up' | 'curved-down' | 'curved-right';
  tableRows?: string[][];
  tableHeaderColor?: string;
  stampText?: string;
  stickyFold?: boolean;
  tiltDeg?: number;
  badgeText?: string;
  accentColor?: string;
  cardTitle?: string;
  cardVariant?: 'default' | 'warning' | 'incorrect' | 'correct' | 'shortcut';
  timelineEvents?: Array<{ year: string; label: string }>;
  ctaKind?: 'welcome' | 'like' | 'subscribe' | 'comment' | 'share';
  timerTotalSec?: number;
  timerStyle?: 'ring' | 'bar';
  timerWarningSec?: number;
  timerCompleteLabel?: string;
  optionLetter?: string;
  optionState?: 'neutral' | 'correct' | 'incorrect' | 'dimmed';
  scoreSummary?: {
    totalQuestions: number;
    pointsPerCorrect: number;
    negativeMark: number;
    maxScore: number;
    questionIndex?: number;
  };
}

export interface ShapeStyle {
  kind: ShapeKind;
  fill: string;
  stroke: string;
  strokeWidth: number;
  borderRadius: number;
  sketchMeta?: SketchMetadata;
}

export interface VisualEffects {
  blur: number; // 0..20 px
  brightness: number; // 0..200 %
  contrast: number; // 0..200 %
  saturation: number; // 0..200 %
  grayscale: number; // 0..100 %
  shadow: boolean;
  shadowColor: string;
  shadowBlur: number;
  frameDecoration?: 'none' | 'taped' | 'paperclip' | 'sketch-border';
}

export interface ClipAnimation {
  preset: TextAnimationPreset | MediaAnimationPreset;
  duration: number; // seconds
  easing: EasingType;
}

export interface AudioSettings {
  volume: number; // 0..1.5
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  muted: boolean;
  loop: boolean;
}

export interface TtsTimedSegment {
  /** Clean display text for this spoken clause/sentence */
  text: string;
  /** Exact relative start offset in seconds from audio clip start (t = 0 of asset) */
  startOffsetSec: number;
  /** Exact relative end offset in seconds from audio clip start (t = 0 of asset) */
  endOffsetSec: number;
}

export interface TtsMetadata {
  text: string;
  voiceId: string;
  engine: 'piper-onnx' | 'synthesized-fallback' | 'gemini-cloud-tts' | 'kokoro-onnx' | 'human-recording';
  generatedAt: number;
  speakingSpeed?: number;
  /** Exact acoustic phrase timings captured during TTS synthesis for drift-free captions */
  segments?: TtsTimedSegment[];
}

export interface TransitionConfig {
  type: TransitionType;
  duration: number; // seconds
}

export interface Clip {
  id: string;
  trackId: TrackRole;
  /** Optional scene anchor to keep Simple Scene Mode and Timeline Mode synced */
  sceneId?: string;
  type: ClipType;
  name: string;
  /** Start time in project seconds */
  startTime: number;
  /** Visible duration in project seconds */
  duration: number;
  /** Source media trim start in seconds */
  trimStart: number;
  /** Source media trim end in seconds (optional cap) */
  trimEnd?: number;
  /** Local MediaAsset reference */
  assetId?: string;
  /** Built-in inline SVG / data URL fallback for templates & illustrations */
  inlineSourceUrl?: string;
  transform: ClipTransform;
  textStyle?: TextStyle;
  shapeStyle?: ShapeStyle;
  animation: ClipAnimation;
  effects: VisualEffects;
  keyframes: Keyframe[];
  audio: AudioSettings;
  ttsMeta?: TtsMetadata;
}

export interface Track {
  id: TrackRole;
  label: string;
  subtitle: string;
  kind: TrackKind;
  order: number;
  muted: boolean;
  locked: boolean;
  hidden: boolean;
}

export interface SlideAnnotationPoint {
  x: number; // normalized 0..1 of slide width
  y: number; // normalized 0..1 of slide height
  t: number; // seconds relative to scene start
}

export type AnnotationTool =
  | 'pen'
  | 'highlighter'
  | 'laser'
  | 'arrow'
  | 'rect'
  | 'circle'
  | 'underline';

export interface SlideAnnotationStroke {
  id: string;
  tool: AnnotationTool;
  color: string;
  width: number; // relative px @ 1920w
  opacity: number;
  points: SlideAnnotationPoint[];
  fadeAfterSec?: number; // used by laser pointer
}

export interface BrandKitSettings {
  enabled: boolean;
  channelName: string;
  teacherName: string;
  primaryColor: string;
  accentColor: string;
  logoDataUrl?: string;
  watermarkPosition: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  watermarkOpacity: number;
  defaultYoutubeFooter: string;
}

export interface Scene {
  id: string;
  title: string;
  order: number;
  /** Computed startTime in seconds based on preceding scenes */
  startTime: number;
  /** Scene length in seconds */
  duration: number;
  backgroundColor: string;
  backgroundAccent?: string;
  transitionIn: TransitionConfig;
  notes?: string;
  paperTheme?: PaperTheme;
  marginNote?: string;
  layoutKind?: SlideLayoutKind;
  subject?: SubjectDomain;
  intent?: SlideIntent;
  sectionGroup?: string;
  slideNumber?: number;
  totalSlides?: number;
  narrationScript?: string;
  narrationPauseAfter?: number;
  narrationClipId?: string;
  mcqMeta?: McqQuestionItem;
  mcqThemeId?: McqThemeId;
  mcqTimerStyle?: 'ring' | 'bar';
  annotations?: SlideAnnotationStroke[];
}

export type McqThemeId =
  | 'competitive-exam'
  | 'classroom-quiz'
  | 'current-challenge'
  | 'notebook-quiz'
  | 'minimal-professional'
  | 'fast-revision';

export interface McqStageFlags {
  intro: boolean;
  questionAndOptions: boolean;
  countdown: boolean;
  answerReveal: boolean;
  explanation: boolean;
  extraPoints: boolean;
}

export interface McqScoringConfig {
  enabled: boolean;
  pointsPerCorrect: number;
  negativeMark: number;
  showRunningBadge: boolean;
  includeScoreSummary: boolean;
}

export interface McqQuestionItem {
  id: string;
  question: string;
  options: string[];
  correctOptionIndex: number | null;
  answerStatus: 'verified' | 'missing' | 'ambiguous';
  timerSeconds: number;
  tickSound: boolean;
  finalBeepSec: number;
  voiceTimeWarning: boolean;
  explanation: string;
  shortcutOrTrick: string;
  extraExamFact: string;
  formulaOrStep: string;
  subject: SubjectDomain;
  stages: McqStageFlags;
}

export interface McqDeckConfig {
  themeId: McqThemeId;
  timerStyle: 'ring' | 'bar';
  defaultTimerSeconds: number;
  scoring: McqScoringConfig;
}

export type CaptionStyle = 'pill' | 'subtitle-bar' | 'highlight';

export interface CaptionSettings {
  enabled: boolean;
  style: CaptionStyle;
  position: 'bottom' | 'top';
  fontSize: 'sm' | 'md' | 'lg';
}

export interface ProjectSettings {
  width: number;
  height: number;
  fps: number;
  aspectRatio: AspectRatio;
  backgroundColor: string;
  defaultExportResolution: '1080p' | '720p';
  defaultLanguage: 'en' | 'ta' | 'hi';
  captions?: CaptionSettings;
}

export interface Project {
  id: string;
  schemaVersion: number;
  name: string;
  description: string;
  createdAt: number;
  updatedAt: number;
  settings: ProjectSettings;
  scenes: Scene[];
  tracks: Track[];
  clips: Clip[];
  assetIds: string[];
  mcqConfig?: McqDeckConfig;
}

export type MediaAssetType = 'image' | 'video' | 'audio' | 'illustration';

export interface MediaAsset {
  id: string;
  name: string;
  fileName: string;
  type: MediaAssetType;
  category: 'uploads' | 'narration' | 'music' | 'sfx' | 'illustrations';
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
  duration?: number;
  storageBackend: 'opfs' | 'indexeddb' | 'inline';
  storageKey: string;
  thumbnailDataUrl?: string;
  createdAt: number;
}

export interface EmbeddedAssetPayload {
  asset: MediaAsset;
  dataUrl?: string;
}

export interface PortableProjectBundle {
  format: 'chalkcut-project-bundle';
  schemaVersion: number;
  exportedAt: number;
  project: Project;
  assets: EmbeddedAssetPayload[];
}

export const ASPECT_RATIO_DIMENSIONS: Record<AspectRatio, { width: number; height: number; label: string }> = {
  '16:9': { width: 1920, height: 1080, label: '16:9 Widescreen (1920 × 1080)' },
  '9:16': { width: 1080, height: 1920, label: '9:16 Vertical Short (1080 × 1920)' },
  '1:1': { width: 1080, height: 1080, label: '1:1 Square (1080 × 1080)' },
};

export const DEFAULT_VISUAL_EFFECTS: VisualEffects = {
  blur: 0,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  grayscale: 0,
  shadow: false,
  shadowColor: 'rgba(15, 23, 42, 0.28)',
  shadowBlur: 24,
};

export const DEFAULT_CAPTION_SETTINGS: CaptionSettings = {
  enabled: false,
  style: 'pill',
  position: 'bottom',
  fontSize: 'md',
};

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  volume: 1,
  fadeIn: 0,
  fadeOut: 0,
  muted: false,
  loop: false,
};

export const DEFAULT_TRACKS: Track[] = [
  { id: 'V4', label: 'V4', subtitle: 'Overlays', kind: 'video', order: 0, muted: false, locked: false, hidden: false },
  { id: 'V3', label: 'V3', subtitle: 'Text', kind: 'video', order: 1, muted: false, locked: false, hidden: false },
  { id: 'V2', label: 'V2', subtitle: 'Images', kind: 'video', order: 2, muted: false, locked: false, hidden: false },
  { id: 'V1', label: 'V1', subtitle: 'Video & BG', kind: 'video', order: 3, muted: false, locked: false, hidden: false },
  { id: 'A1', label: 'A1', subtitle: 'Narration', kind: 'audio', order: 4, muted: false, locked: false, hidden: false },
  { id: 'A2', label: 'A2', subtitle: 'Music', kind: 'audio', order: 5, muted: false, locked: false, hidden: false },
  { id: 'A3', label: 'A3', subtitle: 'SFX', kind: 'audio', order: 6, muted: false, locked: false, hidden: false },
];

export const AVAILABLE_FONTS = [
  { label: 'Plus Jakarta Sans', value: '"Plus Jakarta Sans", sans-serif' },
  { label: 'DM Sans', value: '"DM Sans", sans-serif' },
  { label: 'Caveat (Handwritten)', value: '"Caveat", "Kalam", cursive' },
  { label: 'Patrick Hand (Notebook)', value: '"Patrick Hand", "Kalam", cursive' },
  { label: 'Kalam (Marker / हिन्दी)', value: '"Kalam", "Noto Sans Devanagari", cursive' },
  { label: 'JetBrains Mono', value: '"JetBrains Mono", monospace' },
  { label: 'Noto Sans Tamil', value: '"Noto Sans Tamil", "DM Sans", sans-serif' },
  { label: 'Noto Sans Devanagari', value: '"Noto Sans Devanagari", "DM Sans", sans-serif' },
  { label: 'Georgia Serif', value: 'Georgia, serif' },
];
