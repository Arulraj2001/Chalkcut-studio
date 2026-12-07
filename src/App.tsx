import React, { useEffect, useState } from 'react';
import { CheckCircle2, Info, AlertCircle, X } from 'lucide-react';
import { flushPendingAutosave, useActiveProject, useEditorStore } from './store/useEditorStore';
import { DashboardView } from './features/dashboard/DashboardView';
import { WorkspaceHeader } from './features/shell/WorkspaceHeader';
import { SimpleSceneEditor } from './features/simple-mode/SimpleSceneEditor';
import { AdvancedTimelineEditor } from './features/timeline/AdvancedTimelineEditor';
import { ExportModal } from './features/export/ExportModal';
import { ProjectSettingsModal } from './features/shell/ProjectSettingsModal';
import { HelpAndPrivacyModal } from './features/shell/HelpAndPrivacyModal';
import { OfflineIndicator } from './features/pwa/OfflineIndicator';

export default function App() {
  const hydrate = useEditorStore((s) => s.hydrate);
  const activeProject = useActiveProject();
  const editorMode = useEditorStore((s) => s.editorMode);
  const toasts = useEditorStore((s) => s.toasts);
  const dismissToast = useEditorStore((s) => s.dismissToast);

  const [exportOpen, setExportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    void hydrate();
    const onFlush = () => flushPendingAutosave();
    window.addEventListener('pagehide', onFlush);
    window.addEventListener('beforeunload', onFlush);
    return () => {
      window.removeEventListener('pagehide', onFlush);
      window.removeEventListener('beforeunload', onFlush);
    };
  }, [hydrate]);

  // Global editor keyboard shortcuts (ignored when typing inside inputs/textareas)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (isTyping) return;
      const state = useEditorStore.getState();
      if (!state.activeProjectId) return;

      if (e.key === 'Escape') {
        if (state.selectedClipIds.length > 0) {
          state.setSelectedClipIds([]);
        }
      } else if (e.code === 'Space') {
        e.preventDefault();
        state.setIsPlaying(!state.isPlaying);
      } else if (e.key === ',') {
        e.preventDefault();
        state.setIsPlaying(false);
        state.setCurrentFrame(state.currentFrame - 1);
      } else if (e.key === '.') {
        e.preventDefault();
        state.setIsPlaying(false);
        state.setCurrentFrame(state.currentFrame + 1);
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        state.splitSelectedClipAtPlayhead();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (state.selectedClipIds.length > 0) {
          e.preventDefault();
          state.deleteSelectedClips();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        state.undo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        state.redo();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="flex h-full min-h-screen flex-col bg-white text-slate-900">
      {!activeProject ? (
        <DashboardView onOpenHelp={() => setHelpOpen(true)} />
      ) : (
        <div className="flex h-screen flex-col overflow-hidden">
          <WorkspaceHeader
            project={activeProject}
            onOpenExport={() => setExportOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenHelp={() => setHelpOpen(true)}
          />

          {editorMode === 'simple' ? (
            <SimpleSceneEditor project={activeProject} />
          ) : (
            <AdvancedTimelineEditor project={activeProject} />
          )}

          <ExportModal
            open={exportOpen}
            project={activeProject}
            onClose={() => setExportOpen(false)}
          />
          <ProjectSettingsModal
            open={settingsOpen}
            project={activeProject}
            onClose={() => setSettingsOpen(false)}
          />
        </div>
      )}

      <HelpAndPrivacyModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <OfflineIndicator />

      {/* Toast Notification Stack */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex max-w-sm flex-col gap-2"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-lg ${
                toast.kind === 'error'
                  ? 'border-red-200 bg-red-50 text-red-900'
                  : toast.kind === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-800'
              }`}
            >
              {toast.kind === 'error' ? (
                <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
              ) : toast.kind === 'success' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              ) : (
                <Info className="h-4 w-4 text-blue-600 shrink-0" />
              )}
              <span className="flex-1">{toast.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
