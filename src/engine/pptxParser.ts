import { unzipSync, strFromU8 } from 'fflate';

export interface ParsedPptxShape {
  kind: 'rect' | 'roundRect' | 'ellipse' | 'text' | 'image';
  x: number; // normalized 0..1 of slide width
  y: number; // normalized 0..1 of slide height
  w: number;
  h: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  imagePath?: string; // e.g. 'ppt/media/image1.png'
  paragraphs?: Array<{
    text: string;
    align: 'left' | 'center' | 'right';
    fontSizePx: number;
    bold: boolean;
    color: string;
  }>;
}

export interface ParsedPptxTable {
  x: number;
  y: number;
  w: number;
  h: number;
  rows: string[][];
}

export interface ParsedPptxSlide {
  slideNumber: number;
  title: string;
  text: string;
  notes: string;
  backgroundColor: string;
  shapes: ParsedPptxShape[];
  tables: ParsedPptxTable[];
  mediaPaths: string[];
}

export interface ParsedPptxDeck {
  widthEmu: number;
  heightEmu: number;
  aspectRatio: number;
  slides: ParsedPptxSlide[];
  mediaBlobs: Record<string, { bytes: Uint8Array; mime: string }>;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&apos;/g, "'");
}

function getAttr(tag: string, name: string): string | undefined {
  const re = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`);
  const m = tag.match(re);
  return m ? m[1] : undefined;
}

function extractColorFromXml(xmlFragment: string): string | undefined {
  const srgb = xmlFragment.match(/<a:srgbClr\b[^>]*\bval="([0-9A-Fa-f]{6})"/);
  if (srgb) return `#${srgb[1]}`;
  return undefined;
}

function guessMimeFromPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'application/octet-stream';
}

function normalizeRelTarget(baseDir: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = `${baseDir}/${target}`.split('/');
  const resolved: string[] = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') resolved.pop();
    else resolved.push(p);
  }
  return resolved.join('/');
}

function parseRelsMap(xml: string, baseDir: string): Map<string, string> {
  const map = new Map<string, string>();
  const re = /<Relationship\b([^>]*?)\/?\s*>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const attrs = m[1];
    const id = getAttr(attrs, 'Id');
    const target = getAttr(attrs, 'Target');
    if (id && target) {
      map.set(id, normalizeRelTarget(baseDir, target));
    }
  }
  return map;
}

function parseSlideTransform(
  blockXml: string,
  slideW: number,
  slideH: number,
): { x: number; y: number; w: number; h: number } | null {
  const xfrmMatch = blockXml.match(/<a:xfrm\b[^>]*>([\s\S]*?)<\/a:xfrm>/);
  if (!xfrmMatch) return null;
  const xfrm = xfrmMatch[1];
  const offMatch = xfrm.match(/<a:off\b([^>]*)\/>/);
  const extMatch = xfrm.match(/<a:ext\b([^>]*)\/>/);
  if (!offMatch || !extMatch) return null;
  const x = parseInt(getAttr(offMatch[1], 'x') ?? '0', 10);
  const y = parseInt(getAttr(offMatch[1], 'y') ?? '0', 10);
  const cx = parseInt(getAttr(extMatch[1], 'cx') ?? '0', 10);
  const cy = parseInt(getAttr(extMatch[1], 'cy') ?? '0', 10);
  if (cx <= 0 || cy <= 0) return null;
  return {
    x: x / slideW,
    y: y / slideH,
    w: cx / slideW,
    h: cy / slideH,
  };
}

