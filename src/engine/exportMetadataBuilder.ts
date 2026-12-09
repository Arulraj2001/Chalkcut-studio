import { GoogleGenAI, Type } from '@google/genai';
import type { Project, Scene, SubjectDomain } from '../types/project';
import { classifySubjectDomain, SUBJECT_PALETTES } from './subjectClassifier';

export interface VideoChapterTimestamp {
  timecode: string;
  startSec: number;
  label: string;
}

export interface ExportVideoMetadata {
  titles: string[];
  description: string;
  tags: string[];
  tagsCsv: string;
  hashtags: string[];
  chapters: VideoChapterTimestamp[];
  subject: SubjectDomain;
  aiEnhanced?: boolean;
}

function formatYouTubeTimecode(sec: number, useHours: boolean): string {
  const safe = Math.max(0, Math.floor(sec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const rem = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(rem).padStart(2, '0');
  return useHours ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

function cleanSceneChapterTitle(scene: Scene, idx: number): string {
  const raw = (scene.title || `Topic ${idx + 1}`).replace(/\s+/g, ' ').trim();
  const label = idx === 0 && !/welcome|intro/i.test(raw) ? `Introduction: ${raw}` : raw;
  return clampTitle(label, 88);
}

function extractProjectTextSnippets(project: Project): {
  sceneTexts: Map<string, string[]>;
  allText: string;
} {
  const sceneTexts = new Map<string, string[]>();
  const allParts: string[] = [project.name];
  for (const clip of project.clips) {
    if (clip.type === 'text' && clip.textStyle?.text?.trim()) {
      const txt = clip.textStyle.text.replace(/\s+/g, ' ').trim();
      if (txt.length < 4) continue;
      if (/^SLIDE\s+\d+/i.test(txt)) continue;
      if (clip.sceneId) {
        const arr = sceneTexts.get(clip.sceneId) ?? [];
        arr.push(txt);
        sceneTexts.set(clip.sceneId, arr);
      }
      allParts.push(txt);
    } else if (clip.type === 'audio' && clip.ttsMeta?.text) {
      allParts.push(clip.ttsMeta.text);
    }
  }
  return { sceneTexts, allText: allParts.join('\n') };
}

function toHashtag(phrase: string): string {
  const words = phrase
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2)
    .slice(0, 3);
  if (words.length === 0) return '';
  return `#${words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('')}`;
}

function clampTitle(raw: string, maxLen = 100): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 3);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > 40 ? sliced.slice(0, lastSpace) : sliced).trim()}...`;
}

function normalizeTagList(rawTags: string[], maxChars = 490): { tags: string[]; tagsCsv: string } {
  const seen = new Set<string>();
  const kept: string[] = [];
  let charCount = 0;

  for (const raw of rawTags) {
    const clean = raw
      .replace(/[#"'`]/g, '')
      .replace(/[,;|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (clean.length < 2 || clean.length > 48) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;

    const delta = (kept.length > 0 ? 2 : 0) + clean.length; // ", " + tag
    if (charCount + delta > maxChars) continue;

    seen.add(key);
    kept.push(clean);
    charCount += delta;
  }

  return { tags: kept, tagsCsv: kept.join(', ') };
}

