import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ExtractedDocumentResult {
  text: string;
  fileName: string;
  pageCount: number;
  warnings: string[];
}

export async function extractTextFromDocumentFile(
  file: File,
  onProgress?: (currentPage: number, totalPages: number) => void,
): Promise<ExtractedDocumentResult> {
  const name = file.name.toLowerCase();
  const warnings: string[] = [];

  if (name.endsWith('.txt') || name.endsWith('.md') || file.type.startsWith('text/')) {
    const raw = await file.text();
    const cleaned = raw.replace(/\r\n/g, '\n').trim();
    if (!cleaned) {
      throw new Error(`"${file.name}" appears to be empty.`);
    }
    return {
      text: cleaned,
      fileName: file.name,
      pageCount: 1,
      warnings,
    };
  }

  if (name.endsWith('.pdf') || file.type === 'application/pdf') {
    const buffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: buffer });
    const pdf = await loadingTask.promise;
    const totalPages = pdf.numPages;
    const pageTexts: string[] = [];

    for (let p = 1; p <= totalPages; p++) {
      onProgress?.(p, totalPages);
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();

      let lastY: number | null = null;
      const lines: string[] = [];
      let currentLine = '';

      for (const item of content.items) {
        if (!('str' in item)) continue;
        const textItem = item as { str: string; transform?: number[] };
        const y = Array.isArray(textItem.transform) ? Math.round(textItem.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = textItem.str;
        } else {
          currentLine += (currentLine && textItem.str && !currentLine.endsWith(' ') ? ' ' : '') + textItem.str;
        }
        if (y !== null) lastY = y;
      }
      if (currentLine.trim()) lines.push(currentLine.trim());

      const pageBlock = lines.join('\n').trim();
      if (pageBlock) {
        pageTexts.push(pageBlock);
      }
    }

    const joined = pageTexts.join('\n\n').trim();
    if (!joined) {
      warnings.push(
        'No selectable text was found in this PDF (it may contain scanned/image-only slides). Paste your notes text directly or use a text-based PDF.',
      );
      throw new Error(warnings[0]);
    }

    return {
      text: joined,
      fileName: file.name,
      pageCount: totalPages,
      warnings,
    };
  }

  throw new Error(`Unsupported document format "${file.name}". Upload a .txt, .md, or text-based .pdf file.`);
}