function extractParagraphsFromTxBody(
  txBody: string,
  defaultColor = '#0F172A',
): Array<{
  text: string;
  align: 'left' | 'center' | 'right';
  fontSizePx: number;
  bold: boolean;
  color: string;
}> {
  const result: Array<{
    text: string;
    align: 'left' | 'center' | 'right';
    fontSizePx: number;
    bold: boolean;
    color: string;
  }> = [];

  const pRe = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g;
  let pm: RegExpExecArray | null;
  while ((pm = pRe.exec(txBody)) !== null) {
    const pXml = pm[1];
    const algnMatch = pXml.match(/<a:pPr\b[^>]*\balgn="(l|ctr|r|just)"/);
    const align: 'left' | 'center' | 'right' =
      algnMatch?.[1] === 'ctr' ? 'center' : algnMatch?.[1] === 'r' ? 'right' : 'left';

    const runs: string[] = [];
    let bold = false;
    let fontSizePt = 20;
    let color = defaultColor;

    const rRe = /<a:r\b[^>]*>([\s\S]*?)<\/a:r>/g;
    let rm: RegExpExecArray | null;
    while ((rm = rRe.exec(pXml)) !== null) {
      const rXml = rm[1];
      const rPrMatch = rXml.match(/<a:rPr\b([^>]*)>([\s\S]*?)<\/a:rPr>|<a:rPr\b([^>]*)\/>/);
      if (rPrMatch) {
        const attrText = rPrMatch[1] ?? rPrMatch[3] ?? '';
        const bodyText = rPrMatch[2] ?? '';
        if (/\bb="1"/.test(attrText)) bold = true;
        const sz = getAttr(attrText, 'sz');
        if (sz) {
          const parsedPt = parseInt(sz, 10) / 100;
          if (parsedPt >= 8 && parsedPt <= 120) fontSizePt = parsedPt;
        }
        const solidFill = bodyText.match(/<a:solidFill>([\s\S]*?)<\/a:solidFill>/);
        const foundColor = solidFill ? extractColorFromXml(solidFill[1]) : undefined;
        if (foundColor) color = foundColor;
      }
      const tRe = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g;
      let tm: RegExpExecArray | null;
      while ((tm = tRe.exec(rXml)) !== null) {
        runs.push(decodeXmlEntities(tm[1]));
      }
    }

    const text = runs.join('').replace(/\s+/g, ' ').trim();
    if (!text) continue;

    // 1920x1080 canvas corresponds to 960x540 pt PPTX (scale ~2.0x)
    result.push({
      text,
      align,
      fontSizePx: Math.round(Math.max(14, Math.min(112, fontSizePt * 2.0))),
      bold,
      color,
    });
  }
  return result;
}

/**
 * Pure JS/Node-safe `.pptx` OOXML parser using `fflate`.
 * Extracts exact slide order, titles, text, speaker notes, tables, layout shapes, and media.
 */