export function generateExportVideoMetadata(project: Project): ExportVideoMetadata {
  const orderedScenes = [...project.scenes].sort((a, b) => a.startTime - b.startTime || a.order - b.order);
  const totalSec = orderedScenes.reduce((max, s) => Math.max(max, s.startTime + s.duration), 0);
  const useHours = totalSec >= 3600;

  const { sceneTexts, allText } = extractProjectTextSnippets(project);
  const subject: SubjectDomain = classifySubjectDomain(`${project.name}\n${allText}`);
  const subjectLabel = SUBJECT_PALETTES[subject]?.label ?? 'Education';

  // Build YouTube Chapter Timestamps (starts strictly at 00:00)
  const chapters: VideoChapterTimestamp[] = [];
  for (let i = 0; i < orderedScenes.length; i++) {
    const s = orderedScenes[i];
    const sec = i === 0 ? 0 : Math.floor(s.startTime);
    // Avoid colliding identical second markers on ultra-short scenes
    if (chapters.length > 0 && sec <= chapters[chapters.length - 1].startSec + 2 && i < orderedScenes.length - 1) {
      continue;
    }
    chapters.push({
      timecode: formatYouTubeTimecode(sec, useHours),
      startSec: sec,
      label: cleanSceneChapterTitle(s, i),
    });
  }
  if (chapters.length === 0) {
    chapters.push({ timecode: useHours ? '0:00:00' : '00:00', startSec: 0, label: project.name || 'Full Lesson' });
  }

  const baseName = (orderedScenes[0]?.title || project.name || 'Complete Lesson')
    .replace(/\s*\(\d+\/\d+\)$/, '')
    .trim();
  const topicCount = Math.max(1, orderedScenes.length);
  const mcqCount = orderedScenes.filter((s) => /\bmcq\b|\bquestion\b|\bquiz\b/i.test(s.title)).length;

  const titles = [
    clampTitle(baseName),
    clampTitle(
      mcqCount > 0
        ? `${baseName} | Complete Revision + ${mcqCount} Practice MCQs`
        : `${baseName} | Complete ${subjectLabel} One-Shot Visual Lecture (${topicCount} Topics)`,
    ),
    clampTitle(`${baseName} — Concepts, Formulas & Exam Tricks Explained Step by Step`),
  ].filter((t, i, arr) => arr.indexOf(t) === i);

  // Pull informative overview sentences from cover + first content slide
  const introTexts = sceneTexts.get(orderedScenes[0]?.id ?? '') ?? [];
  const introSub = introTexts.find(
    (t) => t.length > 20 && t !== orderedScenes[0]?.title && !/^WELCOME/i.test(t) && !/visual topics/i.test(t),
  );
  const keyHeadings = orderedScenes
    .slice(1, Math.min(7, orderedScenes.length))
    .map((s) => s.title.replace(/\s*\(\d+\/\d+\)$/, '').trim())
    .filter((t) => !/^thank you|^thanks|^quick revision summary$/i.test(t));

  // Extract hashtags + rich tags from topic titles and capitalized domain terms
  const rawHashtags = [
    toHashtag(baseName.split(/[—–|:-]/)[0] || subjectLabel),
    toHashtag(subjectLabel),
    ...(mcqCount > 0 ? ['#MCQPractice', '#ExamPreparation'] : ['#OneShotRevision']),
    '#StudyNotes',
  ].filter(Boolean);
  const hashtags = Array.from(new Set(rawHashtags)).slice(0, 5);

  const candidateTags: string[] = [
    baseName,
    baseName.split(/[—–|:-]/)[0]?.trim() || '',
    subjectLabel,
    `${subjectLabel} lecture`,
    `${baseName.split(/[—–|:-]/)[0]?.trim() || subjectLabel} revision`,
  ];

  for (const s of orderedScenes) {
    const cleanTitle = s.title
      .replace(/^(?:Numerical Problem|Comprehensive MCQ Practice|Most Expected Exam Questions)\s*[—–-]\s*/i, '')
      .replace(/\s*\(\d+\/\d+\)$/, '')
      .trim();
    const isMetaSlide = /^(?:thank you|thanks for watching|quick revision|stay connected|exam focus)/i.test(cleanTitle);
    if (cleanTitle && cleanTitle.length >= 4 && !isMetaSlide) {
      candidateTags.push(cleanTitle);
    }
    const cleanMargin = s.marginNote?.replace(/\b(\w+)\s+\1\b/gi, '$1').trim() ?? '';
    if (
      cleanMargin.length >= 4 &&
      !isMetaSlide &&
      !/^(?:exam focus|stay connected|key notes|study notes)!?$/i.test(cleanMargin) &&
      !cleanTitle.toLowerCase().includes(cleanMargin.toLowerCase())
    ) {
      candidateTags.push(cleanMargin);
    }
  }

  // Also mine domain acronyms & proper nouns (IPv4, TCP, OSPF, Nyquist, OSI, HTTP, etc.)
  const acronymMatches = allText.match(/\b[A-Z][A-Z0-9/-]{2,10}\b/g) ?? [];
  const skipAcronyms = new Set(['SLIDE', 'KEY', 'EXAM', 'CORE', 'STEP', 'NOTE', 'TRAP', 'MCQ', 'UNIT', 'BLOCK', 'PART', 'SET']);
  for (const ac of acronymMatches) {
    if (!skipAcronyms.has(ac)) candidateTags.push(ac);
  }
  candidateTags.push('exam preparation', 'one shot revision', 'visual lecture', 'study notes');

  const { tags, tagsCsv } = normalizeTagList(candidateTags, 490);

  const descriptionLines: string[] = [
    introSub
      ? `${baseName} — ${introSub}`
      : `Complete ${subjectLabel} visual lecture covering ${baseName} with structured diagrams, key formulas, and exam-focused explanations.`,
    '',
    `In this ${orderedScenes.length}-part lesson, every concept is broken down step by step with visual boards, memory cues, and problem-solving breakdowns.`,
    '',
    ...(keyHeadings.length > 0
      ? [
          'What You Will Learn:',
          ...keyHeadings.map((h) => `• ${h}`),
          '',
        ]
      : []),
    ...(chapters.length >= 2
      ? [
          'Chapters / Timestamps:',
          ...chapters.map((c) => `${c.timecode} ${c.label}`),
          '',
        ]
      : []),
    'If this session helped you revise faster, Like, Share with your study group, and Subscribe for upcoming visual lessons!',
    '',
    hashtags.join(' '),
  ];

  return {
    titles,
    description: descriptionLines.join('\n').trim(),
    tags,
    tagsCsv,
    hashtags,
    chapters,
    subject,
    aiEnhanced: false,
  };
}

