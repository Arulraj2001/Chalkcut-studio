import React, { useEffect, useState } from 'react';
import { HardDrive, Keyboard, ShieldCheck, X } from 'lucide-react';
import { getStorageDiagnostics, type StorageEstimateInfo } from '../../storage/localStorageManager';

interface HelpAndPrivacyModalProps {
  open: boolean;
  onClose: () => void;
}

function fmtMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const HelpAndPrivacyModal: React.FC<HelpAndPrivacyModalProps> = ({ open, onClose }) => {
  const [diag, setDiag] = useState<StorageEstimateInfo | null>(null);

  useEffect(() => {
    if (open) {
      void getStorageDiagnostics().then(setDiag);
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl my-auto space-y-5">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <h2 id="help-modal-title" className="text-lg font-bold text-slate-900">
            Shortcuts, Local Storage &amp; Privacy
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close help modal"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Keyboard Shortcuts */}
        <div>
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Keyboard className="h-4 w-4 text-blue-600" />
            <span>Keyboard Shortcuts</span>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
            {[
              ['Space', 'Play / Pause preview'],
              [', / .', 'Step backward / forward 1 frame'],
              ['S', 'Split selected clip at playhead'],
              ['Delete / Backspace', 'Delete selected clips'],
              ['Ctrl + Z', 'Undo last edit'],
              ['Ctrl + Y / Shift+Z', 'Redo edit'],
            ].map(([key, desc]) => (
              <div
                key={key}
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2"
              >
                <span className="text-slate-600">{desc}</span>
                <kbd className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-800">
                  {key}
                </kbd>
              </div>
            ))}
          </div>
        </div>

        {/* Local Storage Diagnostics */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs space-y-2">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <HardDrive className="h-4 w-4 text-slate-700" />
            <span>Device Storage Status</span>
          </div>
          {diag ? (
            <div className="space-y-1 text-slate-600 tabular-nums">
              <p>
                Storage Backend: <strong>IndexedDB + {diag.opfsAvailable ? 'OPFS Active' : 'IndexedDB Blob Fallback'}</strong>
              </p>
              {diag.quotaBytes > 0 && (
                <p>
                  Browser Origin Usage: <strong>{fmtMb(diag.usageBytes)}</strong> of{' '}
                  <strong>{fmtMb(diag.quotaBytes)}</strong> ({diag.percentUsed}%)
                </p>
              )}
            </div>
          ) : (
            <p className="text-slate-500">Checking storage quota...</p>
          )}
        </div>

        {/* Privacy & Troubleshooting */}
        <div className="space-y-2 text-xs text-slate-600 leading-relaxed">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-blue-600" />
            <span>Privacy &amp; Export Troubleshooting</span>
          </div>
          <ul className="list-disc pl-5 space-y-1">
            <li>All projects, media files, and TTS models remain strictly in your browser.</li>
            <li>Clearing site data or using Private/Incognito mode can remove local projects. Export a <code className="font-mono">.chalkcut.json</code> backup for important lessons.</li>
            <li>For fastest MP4 export, use Chrome or Edge desktop with hardware acceleration enabled. If MP4 is unsupported on a device, switch Container Format to WebM.</li>
          </ul>
        </div>

        <div className="flex justify-end border-t border-slate-200 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-lg bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