export function parsePptxArchive(zipBytes: Uint8Array): ParsedPptxDeck {
  const files = unzipSync(zipBytes);
  const decoder = (path: string): string | null => {
    const entry = files[path];
    return entry ? strFromU8(entry) : null;
  };

  let widthEmu = 12192000;
  let heightEmu = 6858000;
  const presXml = decoder('ppt/presentation.xml');
  if (presXml) {
    const szMatch = presXml.match(/<p:sldSz\b([^>]*)\/?>/);
    if (szMatch) {
      const cx = parseInt(getAttr(szMatch[1], 'cx') ?? '', 10);
      const cy = parseInt(getAttr(szMatch[1], 'cy') ?? '', 10);
      if (cx > 0 && cy > 0) {
        widthEmu = cx;
        heightEmu = cy;
      }
    }
  }

  const presRelsXml = decoder('ppt/_rels/presentation.xml.rels');
  const presRels = presRelsXml ? parseRelsMap(presRelsXml, 'ppt') : new Map<string, string>();
  const orderedSlidePaths: string[] = [];

  if (presXml) {
    const sldIdRe = /<p:sldId\b([^>]*)\/?>/g;
    let m: RegExpExecArray | null;
    while ((m = sldIdRe.exec(presXml)) !== null) {
      const rid = getAttr(m[1], 'r:id');
      if (rid && presRels.has(rid)) {
        orderedSlidePaths.push(presRels.get(rid)!);
      }
    }
  }

  if (orderedSlidePaths.length === 0) {
    const fallback = Object.keys(files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
      .sort((a, b) => {
        const na = parseInt(a.match(/slide(\d+)\.xml/)?.[1] ?? '0', 10);
        const nb = parseInt(b.match(/slide(\d+)\.xml/)?.[1] ?? '0', 10);
        return na - nb;
      });
    orderedSlidePaths.push(...fallback);
  }

  const mediaBlobs: Record<string, { bytes: Uint8Array; mime: string }> = {};
  for (const key of Object.keys(files)) {
    if (key.startsWith('ppt/media/')) {
      mediaBlobs[key] = { bytes: files[key], mime: guessMimeFromPath(key) };
    }
  }

  const slides: ParsedPptxSlide[] = [];

  orderedSlidePaths.forEach((slidePath, idx) => {
    const slideXml = decoder(slidePath);
    if (!slideXml) return;

    const slideNum = idx + 1;
    const relsPath = slidePath.replace('ppt/slides/', 'ppt/slides/_rels/') + '.rels';
    const relsXml = decoder(relsPath);
    const relsMap = relsXml ? parseRelsMap(relsXml, 'ppt/slides') : new Map<string, string>();

    let backgroundColor = '#FFFFFF';
    const bgMatch = slideXml.match(/<p:bg>([\s\S]*?)<\/p:bg>/);
    if (bgMatch) {
      const c = extractColorFromXml(bgMatch[1]);
      if (c) backgroundColor = c;
    }

    const orderedShapes: ParsedPptxShape[] = [];
    const tables: ParsedPptxTable[] = [];
    const mediaPaths: string[] = [];
    const textBlocks: string[] = [];
    let bestTitle = '';
    let bestTitleScore = -1;

    const spTree = slideXml.match(/<p:spTree\b[^>]*>([\s\S]*?)<\/p:spTree>/)?.[1] ?? slideXml;
    const nodeRe = /<(p:sp|p:pic|p:graphicFrame)\b[^>]*>([\s\S]*?)<\/\1>/g;
    let nm: RegExpExecArray | null;
    while ((nm = nodeRe.exec(spTree)) !== null) {
      const tag = nm[1];
      const body = nm[2];

      if (tag === 'p:sp') {
        const spPr = body.match(/<p:spPr\b[^>]*>([\s\S]*?)<\/p:spPr>/)?.[1] ?? '';
        const box = parseSlideTransform(spPr, widthEmu, heightEmu);
        if (!box) continue;

        const prst = spPr.match(/<a:prstGeom\b[^>]*\bprst="([^"]+)"/)?.[1];
        const solidFill = spPr.match(/<a:solidFill>([\s\S]*?)<\/a:solidFill>/)?.[1];
        const noFill = /<a:noFill\s*\/>/.test(spPr);
        const fill = !noFill && solidFill ? extractColorFromXml(solidFill) : undefined;
        const lnXml = spPr.match(/<a:ln\b([^>]*)>([\s\S]*?)<\/a:ln>/)?.[2] ?? '';
        const lnAttr = spPr.match(/<a:ln\b([^>]*)>/)?.[1] ?? '';
        const stroke = extractColorFromXml(lnXml);
        const lnW = parseInt(getAttr(lnAttr, 'w') ?? '0', 10);
        const strokeWidth = lnW > 0 ? Math.max(1, Math.round(lnW / 12700)) : undefined;

        const txBody = body.match(/<p:txBody>([\s\S]*?)<\/p:txBody>/)?.[1];
        const paragraphs = txBody ? extractParagraphsFromTxBody(txBody, fill ? '#FFFFFF' : '#0F172A') : undefined;
        if (paragraphs && paragraphs.length > 0) {
          for (const p of paragraphs) {
            textBlocks.push(p.text);
            // Prefer largest prominent heading text (ignore small top/bottom brand/page stamps)
            const isSmallStamp = p.fontSizePx <= 26 || /^\d+$/.test(p.text) || /\bpresents\s*$/i.test(p.text);
            const score = p.fontSizePx + (p.bold ? 8 : 0) - (isSmallStamp ? 60 : 0);
            if (p.text.length >= 4 && score > bestTitleScore) {
              bestTitleScore = score;
              bestTitle = p.text;
            }
          }
        }

        orderedShapes.push({
          kind:
            prst === 'ellipse'
              ? 'ellipse'
              : prst === 'roundRect'
                ? 'roundRect'
                : paragraphs && paragraphs.length > 0 && !fill && !stroke
                  ? 'text'
                  : 'rect',
          ...box,
          fill,
          stroke,
          strokeWidth,
          paragraphs,
        });
      } else if (tag === 'p:pic') {
        const spPr = body.match(/<p:spPr\b[^>]*>([\s\S]*?)<\/p:spPr>/)?.[1] ?? '';
        const box = parseSlideTransform(spPr, widthEmu, heightEmu);
        const embedMatch = body.match(/<a:blip\b[^>]*\br:embed="([^"]+)"/);
        const relTarget = embedMatch ? relsMap.get(embedMatch[1]) : undefined;
        if (box && relTarget && mediaBlobs[relTarget]) {
          mediaPaths.push(relTarget);
          orderedShapes.push({
            kind: 'image',
            ...box,
            imagePath: relTarget,
          });
        }
      } else if (tag === 'p:graphicFrame') {
        const xfrmMatch = body.match(/<p:xfrm\b[^>]*>([\s\S]*?)<\/p:xfrm>/);
        const box = xfrmMatch ? parseSlideTransform(xfrmMatch[0].replace(/p:xfrm/g, 'a:xfrm'), widthEmu, heightEmu) : null;
        const tblMatch = body.match(/<a:tbl\b[^>]*>([\s\S]*?)<\/a:tbl>/);
        if (!tblMatch) continue;
        const rows: string[][] = [];
        const trRe = /<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g;
        let trm: RegExpExecArray | null;
        while ((trm = trRe.exec(tblMatch[1])) !== null) {
          const row: string[] = [];
          const tcRe = /<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g;
          let tcm: RegExpExecArray | null;
          while ((tcm = tcRe.exec(trm[1])) !== null) {
            const texts: string[] = [];
            const tRe = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g;
            let tm: RegExpExecArray | null;
            while ((tm = tRe.exec(tcm[1])) !== null) {
              texts.push(decodeXmlEntities(tm[1]));
            }
            row.push(texts.join(' ').replace(/\s+/g, ' ').trim());
          }
          if (row.some(Boolean)) {
            rows.push(row);
            textBlocks.push(row.join(' | '));
          }
        }
        if (rows.length > 0 && box) {
          tables.push({ ...box, rows });
        }
      }
    }

    const shapes = orderedShapes;

    let notes = '';
    for (const target of relsMap.values()) {
      if (target.includes('notesSlide')) {
        const noteXml = decoder(target);
        if (noteXml) {
          const nTexts: string[] = [];
          const ntRe = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g;
          let ntm: RegExpExecArray | null;
          while ((ntm = ntRe.exec(noteXml)) !== null) {
            const val = decodeXmlEntities(ntm[1]).trim();
            if (val && !/^\d+$/.test(val)) nTexts.push(val);
          }
          notes = nTexts.join(' ').replace(/\s+/g, ' ').trim();
        }
        break;
      }
    }

    const cleanBlocks = textBlocks.map((t) => t.trim()).filter(Boolean);
    const titleCandidate =
      bestTitle ||
      cleanBlocks.find((t) => t.length >= 4 && !/^(?:slide \d+|\d+)$/i.test(t)) ||
      cleanBlocks[0] ||
      `Slide ${slideNum}`;

    slides.push({
      slideNumber: slideNum,
      title: titleCandidate.slice(0, 90),
      text: cleanBlocks.join(' ').trim(),
      notes,
      backgroundColor,
      shapes,
      tables,
      mediaPaths,
    });
  });

  return {
    widthEmu,
    heightEmu,
    aspectRatio: widthEmu / Math.max(1, heightEmu),
    slides,
    mediaBlobs,
  };
}
