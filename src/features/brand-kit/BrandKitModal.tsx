import React, { useRef, useState } from 'react';
import { Palette, Upload, X } from 'lucide-react';
import type { BrandKitSettings } from '../../types/project';
import { loadBrandKit, resetBrandKit, saveBrandKit } from '../../engine/brandKitStore';
import { ConfirmActionButton } from '../../components/ConfirmActionButton';
import { useEditorStore } from '../../store/useEditorStore';

interface BrandKitModalProps {
  open: boolean;
  onClose: () => void;
}

export const BrandKitModal: React.FC<BrandKitModalProps> = ({ open, onClose }) => {
  const pushToast = useEditorStore((s) => s.pushToast);
  const [kit, setKit] = useState<BrandKitSettings>(() => loadBrandKit());
  const logoInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleLogoUpload = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : undefined;
      if (dataUrl) {
        setKit((prev) => ({ ...prev, logoDataUrl: dataUrl, enabled: true }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = () => {
    saveBrandKit(kit);
    pushToast('success', 'Brand Kit saved locally — applied across preview, exports & thumbnails.');
    onClose();
  };

  const handleReset = () => {
    const fresh = resetBrandKit();
    setKit(fresh);
    pushToast('info', 'Brand Kit reset to defaults.');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="brand-kit-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Palette className="h-5 w-5 text-indigo-600" />
            <div>
              <h2 id="brand-kit-title" className="text-base font-bold text-slate-900">
                Creator Brand Kit
              </h2>
              <p className="text-xs text-slate-500">Watermark logo, channel colors &amp; default YouTube footer</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close brand kit"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs">
          <label className="flex items-center gap-2.5 font-semibold text-slate-900 cursor-pointer">
            <input
              type="checkbox"
              checked={kit.enabled}
              onChange={(e) => setKit((p) => ({ ...p, enabled: e.target.checked }))}
              className="h-4 w-4 accent-indigo-600"
            />
            <span>Show logo watermark automatically on preview &amp; 1080p MP4 exports</span>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="font-semibold text-slate-700">Channel Name</span>
              <input
                type="text"
                value={kit.channelName}
                onChange={(e) => setKit((p) => ({ ...p, channelName: e.target.value }))}
                placeholder="e.g., CS GovTech Radar"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-slate-700">Instructor Name</span>
              <input
                type="text"
                value={kit.teacherName}
                onChange={(e) => setKit((p) => ({ ...p, teacherName: e.target.value }))}
                placeholder="Optional teacher name"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="font-semibold text-slate-700">Primary Brand Color</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={kit.primaryColor}
                  onChange={(e) => setKit((p) => ({ ...p, primaryColor: e.target.value }))}
                  className="h-8 w-12 rounded border border-slate-300 cursor-pointer"
                />
                <span className="font-mono text-slate-600">{kit.primaryColor}</span>
              </div>
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-slate-700">Accent Color</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={kit.accentColor}
                  onChange={(e) => setKit((p) => ({ ...p, accentColor: e.target.value }))}
                  className="h-8 w-12 rounded border border-slate-300 cursor-pointer"
                />
                <span className="font-mono text-slate-600">{kit.accentColor}</span>
              </div>
            </label>
          </div>

          {/* Logo Upload */}
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700">Channel Logo / Watermark (PNG/SVG/JPG)</span>
              {kit.logoDataUrl && (
                <ConfirmActionButton
                  label="Remove Logo"
                  confirmLabel="Remove?"
                  onConfirm={() => setKit((p) => ({ ...p, logoDataUrl: undefined }))}
                />
              )}
            </div>
            <div className="flex items-center gap-3">
              {kit.logoDataUrl && (
                <img src={kit.logoDataUrl} alt="Brand logo" className="h-10 w-auto rounded border border-slate-200 bg-white p-1" />
              )}
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{kit.logoDataUrl ? 'Replace Logo' : 'Upload Logo'}</span>
              </button>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={(e) => {
                  handleLogoUpload(e.target.files?.[0] ?? null);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </div>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <label className="space-y-1">
                <span className="font-semibold text-slate-600">Position</span>
                <select
                  value={kit.watermarkPosition}
                  onChange={(e) =>
                    setKit((p) => ({ ...p, watermarkPosition: e.target.value as BrandKitSettings['watermarkPosition'] }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="top-right">Top Right</option>
                  <option value="top-left">Top Left</option>
                  <option value="bottom-right">Bottom Right</option>
                  <option value="bottom-left">Bottom Left</option>
                </select>
              </label>
              <label className="space-y-1">
                <div className="flex justify-between font-semibold text-slate-600">
                  <span>Opacity</span>
                  <span className="font-mono">{Math.round(kit.watermarkOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1}
                  step={0.05}
                  value={kit.watermarkOpacity}
                  onChange={(e) => setKit((p) => ({ ...p, watermarkOpacity: Number(e.target.value) }))}
                  className="w-full accent-indigo-600"
                />
              </label>
            </div>
          </div>

          <label className="block space-y-1">
            <span className="font-semibold text-slate-700">Default YouTube Description Footer</span>
            <textarea
              rows={2}
              value={kit.defaultYoutubeFooter}
              onChange={(e) => setKit((p) => ({ ...p, defaultYoutubeFooter: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </label>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 px-6 py-3.5">
          <ConfirmActionButton label="Reset Brand Kit" confirmLabel="Reset?" icon="reset" size="sm" onConfirm={handleReset} />
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              Cancel
            </button>
            <button type="button" onClick={handleSave} className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700">
              Save Brand Kit
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
