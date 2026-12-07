import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { ASPECT_RATIO_DIMENSIONS, type AspectRatio } from '../../types/project';
import { PROJECT_TEMPLATES } from '../../data/templates';

interface CreateProjectModalProps {
  open: boolean;
  initialTemplateId?: string;
  onClose: () => void;
  onCreate: (params: {
    name: string;
    aspectRatio: AspectRatio;
    fps: number;
    backgroundColor: string;
    resolutionScale: '1080p' | '720p';
    templateId?: string;
  }) => Promise<void>;
}

const BG_SWATCHES = ['#FFFFFF', '#F8FAFC', '#EFF6FF', '#F0FDF4', '#FEFCE8', '#0F172A'];

export const CreateProjectModal: React.FC<CreateProjectModalProps> = ({
  open,
  initialTemplateId,
  onClose,
  onCreate,
}) => {
  const [name, setName] = useState('');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [resolutionScale, setResolutionScale] = useState<'1080p' | '720p'>('1080p');
  const [fps, setFps] = useState<number>(30);
  const [backgroundColor, setBackgroundColor] = useState('#FFFFFF');
  const [templateId, setTemplateId] = useState<string>(initialTemplateId ?? '');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const tpl = PROJECT_TEMPLATES.find((t) => t.id === initialTemplateId);
    setTemplateId(initialTemplateId ?? '');
    setName(tpl ? tpl.name : '');
    setAspectRatio(tpl?.aspectRatio ?? '16:9');
    setResolutionScale('1080p');
    setFps(30);
    setBackgroundColor('#FFFFFF');
    setError(null);
  }, [open, initialTemplateId]);

  if (!open) return null;

  const dims = ASPECT_RATIO_DIMENSIONS[aspectRatio];
  const resolvedW = resolutionScale === '720p' ? Math.round((dims.width * 2) / 3) : dims.width;
  const resolvedH = resolutionScale === '720p' ? Math.round((dims.height * 2) / 3) : dims.height;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter a project name.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        aspectRatio,
        fps,
        backgroundColor,
        resolutionScale,
        templateId: templateId || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create project.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-project-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl my-auto">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <h2 id="create-project-title" className="text-lg font-bold text-slate-900">
            Create New Video Project
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close create project dialog"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          <div>
            <label htmlFor="project-name-input" className="block text-sm font-medium text-slate-700">
              Project Name
            </label>
            <input
              id="project-name-input"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. Photosynthesis 101"
              autoFocus
              className="mt-1.5 w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
            {error && <p className="mt-1.5 text-xs font-medium text-red-600">{error}</p>}
          </div>

          <div>
            <label htmlFor="project-template-select" className="block text-sm font-medium text-slate-700">
              Starting Blueprint
            </label>
            <select
              id="project-template-select"
              value={templateId}
              onChange={(e) => {
                const nextId = e.target.value;
                setTemplateId(nextId);
                const tpl = PROJECT_TEMPLATES.find((t) => t.id === nextId);
                if (tpl) {
                  setAspectRatio(tpl.aspectRatio);
                  if (!name.trim()) setName(tpl.name);
                }
              }}
              className="mt-1.5 w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              <option value="">Blank Educational Project (1 Intro Slide)</option>
              {PROJECT_TEMPLATES.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.category} — {tpl.name} ({tpl.sceneCount} scenes)
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-700">Aspect Ratio</span>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {(['16:9', '9:16', '1:1'] as AspectRatio[]).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => setAspectRatio(ratio)}
                  className={`min-h-[44px] rounded-lg border px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    aspectRatio === ratio
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {ratio === '16:9' ? '16:9 Landscape' : ratio === '9:16' ? '9:16 Portrait' : '1:1 Square'}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
              Canvas dimensions: {resolvedW} × {resolvedH} px
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="project-res-select" className="block text-sm font-medium text-slate-700">
                Export Target
              </label>
              <select
                id="project-res-select"
                value={resolutionScale}
                onChange={(e) => setResolutionScale(e.target.value as '1080p' | '720p')}
                className="mt-1.5 w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="1080p">1080p Full HD (Default)</option>
                <option value="720p">720p HD (Faster export)</option>
              </select>
            </div>

            <div>
              <label htmlFor="project-fps-select" className="block text-sm font-medium text-slate-700">
                Frame Rate
              </label>
              <select
                id="project-fps-select"
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="mt-1.5 w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none tabular-nums"
              >
                <option value={30}>30 FPS (Recommended)</option>
                <option value={24}>24 FPS (Cinematic)</option>
                <option value={60}>60 FPS (High Motion)</option>
              </select>
            </div>
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-700">Default Scene Background</span>
            <div className="mt-2 flex items-center gap-2.5 flex-wrap">
              {BG_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setBackgroundColor(hex)}
                  aria-label={`Set background color ${hex}`}
                  className={`h-9 w-9 rounded-lg border transition-transform ${
                    backgroundColor === hex
                      ? 'border-blue-600 ring-2 ring-blue-600/30 scale-105'
                      : 'border-slate-300 hover:scale-105'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
              <label className="ml-2 inline-flex items-center gap-2 text-xs text-slate-600">
                <span>Custom</span>
                <input
                  type="color"
                  value={backgroundColor}
                  onChange={(e) => setBackgroundColor(e.target.value)}
                  className="h-9 w-11 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                />
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {submitting ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
