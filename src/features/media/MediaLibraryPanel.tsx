import React, { useMemo, useRef, useState } from 'react';
import {
  Eye,
  Film,
  Image as ImageIcon,
  Music,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { MediaAsset } from '../../types/project';
import { useEditorStore } from '../../store/useEditorStore';
import { EDUCATIONAL_ILLUSTRATIONS } from '../../data/templates';

interface MediaLibraryPanelProps {
  compact?: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const MediaLibraryPanel: React.FC<MediaLibraryPanelProps> = () => {
  const assets = useEditorStore((s) => s.assets);
  const assetUrlMap = useEditorStore((s) => s.assetUrlMap);
  const importMediaFiles = useEditorStore((s) => s.importMediaFiles);
  const renameAsset = useEditorStore((s) => s.renameAsset);
  const getAssetUsageCount = useEditorStore((s) => s.getAssetUsageCount);
  const deleteAsset = useEditorStore((s) => s.deleteAsset);
  const addAssetAsClip = useEditorStore((s) => s.addAssetAsClip);
  const addIllustrationToActiveScene = useEditorStore((s) => s.addIllustrationToActiveScene);

  const [categoryFilter, setCategoryFilter] = useState<'all' | 'image' | 'video' | 'audio' | 'illustrations'>('all');
  const [search, setSearch] = useState('');
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [importing, setImporting] = useState(false);
  const [previewAsset, setPreviewAsset] = useState<MediaAsset | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((a) => {
      if (categoryFilter === 'image' && a.type !== 'image' && a.type !== 'illustration') return false;
      if (categoryFilter === 'video' && a.type !== 'video') return false;
      if (categoryFilter === 'audio' && a.type !== 'audio') return false;
      if (categoryFilter === 'illustrations') return false;
      if (q && !a.name.toLowerCase().includes(q) && !a.fileName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [assets, categoryFilter, search]);

  const filteredBuiltIns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return EDUCATIONAL_ILLUSTRATIONS.filter(
      (i) => !q || i.name.toLowerCase().includes(q) || i.category.includes(q),
    );
  }, [search]);

  const handleFiles = async (files: FileList | File[]) => {
    if (!files || files.length === 0) return;
    setImporting(true);
    try {
      await importMediaFiles(files);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="flex h-full flex-col">
      {/* Drop Zone & Upload Button */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingOver(true);
        }}
        onDragLeave={() => setIsDraggingOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingOver(false);
          if (e.dataTransfer.files?.length) {
            void handleFiles(e.dataTransfer.files);
          }
        }}
        className={`rounded-xl border border-dashed p-3.5 text-center transition-colors ${
          isDraggingOver
            ? 'border-blue-600 bg-blue-50'
            : 'border-slate-300 bg-slate-50/70'
        }`}
      >
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={importing}
          className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
        >
          <Upload className="h-4 w-4" />
          <span>{importing ? 'Importing Locally...' : 'Import Local Media'}</span>
        </button>
        <p className="mt-1.5 text-[11px] text-slate-500">
          Drop PNG, JPG, WebP, SVG, MP4, WebM, MP3, WAV — stored on your device
        </p>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,image/svg+xml,video/*,audio/*"
          onChange={(e) => {
            if (e.target.files) void handleFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
          aria-label="Select local media files"
        />
      </div>

      {/* Search & Filter Tabs */}
      <div className="mt-3 space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter library..."
            aria-label="Search media library"
            className="w-full min-h-[38px] rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              ['all', 'All'],
              ['image', 'Images'],
              ['video', 'Video'],
              ['audio', 'Audio'],
              ['illustrations', 'Graphics'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setCategoryFilter(key)}
              className={`min-h-[32px] rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                categoryFilter === key
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Assets List */}
      <div className="mt-3 flex-1 overflow-y-auto space-y-4 pr-0.5">
        {categoryFilter !== 'illustrations' && (
          <div className="space-y-2">
            {filteredAssets.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-white p-4 text-center">
                <p className="text-xs font-medium text-slate-700">No local media files yet</p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Import files above or use the built-in educational graphics below.
                </p>
              </div>
            ) : (
              filteredAssets.map((asset) => {
                const url = assetUrlMap[asset.id];
                return (
                  <div
                    key={asset.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/x-chalkcut-asset', asset.id);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    className="group rounded-lg border border-slate-200 bg-white p-2 hover:border-blue-300 transition-colors cursor-grab active:cursor-grabbing"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-slate-100 border border-slate-200">
                        {asset.thumbnailDataUrl || (asset.type === 'image' && url) ? (
                          <img
                            src={asset.thumbnailDataUrl || url}
                            alt={asset.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : asset.type === 'video' ? (
                          <Film className="h-5 w-5 text-slate-500" />
                        ) : asset.type === 'audio' ? (
                          <Music className="h-5 w-5 text-blue-600" />
                        ) : (
                          <ImageIcon className="h-5 w-5 text-slate-500" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        {renamingId === asset.id ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void renameAsset(asset.id, renameText);
                              setRenamingId(null);
                            }}
                            className="flex items-center gap-1"
                          >
                            <input
                              type="text"
                              value={renameText}
                              onChange={(e) => setRenameText(e.target.value)}
                              aria-label="Rename asset"
                              autoFocus
                              className="w-full rounded border border-blue-500 px-1.5 py-0.5 text-xs"
                            />
                            <button
                              type="submit"
                              className="rounded bg-blue-600 px-1.5 py-0.5 text-[11px] text-white"
                            >
                              OK
                            </button>
                          </form>
                        ) : (
                          <p className="truncate text-xs font-semibold text-slate-900">{asset.name}</p>
                        )}
                        <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums truncate">
                          {asset.type} · {formatBytes(asset.size)}
                          {asset.duration ? ` · ${asset.duration.toFixed(1)}s` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-1 border-t border-slate-100 pt-1.5">
                      <button
                        type="button"
                        onClick={() => addAssetAsClip(asset)}
                        className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-md bg-slate-900 px-2 text-[11px] font-semibold text-white hover:bg-blue-600 transition-colors"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add to Canvas</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewAsset(asset)}
                        aria-label={`Preview ${asset.name}`}
                        title="Preview asset"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(asset.id);
                          setRenameText(asset.name);
                        }}
                        aria-label={`Rename ${asset.name}`}
                        title="Rename asset"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {confirmDeleteId === asset.id ? (
                        <button
                          type="button"
                          onClick={() => {
                            void deleteAsset(asset.id, true);
                            setConfirmDeleteId(null);
                          }}
                          aria-label={`Confirm delete ${asset.name}`}
                          className="min-h-[30px] rounded-md bg-red-600 px-2 text-[10px] font-semibold text-white hover:bg-red-700"
                        >
                          Remove ({getAssetUsageCount(asset.id)})
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (getAssetUsageCount(asset.id) > 0) {
                              setConfirmDeleteId(asset.id);
                            } else {
                              void deleteAsset(asset.id, false);
                            }
                          }}
                          aria-label={`Delete ${asset.name}`}
                          title="Delete asset"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Built-in Vector Illustrations */}
        {(categoryFilter === 'all' || categoryFilter === 'illustrations') && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Sparkles className="h-3.5 w-3.5 text-blue-600" />
              <span>Educational Illustrations (Offline SVG)</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {filteredBuiltIns.map((ill) => (
                <button
                  key={ill.id}
                  type="button"
                  onClick={() => addIllustrationToActiveScene(ill.name, ill.dataUrl)}
                  className="flex flex-col items-center rounded-lg border border-slate-200 bg-white p-2.5 text-center hover:border-blue-500 hover:bg-blue-50/40 transition-colors"
                >
                  <img
                    src={ill.dataUrl}
                    alt={ill.name}
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 object-contain"
                  />
                  <span className="mt-1.5 line-clamp-1 text-[11px] font-medium text-slate-700">
                    {ill.name}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Asset Preview Modal */}
      {previewAsset && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${previewAsset.name}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">{previewAsset.name}</h3>
                <p className="text-xs text-slate-500 tabular-nums">
                  {previewAsset.mimeType} · {formatBytes(previewAsset.size)}
                  {previewAsset.width && previewAsset.height
                    ? ` · ${previewAsset.width}×${previewAsset.height}`
                    : ''}
                  {previewAsset.duration ? ` · ${previewAsset.duration.toFixed(1)}s` : ''}
                  {' · '}Stored in {previewAsset.storageBackend.toUpperCase()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewAsset(null)}
                aria-label="Close media preview"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 flex max-h-80 items-center justify-center overflow-hidden rounded-xl bg-slate-100 p-3">
              {previewAsset.type === 'video' && assetUrlMap[previewAsset.id] && (
                <video src={assetUrlMap[previewAsset.id]} controls className="max-h-72 w-full rounded" />
              )}
              {previewAsset.type === 'audio' && assetUrlMap[previewAsset.id] && (
                <audio src={assetUrlMap[previewAsset.id]} controls className="w-full" />
              )}
              {(previewAsset.type === 'image' || previewAsset.type === 'illustration') &&
                assetUrlMap[previewAsset.id] && (
                  <img
                    src={assetUrlMap[previewAsset.id]}
                    alt={previewAsset.name}
                    referrerPolicy="no-referrer"
                    className="max-h-72 object-contain"
                  />
                )}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPreviewAsset(null)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-3.5 text-xs font-medium text-slate-700"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  addAssetAsClip(previewAsset);
                  setPreviewAsset(null);
                }}
                className="min-h-[40px] rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Add to Project
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
