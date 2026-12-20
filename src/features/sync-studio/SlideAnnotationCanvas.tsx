import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Circle,
  Highlighter,
  Minus,
  PenTool,
  Pointer,
  Square,
  Undo2,
} from 'lucide-react';
import type { AnnotationTool, SlideAnnotationStroke } from '../../types/project';
import { drawSceneAnnotationsAtTime } from '../../engine/annotationRenderer';
import { ConfirmActionButton } from '../../components/ConfirmActionButton';

interface SlideAnnotationCanvasProps {
  previewUrl: string;
  strokes: SlideAnnotationStroke[];
  /** Current timestamp in seconds relative to slide start (for time-stamping strokes + animated preview). */
  getCurrentTimeSec: () => number;
  /** When true, show live completed strokes while drawing; when playing back, pass playTimeSec to animate! */
  playTimeSec?: number | null;
  onChangeStrokes: (next: SlideAnnotationStroke[]) => void;
  webcamStream?: MediaStream | null;
  compactToolbar?: boolean;
  overlayBadge?: React.ReactNode;
  captionText?: string;
}

const COLORS = ['#EF4444', '#2563EB', '#16A34A', '#F59E0B', '#9333EA', '#0F172A', '#FFFFFF'];

const TOOL_BUTTONS: Array<{ id: AnnotationTool; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'pen', label: 'Pen', icon: PenTool },
  { id: 'highlighter', label: 'Highlight', icon: Highlighter },
  { id: 'laser', label: 'Laser', icon: Pointer },
  { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
  { id: 'rect', label: 'Box', icon: Square },
  { id: 'circle', label: 'Circle', icon: Circle },
  { id: 'underline', label: 'Line', icon: Minus },
];

export const SlideAnnotationCanvas: React.FC<SlideAnnotationCanvasProps> = ({
  previewUrl,
  strokes,
  getCurrentTimeSec,
  playTimeSec = null,
  onChangeStrokes,
  webcamStream = null,
  compactToolbar = false,
  overlayBadge,
  captionText,
}) => {
  const [activeTool, setActiveTool] = useState<AnnotationTool | 'none'>('none');
  const [color, setColor] = useState('#EF4444');
  const [brushWidth, setBrushWidth] = useState(6);
  const [activeStroke, setActiveStroke] = useState<SlideAnnotationStroke | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const webcamVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (webcamVideoRef.current) {
      webcamVideoRef.current.srcObject = webcamStream;
    }
  }, [webcamStream]);

  // Repaint annotation canvas whenever strokes, activeStroke, or playback time changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const list = activeStroke ? [...strokes, activeStroke] : strokes;
    drawSceneAnnotationsAtTime(ctx, list, canvas.width, canvas.height, playTimeSec);
  }, [strokes, activeStroke, playTimeSec]);

  const toNormPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
      t: Number(Math.max(0, getCurrentTimeSec()).toFixed(3)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTool === 'none') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = toNormPoint(e);
    setActiveStroke({
      id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tool: activeTool,
      color: activeTool === 'highlighter' ? '#FACC15' : color,
      width: activeTool === 'highlighter' ? Math.max(24, brushWidth * 4) : brushWidth,
      opacity: activeTool === 'highlighter' ? 0.45 : 1,
      points: [pt],
      fadeAfterSec: activeTool === 'laser' ? 1.2 : undefined,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeStroke) return;
    const pt = toNormPoint(e);
    setActiveStroke((prev) => {
      if (!prev) return null;
      if (prev.tool === 'rect' || prev.tool === 'circle' || prev.tool === 'arrow' || prev.tool === 'underline') {
        return { ...prev, points: [prev.points[0], pt] };
      }
      return { ...prev, points: [...prev.points, pt] };
    });
  };

  const handlePointerUp = () => {
    if (!activeStroke) return;
    onChangeStrokes([...strokes, activeStroke]);
    setActiveStroke(null);
  };

  return (
    <div className="space-y-1.5">
      {/* Slide + Drawing Canvas Overlay */}
      <div className="relative overflow-hidden rounded-xl border border-slate-300 bg-slate-950 aspect-video select-none">
        <img src={previewUrl} alt="Slide preview" className="h-full w-full object-contain pointer-events-none" />

        <canvas
          ref={canvasRef}
          width={1280}
          height={720}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`absolute inset-0 h-full w-full touch-none ${
            activeTool === 'none' ? 'pointer-events-none' : 'cursor-crosshair'
          }`}
        />

        {overlayBadge}

        {webcamStream && (
          <video
            ref={webcamVideoRef}
            autoPlay
            muted
            playsInline
            className="absolute bottom-3 right-3 h-20 w-20 rounded-full border-2 border-white object-cover shadow-lg pointer-events-none"
          />
        )}

        {captionText && (
          <div className="absolute bottom-2 inset-x-3 rounded-lg bg-slate-950/85 px-2.5 py-1 text-center text-[11px] font-medium text-white pointer-events-none">
            {captionText}
          </div>
        )}
      </div>

      {/* Pen / Marker / Laser Toolbar */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5">
        <button
          type="button"
          onClick={() => setActiveTool('none')}
          className={`rounded px-2 py-1 text-[10px] font-bold transition ${
            activeTool === 'none' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          View
        </button>
        {TOOL_BUTTONS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            title={label}
            onClick={() => setActiveTool(activeTool === id ? 'none' : id)}
            className={`inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-semibold transition ${
              activeTool === id
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Icon className="h-3 w-3" />
            {!compactToolbar && <span>{label}</span>}
          </button>
        ))}

        {activeTool !== 'none' && activeTool !== 'highlighter' && (
          <div className="flex items-center gap-1 pl-1 border-l border-slate-200">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Color ${c}`}
                onClick={() => setColor(c)}
                className={`h-4 w-4 rounded-full border ${
                  color === c ? 'ring-2 ring-indigo-500 border-white' : 'border-slate-300'
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
            <input
              type="range"
              min={3}
              max={16}
              value={brushWidth}
              onChange={(e) => setBrushWidth(Number(e.target.value))}
              title="Brush thickness"
              className="w-12 accent-indigo-600"
            />
          </div>
        )}

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            title="Undo last mark"
            disabled={strokes.length === 0}
            onClick={() => onChangeStrokes(strokes.slice(0, -1))}
            className="inline-flex items-center gap-0.5 rounded border border-slate-200 px-1.5 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-35"
          >
            <Undo2 className="h-3 w-3" />
          </button>
          {strokes.length > 0 && (
            <ConfirmActionButton
              label={`Clear (${strokes.length})`}
              confirmLabel="Clear?"
              onConfirm={() => onChangeStrokes([])}
            />
          )}
        </div>
      </div>
    </div>
  );
};
