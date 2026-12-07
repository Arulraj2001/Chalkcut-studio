import React, { useState } from 'react';
import {
  ArrowLeft,
  Download,
  HelpCircle,
  Layers,
  LayoutGrid,
  Redo2,
  Settings,
  Undo2,
} from 'lucide-react';
import type { Project } from '../../types/project';
import { useEditorStore } from '../../store/useEditorStore';

interface WorkspaceHeaderProps {
  project: Project;
  onOpenExport: () => void;
  onOpenSettings: () => void;
  onOpenHelp: () => void;
}

export const WorkspaceHeader: React.FC<WorkspaceHeaderProps> = ({
  project,
  onOpenExport,
  onOpenSettings,
  onOpenHelp,
}) => {
  const editorMode = useEditorStore((s) => s.editorMode);
  const setEditorMode = useEditorStore((s) => s.setEditorMode);
  const closeProject = useEditorStore((s) => s.closeProject);
  const renameProject = useEditorStore((s) => s.renameProject);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const canUndo = useEditorStore((s) => s.past.length > 0);
  const canRedo = useEditorStore((s) => s.future.length > 0);
  const autosaveStatus = useEditorStore((s) => s.autosaveStatus);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(project.name);

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-3 sm:px-4">
      {/* Left: Back + Editable Project Title */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={closeProject}
          aria-label="Back to Dashboard"
          title="Back to Dashboard"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <div className="min-w-0">
          {editingTitle ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void renameProject(project.id, titleDraft);
                setEditingTitle(false);
              }}
            >
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => {
                  void renameProject(project.id, titleDraft);
                  setEditingTitle(false);
                }}
                aria-label="Edit project title"
                autoFocus
                className="w-40 sm:w-56 rounded border border-blue-500 px-2 py-1 text-sm font-bold text-slate-900 focus:outline-none"
              />
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setTitleDraft(project.name);
                setEditingTitle(true);
              }}
              className="block max-w-[140px] sm:max-w-[240px] truncate text-left text-sm font-bold text-slate-900 hover:text-blue-600"
              title="Click to rename project"
            >
              {project.name}
            </button>
          )}
          <p className="hidden sm:block text-[11px] text-slate-500 tabular-nums">
            {autosaveStatus === 'saving'
              ? 'Saving locally...'
              : autosaveStatus === 'error'
                ? 'Storage save error'
                : 'Saved locally'}{' '}
            · {project.settings.aspectRatio}
          </p>
        </div>
      </div>

      {/* Center: Mode Switcher (Shared Project Model) */}
      <div
        role="tablist"
        aria-label="Editor workspace mode"
        className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 shrink-0"
      >
        <button
          type="button"
          role="tab"
          aria-selected={editorMode === 'simple'}
          onClick={() => setEditorMode('simple')}
          className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-2.5 sm:px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
            editorMode === 'simple'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <LayoutGrid className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Simple Scene Mode</span>
          <span className="sm:hidden">Scenes</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={editorMode === 'timeline'}
          onClick={() => setEditorMode('timeline')}
          className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-2.5 sm:px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
            editorMode === 'timeline'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Advanced Timeline</span>
          <span className="sm:hidden">Timeline</span>
        </button>
      </div>

      {/* Right: Undo / Redo / Settings / Help / Export CTA */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        <button
          type="button"
          disabled={!canUndo}
          onClick={undo}
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30"
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={!canRedo}
          onClick={redo}
          aria-label="Redo"
          title="Redo (Ctrl+Y)"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30"
        >
          <Redo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Project settings"
          title="Project settings"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
        >
          <Settings className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onOpenHelp}
          aria-label="Shortcuts and local storage guide"
          title="Shortcuts & Help"
          className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
        >
          <HelpCircle className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-600 px-3 sm:px-4 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export Video</span>
        </button>
      </div>
    </header>
  );
};
