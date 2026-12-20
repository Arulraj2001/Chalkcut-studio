import type { SlideAnnotationStroke } from '../types/project';

/**
 * Pure Canvas2D renderer for time-stamped live pen, highlighter, laser pointer,
 * arrow, rectangle, circle, and underline annotations.
 * Works identically inside live drawing canvas, Remotion preview, fast MP4 export, and PDF notes export.
 */
export function drawSceneAnnotationsAtTime(
  ctx: CanvasRenderingContext2D,
  strokes: SlideAnnotationStroke[] | undefined,
  width: number,
  height: number,
  localTimeSec: number | null, // null = draw full completed marks (e.g. PDF handout)
): void {
  if (!strokes || strokes.length === 0) return;

  const scale = width / 1920;

  for (const stroke of strokes) {
    if (!stroke.points || stroke.points.length === 0) continue;

    // Filter points visible at localTimeSec (or all when exporting static PDF)
    const pts =
      localTimeSec === null
        ? stroke.points
        : stroke.points.filter((p) => p.t <= localTimeSec + 0.001);
    if (pts.length === 0) continue;

    // Laser pointer fades cleanly after stroke ends
    let alpha = stroke.opacity;
    if (stroke.tool === 'laser') {
      if (localTimeSec === null) continue; // never print laser dot onto static PDF notes
      const lastPt = pts[pts.length - 1];
      const age = Math.max(0, localTimeSec - lastPt.t);
      const fadeSec = stroke.fadeAfterSec ?? 1.2;
      if (age > fadeSec) continue;
      alpha *= Math.max(0, 1 - age / fadeSec);
    }

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, stroke.width * scale);

    if (stroke.tool === 'highlighter') {
      ctx.globalCompositeOperation = 'multiply';
    }

    if (stroke.tool === 'laser') {
      const tip = pts[pts.length - 1];
      const tx = tip.x * width;
      const ty = tip.y * height;
      // Glowing tail
      if (pts.length >= 2) {
        const tailStart = Math.max(0, pts.length - 12);
        ctx.beginPath();
        ctx.moveTo(pts[tailStart].x * width, pts[tailStart].y * height);
        for (let i = tailStart + 1; i < pts.length; i++) {
          ctx.lineTo(pts[i].x * width, pts[i].y * height);
        }
        ctx.lineWidth = Math.max(3, stroke.width * 0.7 * scale);
        ctx.stroke();
      }
      // Glowing dot
      ctx.shadowColor = stroke.color;
      ctx.shadowBlur = 18 * scale;
      ctx.beginPath();
      ctx.arc(tx, ty, Math.max(7, stroke.width * 1.3 * scale), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      continue;
    }

    const first = pts[0];
    const last = pts[pts.length - 1];
    const x1 = first.x * width;
    const y1 = first.y * height;
    const x2 = last.x * width;
    const y2 = last.y * height;

    if (stroke.tool === 'rect') {
      ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    } else if (stroke.tool === 'circle') {
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const rx = Math.max(4, Math.abs(x2 - x1) / 2);
      const ry = Math.max(4, Math.abs(y2 - y1) / 2);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (stroke.tool === 'underline') {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y1);
      ctx.stroke();
    } else if (stroke.tool === 'arrow') {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const head = Math.max(12, stroke.width * 3.6 * scale);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
      ctx.stroke();
    } else {
      // Smooth freehand pen / highlighter
      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(x1, y1, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        for (let i = 1; i < pts.length - 1; i++) {
          const midX = ((pts[i].x + pts[i + 1].x) / 2) * width;
          const midY = ((pts[i].y + pts[i + 1].y) / 2) * height;
          ctx.quadraticCurveTo(pts[i].x * width, pts[i].y * height, midX, midY);
        }
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    }

    ctx.restore();
  }
}
