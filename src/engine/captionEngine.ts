import type { Clip, Project } from '../types/project';
import { estimateSpokenWeight } from './piperTtsEngine';

export interface TimedCaptionCue {
  id: string;
  sceneId: string;
  startTime: number;
  endTime: number;
  text: string;
}

/**
 * Splits a narration script (English, Hindi, or Tamil) into readable 1-2 line caption cues.
 */
export function splitCaptionChunks(script: string, maxChars = 54): string[] {
  // Strip TTS markdown emphasis cues (**term**, *term*, __term__, `code`) so captions stay clean
  const clean = script
    .replace(/\*{1,3}([^*]+)\*{1,3}/g, '$1')
    .replace(/\*+/g, '')
    .replace(/_{1,2}([^_]+)_{1,2}/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return [];

  // Prefer sentence boundaries first so brief transitions ("First,", "Next,") stay attached to their clause
  const sentences = clean
    .split(/(?<=[.!?।;:])\s+/)
    .map((c) => c.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= maxChars) {
      chunks.push(sentence);
      continue;
    }
    const rawSubClauses = sentence
      .split(/(?<=,)\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const subClauses: string[] = [];
    for (const sc of rawSubClauses) {
      if (subClauses.length > 0 && subClauses[subClauses.length - 1].length < 24) {
        subClauses[subClauses.length - 1] = `${subClauses[subClauses.length - 1]} ${sc}`;
      } else {
        subClauses.push(sc);
      }
    }

    for (const clause of subClauses) {
      if (clause.length <= maxChars) {
        chunks.push(clause);
        continue;
      }
      const words = clause.split(/\s+/);
      let line = '';
      for (const w of words) {
        if (!line) {
          line = w;
        } else if (`${line} ${w}`.length <= maxChars) {
          line = `${line} ${w}`;
        } else {
          chunks.push(line);
          line = w;
        }
      }
      if (line) {
        if (chunks.length > 0 && line.length < 14 && `${chunks[chunks.length - 1]} ${line}`.length <= maxChars + 8) {
          chunks[chunks.length - 1] = `${chunks[chunks.length - 1]} ${line}`;
        } else {
          chunks.push(line);
        }
      }
    }
  }
  return chunks;
}

/**
 * Generates timed subtitle cues synced directly to each scene's A1 narration clip(s).
 * Prioritizes sample-exact acoustic beat/clause timestamps recorded on `ttsMeta.segments`
 * (respecting timeline trims/offsets and silent countdown windows in MCQ scenes), and
 * falls back to syllable/acronym-weighted pacing when segments aren't attached.
 */
export function buildTimedCaptionsForProject(project: Project): TimedCaptionCue[] {
  const cues: TimedCaptionCue[] = [];
  const a1ClipsByScene = new Map<string, Clip[]>();

  for (const clip of project.clips) {
    if (clip.type === 'audio' && clip.trackId === 'A1' && clip.sceneId) {
      const list = a1ClipsByScene.get(clip.sceneId) ?? [];
      list.push(clip);
      a1ClipsByScene.set(clip.sceneId, list);
    }
  }

  for (const scene of project.scenes) {
    const audioClips = (a1ClipsByScene.get(scene.id) ?? []).slice().sort((a, b) => a.startTime - b.startTime);

    // 1. Acoustic segment-anchored path (zero cumulative drift + preserves silent gaps like MCQ timers)
    const anchoredClips = audioClips.filter((c) => (c.ttsMeta?.segments?.length ?? 0) > 0);
    if (anchoredClips.length > 0) {
      for (const ac of anchoredClips) {
        const trimStart = Math.max(0, ac.trimStart ?? 0);
        const clipStart = ac.startTime;
        const clipEnd = Math.min(scene.startTime + scene.duration - 0.04, ac.startTime + ac.duration);
        const rawSegs = ac.ttsMeta?.segments ?? [];

        // Group adjacent micro-segments (e.g. inline **emphasis** spans separated by short gaps)
        const grouped: Array<{ text: string; startSec: number; endSec: number }> = [];
        for (const seg of rawSegs) {
          const cleanTxt = splitCaptionChunks(seg.text, 200).join(' ');
          if (!cleanTxt) continue;
          const relStart = seg.startOffsetSec - trimStart;
          const relEnd = seg.endOffsetSec - trimStart;
          const absStart = Math.max(clipStart, clipStart + relStart);
          const absEnd = Math.min(clipEnd, clipStart + relEnd);
          if (absEnd <= clipStart + 0.05 || absStart >= clipEnd - 0.05) continue;

          const prev = grouped[grouped.length - 1];
          const gap = prev ? absStart - prev.endSec : 999;
          if (prev && gap >= -0.05 && gap < 0.28 && `${prev.text} ${cleanTxt}`.length <= 54) {
            prev.text = `${prev.text} ${cleanTxt}`;
            prev.endSec = Math.max(prev.endSec, absEnd);
          } else {
            grouped.push({ text: cleanTxt, startSec: absStart, endSec: Math.max(absStart + 0.25, absEnd) });
          }
        }

        grouped.forEach((grp, gIdx) => {
          const subChunks = splitCaptionChunks(grp.text, 54);
          const subWeights = subChunks.map((t) => estimateSpokenWeight(t));
          const sumW = subWeights.reduce((a, b) => a + b, 0) || 1;
          const grpDur = Math.max(0.25, grp.endSec - grp.startSec);
          let subCursor = grp.startSec;

          subChunks.forEach((chunkTxt, sIdx) => {
            const share = (subWeights[sIdx] / sumW) * grpDur;
            const sTime = Number(subCursor.toFixed(3));
            const nextAnchorEnd = gIdx < grouped.length - 1 && sIdx === subChunks.length - 1
              ? Math.min(grp.endSec, grouped[gIdx + 1].startSec)
              : subCursor + share;
            const eTime = Number(Math.max(sTime + 0.22, Math.min(clipEnd, nextAnchorEnd)).toFixed(3));
            cues.push({
              id: `cap_${scene.id}_${ac.id}_${gIdx}_${sIdx}`,
              sceneId: scene.id,
              startTime: sTime,
              endTime: eTime,
              text: chunkTxt,
            });
            subCursor += share;
          });
        });
      }
      continue;
    }

    // 2. Fallback syllable-weighted distribution when A1 audio has no segment ledger yet
    const primaryAudio = audioClips[0];
    const script = (primaryAudio?.ttsMeta?.text || scene.narrationScript || scene.notes || '').trim();
    if (!script) continue;

    const chunks = splitCaptionChunks(script, 54);
    if (chunks.length === 0) continue;

    const windowStart = Math.max(scene.startTime, primaryAudio?.startTime ?? scene.startTime);
    const fallbackVoiceDur = Math.max(1.2, scene.duration - (scene.narrationPauseAfter ?? 0));
    const windowDur = Math.max(
      0.8,
      Math.min(scene.startTime + scene.duration - windowStart - 0.08, primaryAudio?.duration ?? fallbackVoiceDur),
    );

    const weights = chunks.map((c) => estimateSpokenWeight(c));
    const totalWeight = weights.reduce((a, b) => a + b, 0);

    let cursor = windowStart;
    chunks.forEach((txt, idx) => {
      const share = totalWeight > 0 ? (weights[idx] / totalWeight) * windowDur : windowDur / chunks.length;
      const startTime = Number(cursor.toFixed(3));
      const endTime = Number(
        (idx === chunks.length - 1 ? windowStart + windowDur : cursor + share).toFixed(3),
      );
      cues.push({
        id: `cap_${scene.id}_${idx}`,
        sceneId: scene.id,
        startTime,
        endTime: Math.max(startTime + 0.35, endTime),
        text: txt,
      });
      cursor += share;
    });
  }

  // Enforce strictly monotonic non-overlapping cue boundaries across scenes
  for (let i = 0; i < cues.length - 1; i++) {
    if (cues[i].endTime > cues[i + 1].startTime) {
      cues[i].endTime = Number(Math.max(cues[i].startTime + 0.15, cues[i + 1].startTime - 0.005).toFixed(3));
    }
  }

  return cues;
}

export function getActiveCaptionAtTime(
  cues: TimedCaptionCue[],
  timeSec: number,
): TimedCaptionCue | null {
  for (const cue of cues) {
    if (timeSec >= cue.startTime && timeSec < cue.endTime) {
      return cue;
    }
  }
  return null;
}

function formatSrtTimestamp(sec: number): string {
  const safe = Math.max(0, sec);
  const msTotal = Math.round(safe * 1000);
  const hours = Math.floor(msTotal / 3_600_000);
  const mins = Math.floor((msTotal % 3_600_000) / 60_000);
  const secs = Math.floor((msTotal % 60_000) / 1000);
  const ms = msTotal % 1000;
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(hours)}:${pad(mins)}:${pad(secs)},${pad(ms, 3)}`;
}

/**
 * Exports project narration cues to standard SubRip (.srt) format for YouTube upload.
 */
export function exportCaptionsToSrt(cues: TimedCaptionCue[]): string {
  return cues
    .map(
      (cue, idx) =>
        `${idx + 1}\n${formatSrtTimestamp(cue.startTime)} --> ${formatSrtTimestamp(cue.endTime)}\n${cue.text}`,
    )
    .join('\n\n');
}
