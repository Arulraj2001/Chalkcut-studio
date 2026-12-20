import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Mic,
  Plus,
  Shapes,
  Sliders,
  Trash2,
  Type,
} from 'lucide-react';
import type { Project, ShapeKind } from '../../types/project';
import { SCENE_TEMPLATES, type SceneTemplateKind } from '../../data/templates';
import { useEditorStore } from '../../store/useEditorStore';
import { UnifiedPreviewPlayer } from '../preview/UnifiedPreviewPlayer';
import { PropertiesInspector } from '../inspector/PropertiesInspector';
import { MediaLibraryPanel } from '../media/MediaLibraryPanel';
import { AudioAndTtsPanel } from '../audio/AudioAndTtsPanel';

interface SimpleSceneEditorProps {
  project: Project;
}

type LeftTab = 'templates' | 'elements' | 'media' | 'audio';
type MobileTab = 'canvas' | 'add' | 'scenes' | 'inspector';

const SHAPE_OPTIONS: Array<{ kind: ShapeKind; label: string; fill: string }> = [
  { kind: 'sketch-box', label: 'Sketch Box', fill: '#0F172A' },
  { kind: 'sketch-circle', label: 'Red Circle', fill: '#DC2626' },
  { kind: 'sketch-arrow', label: 'Curved Arrow', fill: '#DC2626' },
  { kind: 'highlighter', label: 'Highlighter', fill: '#FEF08A' },
  { kind: 'sticky-note', label: 'Sticky Note', fill: '#FEF08A' },
  { kind: 'stamp', label: 'Key Stamp', fill: '#15803D' },
  { kind: 'rounded-rect', label: 'Highlight Card', fill: '#EFF6FF' },
  { kind: 'callout', label: 'Callout Box', fill: '#FEF3C7' },
  { kind: 'arrow', label: 'Pointer Arrow', fill: '#2563EB' },
  { kind: 'divider', label: 'Accent Divider', fill: '#2563EB' },
];

