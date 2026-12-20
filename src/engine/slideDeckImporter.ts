import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  parsePptxArchive,
  type ParsedPptxDeck,
  type ParsedPptxShape,
  type ParsedPptxSlide,
  type ParsedPptxTable,
} from './pptxParser';

export { parsePptxArchive, type ParsedPptxDeck, type ParsedPptxShape, type ParsedPptxSlide, type ParsedPptxTable };

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ImportedDeckSlide {
  id: string;
  order: number;
  title: string;
  text: string;
  notes: string;
  blob: Blob;
  previewUrl: string;
  width: number;
  height: number;
  sourceKind: 'pdf' | 'image' | 'pptx';
}

export interface ImportedSlideDeckResult {
  deckName: string;
  sourceKind: 'pdf' | 'image' | 'pptx';
  slides: ImportedDeckSlide[];
  warnings: string[];
}

function drawWrappedTextInBox(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxW: number,
  fontSize: number,
  bold: boolean,
  color: string,
  align: 'left' | 'center' | 'right',
): number {
  let useSize = fontSize;
  ctx.font = `${bold ? '700' : '500'} ${useSize}px "Plus Jakarta Sans", "DM Sans", system-ui, sans-serif`;
  // Gently shrink font up to 20% when web fallback metrics run wider than PowerPoint's original font
  const fullW = ctx.measureText(text).width;
  if (fullW > maxW && fullW <= maxW * 1.28) {
    useSize = Math.max(14, Math.floor(useSize * (maxW / fullW) * 0.96));
    ctx.font = `${bold ? '700' : '500'} ${useSize}px "Plus Jakarta Sans", "DM Sans", system-ui, sans-serif`;
  }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= maxW || !line) {
      line = next;
    } else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  const drawX = align === 'center' ? x + maxW / 2 : align === 'right' ? x + maxW : x;
  const lineH = useSize * 1.22;
  lines.forEach((ln, idx) => {
    ctx.fillText(ln, drawX, y + idx * lineH);
  });
  return y + lines.length * lineH;
}

