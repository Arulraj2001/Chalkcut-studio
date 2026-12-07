import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { ASPECT_RATIO_DIMENSIONS, type AspectRatio, type Project } from '../../types/project';
import { useEditorStore } from '../../store/useEditorStore';

interface ProjectSettingsModalProps {
  open: boolean;
  project: Project;
  onClose: () => void;
}

export const ProjectSettingsModal: React.FC<ProjectSettingsModalProps> = ({
  open,
  project,
  onClose,
}) => {
  const updateProjectSettings = useEditorStore((s) => s.updateProjectSettings);
  const exportProjectBackup = useEditorStore((s) => s.exportProjectBackup);

  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(project.settings.aspectRatio);
  const [fps, setFps] = useState(project.settings.fps);
  const [bg, setBg] = useState(project.settings.backgroundColor);

  useEffect(() => {
    if (!open) return;
    setName(project.name);
    setDescription(project.description);
    setAspectRatio(project.settings.aspectRatio);
    setFps(project.settings.fps);
    setBg(project.settings.backgroundColor);
  }, [open, project]);

  if (!open) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const dims = ASPECT_RATIO_DIMENSIONS[aspectRatio];
    updateProjectSettings({
      name: name.trim() || project.name,
      description,
      aspectRatio,
      width: dims.width,
      height: dims.height,
      fps,
      backgroundColor: bg,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-settings-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <h2 id="project-settings-title" className="text-base font-bold text-slate-900">
            Project Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close project settings"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="mt-4 space-y-4">
          <div>
            <label htmlFor="settings-name" className="block text-xs font-semibold text-slate-700">
              Project Name
            </label>
            <input
              id="settings-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>

          <div>
            <label htmlFor="settings-desc" className="block text-xs font-semibold text-slate-700">
              Description
            </label>
            <input
              id="settings-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="settings-aspect" className="block text-xs font-semibold text-slate-700">
                Aspect Ratio
              </label>
              <select
                id="settings-aspect"
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
              >
                <option value="16:9">16:9 (1920 × 1080)</option>
                <option value="9:16">9:16 (1080 × 1920)</option>
                <option value="1:1">1:1 (1080 × 1080)</option>
              </select>
            </div>
            <div>
              <label htmlFor="settings-fps" className="block text-xs font-semibold text-slate-700">
                Frame Rate
              </label>
              <select
                id="settings-fps"
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs tabular-nums"
              >
                <option value={30}>30 FPS</option>
                <option value={24}>24 FPS</option>
                <option value={60}>60 FPS</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="settings-bg" className="block text-xs font-semibold text-slate-700">
              Default Canvas Background
            </label>
            <div className="mt-1 flex items-center gap-2">
              <input
                id="settings-bg"
                type="color"
                value={bg}
                onChange={(e) => setBg(e.target.value)}
                className="h-9 w-11 rounded border border-slate-300 p-0.5"
              />
              <span className="font-mono text-xs text-slate-600">{bg}</span>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => void exportProjectBackup(project.id)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Download .chalkcut.json Backup
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] rounded-lg border border-slate-200 px-3.5 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Save Changes
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