export function formatExportMetadataBundleText(meta: ExportVideoMetadata): string {
  return [
    '=== SUGGESTED VIDEO TITLES ===',
    ...meta.titles.map((t, i) => `${i + 1}. ${t}`),
    '',
    '=== YOUTUBE DESCRIPTION (WITH CHAPTER TIMESTAMPS) ===',
    meta.description,
    '',
    `=== YOUTUBE TAGS (${meta.tagsCsv.length}/500 chars) ===`,
    meta.tagsCsv,
    '',
    '=== HASHTAGS ===',
    meta.hashtags.join(' '),
  ].join('\n');
}

export async function enhanceExportMetadataWithGemini(params: {
  project: Project;
  draft: ExportVideoMetadata;
  apiKey: string;
}): Promise<ExportVideoMetadata> {
  const { draft, apiKey } = params;
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error('Enter a Gemini API key first.');
  }

  const ai = new GoogleGenAI({ apiKey: trimmedKey });
  const chapterBlock = draft.chapters.map((c) => `${c.timecode} ${c.label}`).join('\n');
  const prompt = `You are a YouTube Education SEO strategist.
Generate 3 compelling, accurate YouTube video titles (under 95 characters each), an engaging YouTube description (keep the exact Chapter Timestamps block intact verbatim at the end), and 15-22 high-intent search tags for this lesson.

Draft Title: ${draft.titles[0]}
Subject: ${SUBJECT_PALETTES[draft.subject]?.label ?? 'Education'}
Chapters (KEEP EXACT TIMECODES VERBATIM):
${chapterBlock}

Draft Overview:
${draft.description.slice(0, 1200)}

Candidate Tags:
${draft.tagsCsv}`;

  const resp = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: [{ parts: [{ text: prompt }] }],
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          titles: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          hookParagraph: { type: Type.STRING },
          bulletSummary: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          tags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          hashtags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['titles', 'hookParagraph', 'tags'],
      },
    },
  });

  const text = resp.text?.trim();
  if (!text) throw new Error('Gemini returned an empty SEO response.');
  const parsed = JSON.parse(text) as {
    titles?: string[];
    hookParagraph?: string;
    bulletSummary?: string[];
    tags?: string[];
    hashtags?: string[];
  };

  const titles = (parsed.titles ?? [])
    .map((t) => clampTitle(t))
    .filter(Boolean)
    .slice(0, 3);
  const { tags, tagsCsv } = normalizeTagList([...(parsed.tags ?? []), ...draft.tags], 490);
  const hashtags = (parsed.hashtags ?? draft.hashtags)
    .map((h) => (h.startsWith('#') ? h : toHashtag(h)))
    .filter(Boolean)
    .slice(0, 5);

  const rebuiltDescription = [
    parsed.hookParagraph?.trim() || draft.description.split('\n')[0],
    '',
    ...(parsed.bulletSummary && parsed.bulletSummary.length > 0
      ? ['Key Highlights:', ...parsed.bulletSummary.slice(0, 6).map((b) => `• ${b}`), '']
      : []),
    ...(draft.chapters.length >= 2
      ? ['Chapters / Timestamps:', ...draft.chapters.map((c) => `${c.timecode} ${c.label}`), '']
      : []),
    'Like, Share, and Subscribe for more clear visual lectures!',
    '',
    hashtags.join(' '),
  ]
    .join('\n')
    .trim();

  return {
    ...draft,
    titles: titles.length > 0 ? titles : draft.titles,
    description: rebuiltDescription,
    tags: tags.length > 0 ? tags : draft.tags,
    tagsCsv: tagsCsv || draft.tagsCsv,
    hashtags: hashtags.length > 0 ? hashtags : draft.hashtags,
    aiEnhanced: true,
  };
}
