import React, { useMemo, useRef, useState } from 'react';
import {
  AudioWaveform,
  Copy,
  Download,
  Film,
  FolderOpen,
  HardDrive,
  ListChecks,
  NotebookPen,
  Palette,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Project } from '../../types/project';
import { formatDurationShort, getProjectDuration } from '../../engine/timelineMath';
import { PROJECT_TEMPLATES } from '../../data/templates';
import { useEditorStore } from '../../store/useEditorStore';
import { CreateProjectModal } from './CreateProjectModal';
import { CreateFromTextModal } from '../text-to-video/CreateFromTextModal';
import { McqCreatorModal } from '../mcq/McqCreatorModal';
import { SyncPresentationModal } from '../sync-studio/SyncPresentationModal';
import { BrandKitModal } from '../brand-kit/BrandKitModal';
import { PWAInstallButton } from '../pwa/PWAInstallButton';

interface DashboardViewProps {
  onOpenHelp: () => void;
}

function formatDate(ts: number): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ts));
}

const ProjectMiniPreview: React.FC<{ project: Project }> = ({ project }) => {
  const firstScene = project.scenes[0];
  const titleClip = project.clips.find((c) => c.sceneId === firstScene?.id && c.type === 'text');
  const bg = firstScene?.backgroundColor || project.settings.backgroundColor || '#FFFFFF';
  const isDarkBg = bg.toLowerCase() === '#0f172a' || bg.toLowerCase() === '#000000';

  return (
    <div
      className="relative flex aspect-video w-full flex-col items-center justify-center overflow-hidden rounded-t-xl border-b border-slate-200 px-5 text-center"
      style={{
        backgroundColor: bg,
        backgroundImage: firstScene?.backgroundAccent
          ? `radial-gradient(circle at 85% 20%, ${firstScene.backgroundAccent}24 0%, transparent 55%)`
          : undefined,
      }}
    >
      <div
        className="mb-2 h-1 w-10 rounded-full"
        style={{ backgroundColor: firstScene?.backgroundAccent || '#2563EB' }}
      />
      <p
        className={`line-clamp-2 text-sm font-bold leading-snug ${
          isDarkBg ? 'text-white' : 'text-slate-900'
        }`}
      >
        {titleClip?.textStyle?.text || project.name}
      </p>
      <p
        className={`mt-1 text-xs tabular-nums ${
          isDarkBg ? 'text-slate-300' : 'text-slate-500'
        }`}
      >
        {project.settings.aspectRatio} · {project.scenes.length}{' '}
        {project.scenes.length === 1 ? 'scene' : 'scenes'} ·{' '}
        {formatDurationShort(getProjectDuration(project))}
      </p>
    </div>
  );
};