export const SimpleSceneEditor: React.FC<SimpleSceneEditorProps> = ({ project }) => {
  const activeSceneId = useEditorStore((s) => s.activeSceneId);
  const setActiveSceneId = useEditorStore((s) => s.setActiveSceneId);
  const setEditorMode = useEditorStore((s) => s.setEditorMode);
  const addSceneFromTemplate = useEditorStore((s) => s.addSceneFromTemplate);
  const insertBlankSceneAt = useEditorStore((s) => s.insertBlankSceneAt);
  const duplicateScene = useEditorStore((s) => s.duplicateScene);
  const deleteScene = useEditorStore((s) => s.deleteScene);
  const reorderScene = useEditorStore((s) => s.reorderScene);
  const addTextToActiveScene = useEditorStore((s) => s.addTextToActiveScene);
  const addShapeToActiveScene = useEditorStore((s) => s.addShapeToActiveScene);

  const [leftTab, setLeftTab] = useState<LeftTab>('templates');
  const [mobileTab, setMobileTab] = useState<MobileTab>('canvas');
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const renderLeftPanelContent = () => (
    <div className="flex h-full flex-col">
      <div className="grid grid-cols-4 border-b border-slate-200 bg-slate-50/70">
        {(
          [
            ['templates', 'Slides', LayoutTemplate],
            ['elements', 'Elements', Shapes],
            ['media', 'Media', ImageIcon],
            ['audio', 'Audio', Mic],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setLeftTab(key)}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 border-b-2 text-[11px] font-semibold transition-colors ${
              leftTab === key
                ? 'border-blue-600 bg-white text-blue-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Icon className="h-4 w-4" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5">
        {leftTab === 'templates' && (
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-slate-700">Add Educational Scene Slide</p>
            {SCENE_TEMPLATES.map((tpl) => (
              <button
                key={tpl.kind}
                type="button"
                onClick={() => addSceneFromTemplate(tpl.kind as SceneTemplateKind)}
                className="flex w-full items-start justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-blue-500 hover:bg-blue-50/30 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">{tpl.name}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">{tpl.description}</p>
                </div>
                <Plus className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
              </button>
            ))}
          </div>
        )}

        {leftTab === 'elements' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">Add Text</p>
              <button
                type="button"
                onClick={() => addTextToActiveScene('Lesson Heading')}
                className="flex w-full min-h-[44px] items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-left hover:border-blue-500"
              >
                <Type className="h-4 w-4 text-blue-600" />
                <span className="text-sm font-bold text-slate-900">Add Heading</span>
              </button>
              <button
                type="button"
                onClick={() => addTextToActiveScene('Key explanation point for students.')}
                className="flex w-full min-h-[44px] items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-left hover:border-blue-500"
              >
                <Type className="h-4 w-4 text-slate-500" />
                <span className="text-xs font-medium text-slate-700">Add Body Paragraph</span>
              </button>
              <button
                type="button"
                onClick={() => addTextToActiveScene('வணக்கம் · नमस्ते · Hello')}
                className="flex w-full min-h-[44px] items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-left hover:border-blue-500"
              >
                <Type className="h-4 w-4 text-emerald-600" />
                <span className="text-xs font-medium text-slate-700">Multilingual Text (TA / HI / EN)</span>
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">Welcome &amp; YouTube CTAs</p>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['welcome', 'Welcome Banner', '#EEF2FF', 'WELCOME LEARNERS!'],
                    ['like', 'Like Button', '#EFF6FF', 'LIKE THIS LESSON'],
                    ['subscribe', 'Subscribe + Bell', '#DC2626', 'SUBSCRIBE'],
                    ['comment', 'Comment Box', '#FFFBEB', 'COMMENT BELOW'],
                  ] as const
                ).map(([ctaKind, label, fill, defaultText]) => (
                  <button
                    key={ctaKind}
                    type="button"
                    onClick={() =>
                      addShapeToActiveScene('cta-pill', fill, undefined, {
                        ctaKind,
                        label: defaultText,
                      })
                    }
                    className="flex min-h-[48px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-center hover:border-blue-500 transition-colors"
                  >
                    <span
                      className="h-3.5 w-8 rounded-full border border-slate-300"
                      style={{ backgroundColor: fill }}
                    />
                    <span className="mt-1.5 text-[11px] font-semibold text-slate-700">{label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">Shapes &amp; Callouts</p>
              <div className="grid grid-cols-2 gap-2">
                {SHAPE_OPTIONS.map((s) => (
                  <button
                    key={s.kind}
                    type="button"
                    onClick={() => addShapeToActiveScene(s.kind, s.fill)}
                    className="flex min-h-[52px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-center hover:border-blue-500 transition-colors"
                  >
                    <span
                      className="h-3.5 w-8 rounded-sm border border-slate-300"
                      style={{ backgroundColor: s.fill }}
                    />
                    <span className="mt-1.5 text-[11px] font-medium text-slate-700">{s.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {leftTab === 'media' && <MediaLibraryPanel />}
        {leftTab === 'audio' && <AudioAndTtsPanel />}
      </div>
    </div>
  );

  const renderSceneStrip = () => (
    <div className="flex items-center gap-3 overflow-x-auto px-4 py-3">
      {project.scenes.map((scene, index) => {
        const isActive = scene.id === activeSceneId;
        const clipCount = project.clips.filter((c) => c.sceneId === scene.id).length;
        const hasAudio = project.clips.some(
          (c) => c.type === 'audio' && c.trackId === 'A1' && (c.sceneId === scene.id || c.id === scene.narrationClipId),
        );
        return (
          <div
            key={scene.id}
            className={`flex w-48 shrink-0 flex-col rounded-xl border transition-all ${
              isActive
                ? 'border-blue-600 bg-blue-50/40 ring-1 ring-blue-600/30'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <button
              type="button"
              onClick={() => setActiveSceneId(scene.id)}
              className="p-2.5 text-left"
              aria-label={`Select scene ${index + 1}: ${scene.title}`}
            >
              <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                <span className="font-bold text-slate-700 flex items-center gap-1">
                  Scene {index + 1}
                  {hasAudio && <Mic className="h-3 w-3 text-emerald-600" aria-label="Has narration audio" />}
                </span>
                <span>{scene.duration.toFixed(1)}s</span>
              </div>
              <p className="mt-1 truncate text-xs font-semibold text-slate-900">{scene.title}</p>
              <p className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                {clipCount} {clipCount === 1 ? 'layer' : 'layers'} · {scene.transitionIn.type}
              </p>
            </button>

            <div className="flex items-center justify-between border-t border-slate-100 px-1.5 py-1">
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  disabled={index === 0}
                  onClick={() => reorderScene(scene.id, -1)}
                  aria-label={`Move ${scene.title} earlier`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={index === project.scenes.length - 1}
                  onClick={() => reorderScene(scene.id, 1)}
                  aria-label={`Move ${scene.title} later`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => insertBlankSceneAt(index + 1, 'white', 6)}
                  title="Insert blank whiteboard slide right after this scene"
                  aria-label={`Insert blank slide after ${scene.title}`}
                  className="inline-flex h-7 items-center justify-center rounded px-1.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-50"
                >
                  +Blank
                </button>
                <button
                  type="button"
                  onClick={() => duplicateScene(scene.id)}
                  aria-label={`Duplicate ${scene.title}`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-100"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={project.scenes.length <= 1}
                  onClick={() => deleteScene(scene.id)}
                  aria-label={`Delete ${scene.title}`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        );
      })}

      <button
        type="button"
        onClick={() => addSceneFromTemplate('explanation')}
        className="flex h-[104px] w-36 shrink-0 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-xs font-semibold text-slate-600 hover:border-blue-500 hover:bg-blue-50/40 hover:text-blue-700 transition-colors"
      >
        <Plus className="h-5 w-5" />
        <span>Add Scene</span>
      </button>

      <button
        type="button"
        onClick={() => setEditorMode('timeline')}
        className="flex h-[104px] w-40 shrink-0 flex-col items-center justify-center gap-1.5 rounded-xl border border-slate-900 bg-slate-900 px-3 text-center text-xs font-semibold text-white hover:bg-blue-600 hover:border-blue-600 transition-colors"
      >
        <Layers className="h-5 w-5" />
        <span>Open in Advanced Timeline</span>
      </button>
    </div>
  );

  return (
    <div className="flex flex-1 flex-col min-h-0 overflow-hidden bg-white">
      {isDesktop ? (
        <>
          {/* Desktop 3-Column Layout + Bottom Scene Strip */}
          <div className="flex flex-1 min-h-0 overflow-hidden">
            <aside className="w-[300px] shrink-0 border-r border-slate-200 bg-white overflow-hidden">
              {renderLeftPanelContent()}
            </aside>

            <section className="flex-1 min-w-0 overflow-hidden">
              <UnifiedPreviewPlayer project={project} />
            </section>

            <aside className="w-[310px] shrink-0 border-l border-slate-200 bg-white overflow-hidden">
              <PropertiesInspector project={project} />
            </aside>
          </div>

          {/* Desktop Bottom Scene Strip */}
          <div className="shrink-0 border-t border-slate-200 bg-slate-50/70">
            {renderSceneStrip()}
          </div>
        </>
      ) : (
        /* Mobile / Tablet Responsive Layout (single mounted Player) */
        <div className="flex flex-1 flex-col min-h-0 overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto">
            {mobileTab === 'canvas' && <UnifiedPreviewPlayer project={project} compact />}
            {mobileTab === 'add' && renderLeftPanelContent()}
            {mobileTab === 'scenes' && <div className="p-3">{renderSceneStrip()}</div>}
            {mobileTab === 'inspector' && <PropertiesInspector project={project} />}
          </div>

          {/* Mobile Bottom Tab Bar (<= 15% viewport height cap, >= 44px touch targets) */}
          <nav
            aria-label="Scene editor panels"
            className="grid grid-cols-4 border-t border-slate-200 bg-white h-14 shrink-0"
          >
            {(
              [
                ['canvas', 'Stage', LayoutTemplate],
                ['add', 'Add', Plus],
                ['scenes', 'Scenes', Copy],
                ['inspector', 'Edit', Sliders],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setMobileTab(key)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
                  mobileTab === key ? 'text-blue-600' : 'text-slate-500'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </div>
      )}
    </div>
  );
};
