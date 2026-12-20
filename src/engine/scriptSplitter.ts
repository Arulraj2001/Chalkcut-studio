/**
 * Multi-format Bulk Slide Script Parser.
 * Splits manual voice-over scripts cleanly onto individual slides (1..N) from:
 *  1. JSON array: `["script 1", "script 2"]` or `[{"slide": 1, "script": "..."}]`
 *  2. CSV: `slideNumber,script` (supports quoted multi-line cells)
 *  3. Explicit Slide Headers: `=== Slide 2 ===`, `## Slide 3: Title`, `[SLIDE 4]`, `Slide 5:`
 *  4. Simple Divider: `---` or `===` separated blocks
 */

export type ScriptFormatDetected = 'json' | 'csv' | 'markers' | 'divider' | 'single';

export interface ParsedBulkScriptsResult {
  format: ScriptFormatDetected;
  /** 0-based index -> clean spoken script text */
  scriptsBySlideIndex: Record<number, string>;
  totalMatched: number;
}

export function estimateScriptReadSeconds(text: string, wpm = 140): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return 0;
  return Math.max(1, Math.round((words / wpm) * 60));
}

function parseCsvRows(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"' && raw[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && raw[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

export function parseBulkSlideScripts(rawText: string, maxSlides: number): ParsedBulkScriptsResult {
  const text = rawText.replace(/\r\n/g, '\n').trim();
  const scriptsBySlideIndex: Record<number, string> = {};
  if (!text) {
    return { format: 'single', scriptsBySlideIndex, totalMatched: 0 };
  }

  // 1. JSON format
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (Array.isArray(parsed)) {
        parsed.forEach((item, idx) => {
          if (typeof item === 'string' && item.trim() && idx < maxSlides) {
            scriptsBySlideIndex[idx] = item.trim();
          } else if (item && typeof item === 'object') {
            const obj = item as Record<string, unknown>;
            const num = Number(obj.slide ?? obj.slideNumber ?? obj.page ?? idx + 1);
            const body = String(obj.script ?? obj.text ?? obj.notes ?? '').trim();
            if (body && num >= 1 && num <= maxSlides) {
              scriptsBySlideIndex[num - 1] = body;
            }
          }
        });
        const totalMatched = Object.keys(scriptsBySlideIndex).length;
        if (totalMatched > 0) return { format: 'json', scriptsBySlideIndex, totalMatched };
      }
    } catch {
      // fall through to text formats
    }
  }

  // 2. Explicit Slide Markers: `=== Slide 2 ===`, `## Slide 3: Intro`, `[SLIDE 4]`, `Slide 5:`
  const markerRe =
    /^(?:={2,}\s*)?(?:#{1,4}\s*)?(?:\[\s*)?(?:slide|page)\s*0*(\d{1,3})(?:\s*[:\-–—]|\]|\s*={2,})[^\n]*$/gim;
  const matches = [...text.matchAll(markerRe)];
  if (matches.length >= 1) {
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const slideNum = parseInt(m[1], 10);
      const start = (m.index ?? 0) + m[0].length;
      const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
      const body = text.slice(start, end).replace(/^\s*(?:---+|===+)\s*/gm, '').trim();
      if (body && slideNum >= 1 && slideNum <= maxSlides) {
        scriptsBySlideIndex[slideNum - 1] = body;
      }
    }
    const totalMatched = Object.keys(scriptsBySlideIndex).length;
    if (totalMatched > 0) return { format: 'markers', scriptsBySlideIndex, totalMatched };
  }

  // 3. CSV format (`1,"Welcome..."` or `slideNumber,script` header)
  const lines = text.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length >= 1 && /^(?:slide|page|\d+)\s*,/i.test(lines[0].trim())) {
    const rows = parseCsvRows(text);
    rows.forEach((row) => {
      if (row.length < 2) return;
      const num = parseInt(row[0], 10);
      const body = row.slice(1).join(', ').trim();
      if (Number.isInteger(num) && num >= 1 && num <= maxSlides && body) {
        scriptsBySlideIndex[num - 1] = body;
      }
    });
    const totalMatched = Object.keys(scriptsBySlideIndex).length;
    if (totalMatched > 0) return { format: 'csv', scriptsBySlideIndex, totalMatched };
  }

  // 4. Simple Divider (`---` or `===`)
  const dividerParts = text
    .split(/^\s*(?:---+|===+)\s*$/m)
    .map((p) => p.trim())
    .filter(Boolean);
  if (dividerParts.length >= 2) {
    dividerParts.forEach((body, idx) => {
      if (idx < maxSlides) scriptsBySlideIndex[idx] = body;
    });
    return {
      format: 'divider',
      scriptsBySlideIndex,
      totalMatched: Object.keys(scriptsBySlideIndex).length,
    };
  }

  // 5. Single block -> assign to Slide 1
  scriptsBySlideIndex[0] = text;
  return { format: 'single', scriptsBySlideIndex, totalMatched: 1 };
}
