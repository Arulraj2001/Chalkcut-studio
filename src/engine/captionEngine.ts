import type { Project } from '../types/project';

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
  const clean = script.replace(/\s+/g, ' ').trim();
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
 * Generates timed subtitle cues synced directly to each scene's A1 narration clip
 * (or scene narrationScript timing when no audio clip is attached yet).
 */
export function buildTimedCaptionsForProject(project: Project): TimedCaptionCue[] {
  const cues: TimedCaptionCue[] = [];
  const a1AudioByScene = new Map<string, { startTime: number; duration: number; text?: string }>();

  for (const clip of project.clips) {
    if (clip.type === 'audio' && clip.trackId === 'A1' && clip.sceneId) {
      a1AudioByScene.set(clip.sceneId, {
        startTime: clip.startTime,
        duration: clip.duration,
        text: clip.ttsMeta?.text,
      });
    }
  }

  for (const scene of project.scenes) {
    const audioAnchor = a1AudioByScene.get(scene.id);
    const script = (audioAnchor?.text || scene.narrationScript || scene.notes || '').trim();
    if (!script) continue;

    const chunks = splitCaptionChunks(script, 54);
    if (chunks.length === 0) continue;

    const windowStart = Math.max(scene.startTime, audioAnchor?.startTime ?? scene.startTime);
    const fallbackVoiceDur = Math.max(1.2, scene.duration - (scene.narrationPauseAfter ?? 0));
    const windowDur = Math.max(
      0.8,
      Math.min(scene.startTime + scene.duration - windowStart - 0.08, audioAnchor?.duration ?? fallbackVoiceDur),
    );

    const weights = chunks.map((c) => Math.max(4, c.replace(/\s+/g, '').length));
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
