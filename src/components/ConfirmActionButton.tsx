import React, { useEffect, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';

interface ConfirmActionButtonProps {
  label: string;
  confirmLabel?: string;
  icon?: 'trash' | 'reset';
  title?: string;
  disabled?: boolean;
  size?: 'xs' | 'sm';
  variant?: 'ghost' | 'outline' | 'danger';
  onConfirm: () => void;
  className?: string;
}

/**
 * Reusable inline Clear / Remove / Reset button with a zero-popup 2-click safety confirmation.
 */
export const ConfirmActionButton: React.FC<ConfirmActionButtonProps> = ({
  label,
  confirmLabel = 'Confirm?',
  icon = 'trash',
  title,
  disabled,
  size = 'xs',
  variant = 'outline',
  onConfirm,
  className = '',
}) => {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3200);
    return () => clearTimeout(t);
  }, [armed]);

  const Icon = icon === 'reset' ? RotateCcw : Trash2;
  const sizing = size === 'sm' ? 'px-3 py-1.5 text-xs min-h-[34px]' : 'px-2 py-1 text-[11px] min-h-[28px]';
  const styles = armed
    ? 'border-rose-500 bg-rose-600 text-white hover:bg-rose-700'
    : variant === 'danger'
      ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
      : variant === 'ghost'
        ? 'border-transparent bg-transparent text-slate-500 hover:bg-slate-100 hover:text-rose-700'
        : 'border-slate-200 bg-white text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700';

  return (
    <button
      type="button"
      title={title || label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!armed) {
          setArmed(true);
        } else {
          setArmed(false);
          onConfirm();
        }
      }}
      className={`inline-flex items-center gap-1 rounded-lg border font-semibold transition disabled:opacity-40 whitespace-nowrap ${sizing} ${styles} ${className}`}
    >
      <Icon className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-3 w-3'} />
      <span>{armed ? confirmLabel : label}</span>
    </button>
  );
};
