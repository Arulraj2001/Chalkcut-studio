import type { McqThemeId, PaperTheme } from '../types/project';

export interface McqThemeSpec {
  id: McqThemeId;
  name: string;
  tagline: string;
  paperTheme: PaperTheme;
  backgroundColor: string;
  accentColor: string;
  headerBg: string;
  headerFg: string;
  questionCardBg: string;
  questionTextColor: string;
  optionBg: string;
  optionBorder: string;
  optionTextColor: string;
  revealCorrectBg: string;
  revealCorrectBorder: string;
  explanationCardBg: string;
  tipNoteBg: string;
  badgeBg: string;
  badgeFg: string;
  preferSketchShapes: boolean;
}

export const MCQ_THEMES: Record<McqThemeId, McqThemeSpec> = {
  'competitive-exam': {
    id: 'competitive-exam',
    name: 'Competitive Exam',
    tagline: 'Sharp navy & gold UPSC/SSC/Banking mock hall theme',
    paperTheme: 'clean',
    backgroundColor: '#F1F5F9',
    accentColor: '#1E3A8A',
    headerBg: '#0F172A',
    headerFg: '#FACC15',
    questionCardBg: '#FFFFFF',
    questionTextColor: '#0F172A',
    optionBg: '#FFFFFF',
    optionBorder: '#CBD5E1',
    optionTextColor: '#0F172A',
    revealCorrectBg: '#DCFCE7',
    revealCorrectBorder: '#16A34A',
    explanationCardBg: '#EFF6FF',
    tipNoteBg: '#FEF3C7',
    badgeBg: '#1E3A8A',
    badgeFg: '#FFFFFF',
    preferSketchShapes: false,
  },
  'classroom-quiz': {
    id: 'classroom-quiz',
    name: 'Classroom Quiz',
    tagline: 'Engaging emerald & warm chalk classroom board style',
    paperTheme: 'clean',
    backgroundColor: '#ECFEFF',
    accentColor: '#0F766E',
    headerBg: '#115E59',
    headerFg: '#FFFFFF',
    questionCardBg: '#FFFFFF',
    questionTextColor: '#0F172A',
    optionBg: '#FFFFFF',
    optionBorder: '#99F6E4',
    optionTextColor: '#0F172A',
    revealCorrectBg: '#DCFCE7',
    revealCorrectBorder: '#15803D',
    explanationCardBg: '#F0FDFA',
    tipNoteBg: '#FEF08A',
    badgeBg: '#0F766E',
    badgeFg: '#FFFFFF',
    preferSketchShapes: false,
  },
  'current-challenge': {
    id: 'current-challenge',
    name: 'Current Challenge',
    tagline: 'High-energy vibrant royal indigo challenge card style',
    paperTheme: 'spiral-lined',
    backgroundColor: '#FAF6EB',
    accentColor: '#4338CA',
    headerBg: '#4338CA',
    headerFg: '#FFFFFF',
    questionCardBg: '#FFFFFF',
    questionTextColor: '#0F172A',
    optionBg: '#FFFFFF',
    optionBorder: '#C7D2FE',
    optionTextColor: '#0F172A',
    revealCorrectBg: '#DCFCE7',
    revealCorrectBorder: '#16A34A',
    explanationCardBg: '#EEF2FF',
    tipNoteBg: '#FDE68A',
    badgeBg: '#4338CA',
    badgeFg: '#FFFFFF',
    preferSketchShapes: true,
  },
  'notebook-quiz': {
    id: 'notebook-quiz',
    name: 'Notebook Quiz',
    tagline: 'Spiral dotgrid notebook with hand-drawn ink & sticky tips',
    paperTheme: 'spiral-dotgrid',
    backgroundColor: '#FAF6EB',
    accentColor: '#1D4ED8',
    headerBg: '#DC2626',
    headerFg: '#FFFFFF',
    questionCardBg: '#FFFDF7',
    questionTextColor: '#0F172A',
    optionBg: '#FFFFFF',
    optionBorder: '#1E293B',
    optionTextColor: '#0F172A',
    revealCorrectBg: '#DCFCE7',
    revealCorrectBorder: '#15803D',
    explanationCardBg: '#EFF6FF',
    tipNoteBg: '#FEF08A',
    badgeBg: '#1D4ED8',
    badgeFg: '#FFFFFF',
    preferSketchShapes: true,
  },
  'minimal-professional': {
    id: 'minimal-professional',
    name: 'Minimal Professional',
    tagline: 'Clean distraction-free editorial white & slate layout',
    paperTheme: 'clean',
    backgroundColor: '#FFFFFF',
    accentColor: '#2563EB',
    headerBg: '#F8FAFC',
    headerFg: '#0F172A',
    questionCardBg: '#F8FAFC',
    questionTextColor: '#0F172A',
    optionBg: '#FFFFFF',
    optionBorder: '#E2E8F0',
    optionTextColor: '#1E293B',
    revealCorrectBg: '#DCFCE7',
    revealCorrectBorder: '#16A34A',
    explanationCardBg: '#F8FAFC',
    tipNoteBg: '#FEF9C3',
    badgeBg: '#0F172A',
    badgeFg: '#FFFFFF',
    preferSketchShapes: false,
  },
  'fast-revision': {
    id: 'fast-revision',
    name: 'Fast Revision',
    tagline: 'Bold amber & punchy flash-drill layout for rapid sprints',
    paperTheme: 'clean',
    backgroundColor: '#FFFBEB',
    accentColor: '#B45309',
    headerBg: '#B45309',
    headerFg: '#FFFFFF',
    questionCardBg: '#FFFFFF',
    questionTextColor: '#0F172A',
    optionBg: '#FFFFFF',
    optionBorder: '#FCD34D',
    optionTextColor: '#0F172A',
    revealCorrectBg: '#DCFCE7',
    revealCorrectBorder: '#16A34A',
    explanationCardBg: '#FEF3C7',
    tipNoteBg: '#FEF08A',
    badgeBg: '#92400E',
    badgeFg: '#FFFFFF',
    preferSketchShapes: false,
  },
};

export const MCQ_THEME_LIST: McqThemeSpec[] = Object.values(MCQ_THEMES);
