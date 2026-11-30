import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from './cn';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

/** Modal built on the native <dialog> element (focus trap and Escape handled by the browser). */
export function Dialog({ open, onClose, title, children, footer, className }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal?.();
    if (!open && el.open) el.close?.();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={cn('m-auto w-full max-w-lg rounded-md border border-line bg-surface p-0 text-ink', className)}
    >
      <header className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="text-xl">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-ink">
          <X size={16} />
        </button>
      </header>
      <div className="px-4 py-4">{children}</div>
      {footer && <footer className="flex justify-end gap-2 border-t border-line px-4 py-3">{footer}</footer>}
    </dialog>
  );
}
