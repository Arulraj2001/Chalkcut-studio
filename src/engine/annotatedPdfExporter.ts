/**
 * Zero-dependency multi-page PDF Handout Writer (pure TypeScript).
 * Embeds annotated 16:9 slide JPEGs directly into a valid PDF 1.4 document so students
 * can download crisp annotated lecture notes right after recording/exporting!
 */
export interface PdfJpegPageInput {
  jpegBytes: Uint8Array;
  widthPx: number;
  heightPx: number;
}

export function buildMultiPageJpegPdfBlob(pages: PdfJpegPageInput[]): Blob {
  if (pages.length === 0) throw new Error('At least one slide page is required.');

  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const pushStr = (s: string) => {
    const b = enc.encode(s);
    chunks.push(b);
    offset += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    offset += b.length;
  };

  // Object layout:
  // 1 = Catalog, 2 = Pages, then per page i (0..N-1):
  //   imgObj = 3 + i*3
  //   contentObj = 4 + i*3
  //   pageObj = 5 + i*3
  const offsets: number[] = [0];
  pushStr('%PDF-1.4\n%');
  pushBytes(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const startObj = (num: number) => {
    offsets[num] = offset;
    pushStr(`${num} 0 obj\n`);
  };

  const pageKids: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    pageKids.push(`${5 + i * 3} 0 R`);
  }

  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  startObj(2);
  pushStr(`<< /Type /Pages /Kids [${pageKids.join(' ')}] /Count ${pages.length} >>\nendobj\n`);

  pages.forEach((p, i) => {
    const imgNum = 3 + i * 3;
    const contNum = 4 + i * 3;
    const pageNum = 5 + i * 3;
    // PDF points at 72 DPI: standard 16:9 widescreen slide = 960 x 540 pt
    const ptW = 960;
    const ptH = Math.round(ptW * (p.heightPx / Math.max(1, p.widthPx)));

    startObj(imgNum);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${p.widthPx} /Height ${p.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`,
    );
    pushBytes(p.jpegBytes);
    pushStr('\nendstream\nendobj\n');

    const stream = `q\n${ptW} 0 0 ${ptH} 0 0 cm\n/Im${i} Do\nQ\n`;
    const streamBytes = enc.encode(stream);
    startObj(contNum);
    pushStr(`<< /Length ${streamBytes.length} >>\nstream\n`);
    pushBytes(streamBytes);
    pushStr('endstream\nendobj\n');

    startObj(pageNum);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW} ${ptH}] /Resources << /XObject << /Im${i} ${imgNum} 0 R >> >> /Contents ${contNum} 0 R >>\nendobj\n`,
    );
  });

  const xrefOffset = offset;
  const totalObjs = 2 + pages.length * 3;
  pushStr(`xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`);
  for (let o = 1; o <= totalObjs; o++) {
    pushStr(`${String(offsets[o]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}

export async function exportAnnotatedSlidesToPdfBlob(
  slides: Array<{ previewUrl: string; width: number; height: number; annotations?: import('../types/project').SlideAnnotationStroke[] }>,
  drawFn: (ctx: CanvasRenderingContext2D, strokes: import('../types/project').SlideAnnotationStroke[] | undefined, w: number, h: number, t: number | null) => void,
): Promise<Blob> {
  const pages: PdfJpegPageInput[] = [];
  for (const s of slides) {
    const outW = 1280;
    const outH = Math.round(outW * ((s.height || 1080) / Math.max(1, s.width || 1920)));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Slide image failed to decode for PDF export.'));
      el.src = s.previewUrl;
    });
    ctx.drawImage(img, 0, 0, outW, outH);
    drawFn(ctx, s.annotations, outW, outH, null);

    const jpegBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to encode PDF page JPEG'))), 'image/jpeg', 0.88);
    });
    pages.push({
      jpegBytes: new Uint8Array(await jpegBlob.arrayBuffer()),
      widthPx: outW,
      heightPx: outH,
    });
  }
  return buildMultiPageJpegPdfBlob(pages);
}