async function renderParsedPptxSlideToBlob(
  slide: ParsedPptxSlide,
  deck: ParsedPptxDeck,
  outW = 1920,
  outH = 1080,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = slide.backgroundColor || '#FFFFFF';
  ctx.fillRect(0, 0, outW, outH);

  // Subtle top accent bar if slide background is plain white
  if (slide.backgroundColor.toUpperCase() === '#FFFFFF') {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, outW, outH);
  }

  for (const sh of slide.shapes) {
    const px = sh.x * outW;
    const py = sh.y * outH;
    const pw = sh.w * outW;
    const ph = sh.h * outH;

    if (sh.kind === 'image' && sh.imagePath && deck.mediaBlobs[sh.imagePath]) {
      try {
        const media = deck.mediaBlobs[sh.imagePath];
        const blob = new Blob([media.bytes.slice().buffer as ArrayBuffer], { type: media.mime });
        const url = URL.createObjectURL(blob);
        try {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('image decode failed'));
            el.src = url;
          });
          ctx.drawImage(img, px, py, pw, ph);
        } finally {
          URL.revokeObjectURL(url);
        }
      } catch {
        // Ignore undecodable vector/WMF images cleanly
      }
      continue;
    }

    if (sh.fill || sh.stroke) {
      ctx.beginPath();
      if (sh.kind === 'ellipse') {
        ctx.ellipse(px + pw / 2, py + ph / 2, pw / 2, ph / 2, 0, 0, Math.PI * 2);
      } else if (sh.kind === 'roundRect') {
        const r = Math.min(20, pw * 0.08, ph * 0.14);
        ctx.roundRect(px, py, pw, ph, r);
      } else {
        ctx.rect(px, py, pw, ph);
      }
      if (sh.fill) {
        ctx.fillStyle = sh.fill;
        ctx.fill();
      }
      if (sh.stroke) {
        ctx.strokeStyle = sh.stroke;
        ctx.lineWidth = (sh.strokeWidth ?? 1.5) * 1.4;
        ctx.stroke();
      }
    }

    if (sh.paragraphs && sh.paragraphs.length > 0) {
      const padX = sh.fill ? Math.min(22, pw * 0.06) : 6;
      const padY = sh.fill ? Math.min(18, ph * 0.08) : 4;
      let cursorY = py + padY;
      for (const p of sh.paragraphs) {
        if (cursorY > py + ph - 8) break;
        const maxFont = Math.min(p.fontSizePx, Math.max(16, ph * 0.65));
        cursorY =
          drawWrappedTextInBox(
            ctx,
            p.text,
            px + padX,
            cursorY,
            Math.max(40, pw - padX * 2),
            maxFont,
            p.bold,
            p.color,
            p.align,
          ) + 6;
      }
    }
  }

  for (const tbl of slide.tables) {
    const tx = tbl.x * outW;
    const ty = tbl.y * outH;
    const tw = tbl.w * outW;
    const th = tbl.h * outH;
    const rowCount = tbl.rows.length;
    const colCount = Math.max(1, ...tbl.rows.map((r) => r.length));
    const rh = th / rowCount;
    const cw = tw / colCount;
    tbl.rows.forEach((row, rIdx) => {
      row.forEach((cell, cIdx) => {
        const cx = tx + cIdx * cw;
        const cy = ty + rIdx * rh;
        ctx.fillStyle = rIdx === 0 ? '#1E3A8A' : rIdx % 2 === 1 ? '#FFFFFF' : '#F1F5F9';
        ctx.fillRect(cx, cy, cw, rh);
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 2;
        ctx.strokeRect(cx, cy, cw, rh);
        drawWrappedTextInBox(
          ctx,
          cell,
          cx + 12,
          cy + Math.max(8, (rh - 26) / 2),
          Math.max(24, cw - 24),
          Math.min(24, Math.max(15, rh * 0.34)),
          rIdx === 0,
          rIdx === 0 ? '#FFFFFF' : '#0F172A',
          'left',
        );
      });
    });
  }

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode PPTX slide image'))), 'image/png');
  });
}

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export async function importSlideDeckFiles(
  fileList: File[],
  onProgress?: (pct: number, message: string) => void,
): Promise<ImportedSlideDeckResult> {
  if (!fileList.length) {
    throw new Error('Select a PDF, PPTX, or slide image files.');
  }

  const warnings: string[] = [];
  const first = fileList[0];
  const firstName = first.name.toLowerCase();

  // Case 1: PDF Deck (100% pixel-perfect via pdfjs-dist)
  if (firstName.endsWith('.pdf') || first.type === 'application/pdf') {
    onProgress?.(5, 'Reading PDF pages...');
    const buffer = await first.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
    const total = pdf.numPages;
    const slides: ImportedDeckSlide[] = [];

    for (let p = 1; p <= total; p++) {
      onProgress?.(Math.round((p / total) * 95), `Rendering PDF slide ${p} of ${total}...`);
      const page = await pdf.getPage(p);
      const baseVp = page.getViewport({ scale: 1 });
      const scale = Math.min(2.8, Math.max(1920 / baseVp.width, 1080 / baseVp.height));
      const vp = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;

      const textContent = await page.getTextContent();
      const parts: string[] = [];
      for (const item of textContent.items) {
        if ('str' in item && item.str.trim()) parts.push(item.str.trim());
      }
      const pageText = parts.join(' ').replace(/\s+/g, ' ').trim();
      const title =
        parts.find((t) => t.length >= 4 && !/^\d+$/.test(t))?.slice(0, 86) ?? `Slide ${p}`;

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(`PDF page ${p} failed to render`))), 'image/jpeg', 0.92);
      });

      slides.push({
        id: `slide_${p}_${Date.now()}`,
        order: p - 1,
        title,
        text: pageText,
        notes: '',
        blob,
        previewUrl: URL.createObjectURL(blob),
        width: canvas.width,
        height: canvas.height,
        sourceKind: 'pdf',
      });
    }

    onProgress?.(100, `Imported ${slides.length} pixel-perfect PDF slides.`);
    return {
      deckName: first.name.replace(/\.pdf$/i, ''),
      sourceKind: 'pdf',
      slides,
      warnings,
    };
  }

  // Case 2: Direct `.pptx` Deck (browser OOXML extraction + canvas render)
  if (firstName.endsWith('.pptx')) {
    onProgress?.(10, 'Unpacking PowerPoint (.pptx) XML & media...');
    const bytes = new Uint8Array(await first.arrayBuffer());
    const deck = parsePptxArchive(bytes);
    if (deck.slides.length === 0) {
      throw new Error('No slides were found inside this .pptx archive.');
    }

    warnings.push(
      'Direct browser .pptx rendering approximates PowerPoint fonts/gradients. For 100% pixel-perfect slides, export as PDF from PowerPoint or run "npm run pptx:pdf" locally.',
    );

    const outW = 1920;
    const outH = Math.round(outW / Math.max(0.5, deck.aspectRatio));
    const slides: ImportedDeckSlide[] = [];

    for (let i = 0; i < deck.slides.length; i++) {
      const s = deck.slides[i];
      onProgress?.(Math.round(20 + ((i + 1) / deck.slides.length) * 75), `Rendering PPTX slide ${i + 1} of ${deck.slides.length}...`);
      const blob = await renderParsedPptxSlideToBlob(s, deck, outW, outH);
      slides.push({
        id: `slide_${s.slideNumber}_${Date.now()}`,
        order: i,
        title: s.title,
        text: s.text,
        notes: s.notes,
        blob,
        previewUrl: URL.createObjectURL(blob),
        width: outW,
        height: outH,
        sourceKind: 'pptx',
      });
    }

    onProgress?.(100, `Imported ${slides.length} PPTX slides.`);
    return {
      deckName: first.name.replace(/\.pptx$/i, ''),
      sourceKind: 'pptx',
      slides,
      warnings,
    };
  }

  // Case 3: Image Stack (.png / .jpg / .jpeg / .webp)
  const imgFiles = fileList
    .filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name) || f.type.startsWith('image/'))
    .sort((a, b) => naturalCompare(a.name, b.name));

  if (imgFiles.length === 0) {
    throw new Error('Unsupported slide format. Upload a .pdf, .pptx, or PNG/JPG slide images.');
  }

  const slides: ImportedDeckSlide[] = [];
  for (let i = 0; i < imgFiles.length; i++) {
    const f = imgFiles[i];
    onProgress?.(Math.round(((i + 1) / imgFiles.length) * 95), `Loading slide image ${i + 1} of ${imgFiles.length}...`);
    const url = URL.createObjectURL(f);
    const dims = await new Promise<{ w: number; h: number }>((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth || 1920, h: img.naturalHeight || 1080 });
      img.onerror = () => resolve({ w: 1920, h: 1080 });
      img.src = url;
    });
    const baseTitle = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    slides.push({
      id: `slide_${i + 1}_${Date.now()}`,
      order: i,
      title: baseTitle || `Slide ${i + 1}`,
      text: baseTitle,
      notes: '',
      blob: f,
      previewUrl: url,
      width: dims.w,
      height: dims.h,
      sourceKind: 'image',
    });
  }

  warnings.push(
    'Image slides do not contain embedded text. Use Tap-to-Sync (Spacebar) or Gemini audio alignment to fine-tune timings.',
  );
  onProgress?.(100, `Loaded ${slides.length} slide images.`);
  return {
    deckName: imgFiles[0].name.replace(/\.[^.]+$/, '').replace(/[_-]?\d+$/, '').trim() || 'Slide Presentation',
    sourceKind: 'image',
    slides,
    warnings,
  };
}