export const DashboardView: React.FC<DashboardViewProps> = ({ onOpenHelp }) => {
  const projects = useEditorStore((s) => s.projects);
  const isHydrated = useEditorStore((s) => s.isHydrated);
  const storageError = useEditorStore((s) => s.storageError);
  const createProject = useEditorStore((s) => s.createProject);
  const openProject = useEditorStore((s) => s.openProject);
  const renameProject = useEditorStore((s) => s.renameProject);
  const duplicateProject = useEditorStore((s) => s.duplicateProject);
  const deleteProject = useEditorStore((s) => s.deleteProject);
  const exportProjectBackup = useEditorStore((s) => s.exportProjectBackup);
  const importProjectBackup = useEditorStore((s) => s.importProjectBackup);

  const [searchQuery, setSearchQuery] = useState('');
  const [templateCategory, setTemplateCategory] = useState<string>('All');
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [textModalOpen, setTextModalOpen] = useState(false);
  const [mcqModalOpen, setMcqModalOpen] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [brandKitOpen, setBrandKitOpen] = useState(false);
  const [createModalTemplateId, setCreateModalTemplateId] = useState<string | undefined>(undefined);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.settings.aspectRatio.includes(q),
    );
  }, [projects, searchQuery]);

  const templateCategories = useMemo(
    () => ['All', ...Array.from(new Set(PROJECT_TEMPLATES.map((t) => t.category)))],
    [],
  );

  const filteredTemplates = useMemo(() => {
    if (templateCategory === 'All') return PROJECT_TEMPLATES;
    return PROJECT_TEMPLATES.filter((t) => t.category === templateCategory);
  }, [templateCategory]);

  const handleOpenCreateModal = (tplId?: string) => {
    setCreateModalTemplateId(tplId);
    setCreateModalOpen(true);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await importProjectBackup(file);
      e.target.value = '';
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 h-16">
          <a
            href="#projects"
            className="text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            ChalkCut Studio
          </a>

          <nav aria-label="Dashboard sections" className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#projects" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Projects
            </a>
            <a href="#templates" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Templates
            </a>
            <a href="#privacy" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Local Privacy
            </a>
            <button
              type="button"
              onClick={onOpenHelp}
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Guide &amp; Storage
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setBrandKitOpen(true)}
              className="hidden lg:inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Palette className="h-4 w-4 text-indigo-600" />
              <span>Brand Kit</span>
            </button>
            <button
              type="button"
              onClick={() => setSyncModalOpen(true)}
              className="hidden sm:inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs lg:text-sm font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors whitespace-nowrap shrink-0"
            >
              <AudioWaveform className="h-4 w-4" />
              <span>Sync PPT</span>
            </button>
            <button
              type="button"
              onClick={() => setMcqModalOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs lg:text-sm font-semibold text-amber-800 hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0"
            >
              <ListChecks className="h-4 w-4" />
              <span>MCQ Video</span>
            </button>
            <button
              type="button"
              onClick={() => setTextModalOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs lg:text-sm font-semibold text-blue-700 hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
            >
              <NotebookPen className="h-4 w-4" />
              <span>From Text</span>
            </button>
            <button
              type="button"
              onClick={() => handleOpenCreateModal(undefined)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs lg:text-sm font-semibold text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-blue-600 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>New Project</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 sm:px-6 py-8 space-y-10">
        {storageError && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            <strong>Storage Warning:</strong> {storageError}
          </div>
        )}

        {/* Hero / Quick Actions Banner */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs">
          <div className="flex flex-col gap-6">
            <div className="max-w-3xl">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 [text-wrap:balance]">
                Educational video studio, running entirely in your browser
              </h1>
              <p className="mt-2.5 text-sm sm:text-base text-slate-600 leading-relaxed">
                Draft lessons slide-by-slide in Simple Scene Mode, sync your own PPT/PDF with
                recorded voice-over, or fine-tune every frame in the Multitrack Timeline.
                Narration, media, and video exports stay 100% private on your device.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setSyncModalOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors whitespace-nowrap"
              >
                <AudioWaveform className="h-4 w-4" />
                <span>Sync PPT + Audio</span>
              </button>
              <button
                type="button"
                onClick={() => setMcqModalOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 transition-colors whitespace-nowrap"
              >
                <ListChecks className="h-4 w-4" />
                <span>Create MCQ Video</span>
              </button>
              <button
                type="button"
                onClick={() => setTextModalOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-600 transition-colors whitespace-nowrap"
              >
                <NotebookPen className="h-4 w-4" />
                <span>Create Video from Text</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpenCreateModal('tpl_science')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
              >
                <Film className="h-4 w-4 text-blue-600" />
                <span>Start Sample Lesson</span>
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Upload className="h-4 w-4 text-slate-500" />
                <span>Import Backup</span>
              </button>
              <PWAInstallButton />
              <input
                ref={importInputRef}
                type="file"
                accept=".json,.chalkcut.json,application/json"
                onChange={handleImportFile}
                className="hidden"
                aria-label="Import portable project backup file"
              />
            </div>
          </div>
        </section>

        {/* Recent Projects Section */}
        <section id="projects" className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Your Local Projects</h2>
              <p className="text-xs text-slate-500 tabular-nums">
                {projects.length} {projects.length === 1 ? 'project' : 'projects'} saved in browser IndexedDB
              </p>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search projects..."
                aria-label="Search local projects"
                className="w-full min-h-[44px] rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          {!isHydrated ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-56 animate-pulse rounded-xl border border-slate-200 bg-white" />
              ))}
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
              <FolderOpen className="mx-auto h-10 w-10 text-slate-400" />
              <h3 className="mt-3 text-base font-semibold text-slate-900">
                {projects.length === 0 ? 'No projects yet' : 'No matching projects'}
              </h3>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600">
                {projects.length === 0
                  ? 'Create a blank project or choose an educational template below to start building your first video lesson.'
                  : 'Try a different search keyword or clear the search box.'}
              </p>
              <div className="mt-5 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => handleOpenCreateModal(undefined)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  <Plus className="h-4 w-4" />
                  <span>Create First Project</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredProjects.map((project) => (
                <article
                  key={project.id}
                  className="flex flex-col rounded-xl border border-slate-200 bg-white transition-shadow hover:shadow-sm"
                >
                  <button
                    type="button"
                    onClick={() => openProject(project.id)}
                    className="text-left focus-visible:outline-2 focus-visible:outline-blue-600 rounded-t-xl"
                    aria-label={`Open project ${project.name}`}
                  >
                    <ProjectMiniPreview project={project} />
                  </button>

                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      {renamingId === project.id ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void renameProject(project.id, renameDraft);
                            setRenamingId(null);
                          }}
                          className="flex items-center gap-2"
                        >
                          <input
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            aria-label="New project name"
                            autoFocus
                            className="w-full min-h-[40px] rounded-md border border-blue-500 px-2.5 py-1 text-sm font-semibold text-slate-900 focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="min-h-[40px] rounded-md bg-blue-600 px-3 text-xs font-semibold text-white"
                          >
                            Save
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openProject(project.id)}
                          className="block w-full truncate text-left text-base font-bold text-slate-900 hover:text-blue-600"
                        >
                          {project.name}
                        </button>
                      )}
                      <p className="mt-1 text-xs text-slate-500 tabular-nums">
                        Updated {formatDate(project.updatedAt)} · {project.settings.width}×{project.settings.height} · {project.settings.fps} fps
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={() => openProject(project.id)}
                        className="min-h-[40px] rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                      >
                        Open Editor
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(project.id);
                            setRenameDraft(project.name);
                          }}
                          aria-label={`Rename ${project.name}`}
                          title="Rename project"
                          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void duplicateProject(project.id)}
                          aria-label={`Duplicate ${project.name}`}
                          title="Duplicate project"
                          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void exportProjectBackup(project.id)}
                          aria-label={`Export backup for ${project.name}`}
                          title="Export portable backup (.chalkcut.json)"
                          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                        {confirmDeleteId === project.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              void deleteProject(project.id);
                              setConfirmDeleteId(null);
                            }}
                            className="min-h-[40px] rounded-lg bg-red-600 px-2.5 text-xs font-semibold text-white hover:bg-red-700"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(project.id)}
                            aria-label={`Delete ${project.name}`}
                            title="Delete project"
                            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Educational Templates Section */}
        <section id="templates" className="space-y-4">
          <div className="space-y-3">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Educational Video Templates</h2>
              <p className="text-xs text-slate-500">
                Ready-to-customize lesson blueprints for classrooms, explainers, and multilingual teaching
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {templateCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setTemplateCategory(cat)}
                  className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    templateCategory === cat
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredTemplates.map((tpl) => (
              <div
                key={tpl.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 hover:border-slate-300 transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-semibold" style={{ color: tpl.accent }}>
                      {tpl.category}
                    </span>
                    <span className="tabular-nums">
                      {tpl.aspectRatio} · {tpl.sceneCount} scenes
                    </span>
                  </div>
                  <h3 className="mt-2 text-base font-bold text-slate-900">{tpl.name}</h3>
                  <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{tpl.description}</p>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => handleOpenCreateModal(tpl.id)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-800 hover:bg-blue-600 hover:text-white hover:border-blue-600 transition-colors"
                  >
                    Use Template
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Local-First Privacy & Storage Transparency Section */}
        <section id="privacy" className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="flex gap-3.5">
              <ShieldCheck className="h-6 w-6 text-blue-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-slate-900">100% Local &amp; Private</h3>
                <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                  Your projects, imported images, videos, narration, and final renders never leave
                  your device. No account is required, and no remote rendering server is used.
                </p>
              </div>
            </div>
            <div className="flex gap-3.5">
              <HardDrive className="h-6 w-6 text-slate-700 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-slate-900">Browser Storage &amp; Backups</h3>
                <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                  Projects are persisted in IndexedDB and large media in OPFS. Clearing browser
                  site data can erase local projects—use <strong>Export Backup</strong> anytime to
                  save a portable <code className="font-mono text-xs">.chalkcut.json</code> copy.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <CreateProjectModal
        open={createModalOpen}
        initialTemplateId={createModalTemplateId}
        onClose={() => setCreateModalOpen(false)}
        onCreate={async (params) => {
          await createProject(params);
        }}
      />
      <CreateFromTextModal open={textModalOpen} onClose={() => setTextModalOpen(false)} />
      <McqCreatorModal open={mcqModalOpen} onClose={() => setMcqModalOpen(false)} />
      <SyncPresentationModal open={syncModalOpen} onClose={() => setSyncModalOpen(false)} />
      <BrandKitModal open={brandKitOpen} onClose={() => setBrandKitOpen(false)} />
    </div>
  );
};
