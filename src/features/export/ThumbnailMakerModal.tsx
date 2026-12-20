import React, { useEffect, useRef, useState } from 'react';
import { Download, Image as ImageIcon, X } from 'lucide-react';
import type { Project } from '../../types/project';
import { loadBrandKit } from '../../engine/brandKitStore';

interface ThumbnailMakerModalProps {
  open: boolean;
  project: Project;
  onClose: () => void;
}

export const ThumbnailMakerModal: React.FC<ThumbnailMakerModalProps> = ({ open, project, onClose }) => {
  const kit = loadBrandKit();
  const [headline, setHeadline] = useState(project.scenes[0]?.title || project.name);
  const [badgeText, setBadgeText] = useState(kit.channelName || 'COMPLETE ONE-SHOT');
  const [subtitle, setSubtitle] = useState(`${project.scenes.length} Visual Slides · Mastered Audio`);
  const [bgColor, setBgColor] = useState(kit.primaryColor || '#312E81');
  const [accentColor, setAccentColor] = useState('#FACC15');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d')!;
    const W = 1280;
    const H = 720;

    // Rich gradient background
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#0F172A');
    grad.addColorStop(0.55, bgColor);
    grad.addColorStop(1, '#1E1B4B');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle geometric accent circles
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.beginPath();
    ctx.arc(W * 0.9, H * 0.18, 220, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(W * 0.12, H * 0.88, 170, 0, Math.PI * 2);
    ctx.fill();

    // Accent bar on left
    ctx.fillStyle = accentColor;
    ctx.fillRect(54, 78, 12, H - 156);

    // Top badge pill
    if (badgeText.trim()) {
      ctx.font = '800 28px "Plus Jakarta Sans", system-ui, sans-serif';
      const bw = Math.min(720, ctx.measureText(badgeText.toUpperCase()).width + 52);
      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.roundRect(96, 86, bw, 58, 14);
      ctx.fill();
      ctx.fillStyle = '#0F172A';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(badgeText.toUpperCase().slice(0, 34), 122, 115);
    }

    // Main Bold Headline (wrapped cleanly up to 3 lines)
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    const fontSize = headline.length > 42 ? 70 : headline.length > 26 ? 82 : 96;
    ctx.font = `900 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const words = headline.trim().split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(next).width <= W - 200 || !cur) cur = next;
      else {
        lines.push(cur);
        cur = w;
        if (lines.length >= 3) break;
      }
    }
    if (cur && lines.length < 3) lines.push(cur);

    lines.forEach((ln, idx) => {
      ctx.shadowColor = 'rgba(0,0,0,0.42)';
      ctx.shadowBlur = 16;
      ctx.fillText(ln, 96, 190 + idx * (fontSize * 1.12));
    });
    ctx.shadowBlur = 0;

    // Subtitle footer pill
    if (subtitle.trim()) {
      ctx.font = '700 32px "DM Sans", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillText(subtitle.slice(0, 56), 96, H - 122);
    }
  }, [open, headline, badgeText, subtitle, bgColor, accentColor]);

  if (!open) return null;

  const downloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_thumbnail_1280x720.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }, 'image/png');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="thumb-maker-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-3xl rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <ImageIcon className="h-5 w-5 text-indigo-600" />
            <div>
              <h2 id="thumb-maker-title" className="text-base font-bold text-slate-900">
                Auto YouTube Thumbnail Maker (1280×720)
              </h2>
              <p className="text-xs text-slate-500">Download high-contrast thumbnails styled with your Brand Kit</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close thumbnail maker"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <canvas
            ref={canvasRef}
            width={1280}
            height={720}
            className="w-full rounded-xl border border-slate-300 shadow-sm aspect-video"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1 sm:col-span-2">
              <span className="font-semibold text-slate-700">Bold Headline</span>
              <input
                type="text"
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-slate-700">Top Badge Pill</span>
              <input
                type="text"
                value={badgeText}
                onChange={(e) => setBadgeText(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-slate-700">Subtitle</span>
              <input
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="flex items-center gap-2">
              <span className="font-semibold text-slate-700">Theme Color:</span>
              <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} className="h-8 w-12 rounded border" />
            </label>
            <label className="flex items-center gap-2">
              <span className="font-semibold text-slate-700">Accent:</span>
              <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="h-8 w-12 rounded border" />
            </label>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-6 py-3.5">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            Close
          </button>
          <button
            type="button"
            onClick={downloadPng}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            <Download className="h-4 w-4" />
            <span>Download PNG (1280×720)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