export type BlankBoardTheme = 'white' | 'chalkboard' | 'dot-grid' | 'ruled' | 'graph';

export async function createBlankSlideBlob(
  theme: BlankBoardTheme = 'white',
  width = 1920,
  height = 1080,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  if (theme === 'chalkboard') {
    ctx.fillStyle = '#0F2A1D';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 2;
    ctx.strokeRect(28, 28, width - 56, height - 56);
  } else {
    ctx.fillStyle = theme === 'ruled' ? '#FFFDF7' : '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    if (theme === 'dot-grid') {
      ctx.fillStyle = '#CBD5E1';
      for (let x = 48; x < width; x += 48) {
        for (let y = 48; y < height; y += 48) {
          ctx.beginPath();
          ctx.arc(x, y, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (theme === 'ruled') {
      ctx.strokeStyle = '#DCE6F5';
      ctx.lineWidth = 2;
      for (let y = 96; y < height; y += 56) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
      ctx.strokeStyle = '#FCA5A5';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(128, 0);
      ctx.lineTo(128, height);
      ctx.stroke();
    } else if (theme === 'graph') {
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.5;
      for (let x = 0; x < width; x += 48) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let y = 0; y < height; y += 48) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
    }
  }

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to create blank slide image'))), 'image/png');
  });
}

export async function createBlankImportedSlide(params: {
  title?: string;
  theme?: BlankBoardTheme;
  width?: number;
  height?: number;
}): Promise<ImportedDeckSlide> {
  const theme = params.theme ?? 'white';
  const width = params.width ?? 1920;
  const height = params.height ?? 1080;
  const blob = await createBlankSlideBlob(theme, width, height);
  return {
    id: `blank_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    order: 0,
    title: params.title?.trim() || (theme === 'chalkboard' ? 'Chalkboard Explanation' : 'Blank Whiteboard Slide'),
    text: '',
    notes: '',
    blob,
    previewUrl: URL.createObjectURL(blob),
    width,
    height,
    sourceKind: 'image',
  };
}
