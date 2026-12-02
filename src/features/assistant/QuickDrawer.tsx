import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { AssistantPanel } from './AssistantPanel';

/** Quick Drawer (Ctrl+J): the Study Assistant over any module. Loaded on first open. */
export default function QuickDrawer({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('textarea')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Study Assistant" className="flex h-full w-full max-w-xl flex-col gap-4 overflow-auto border-l border-line bg-canvas px-5 py-4 shadow-2xl">
        <header className="flex items-center justify-between">
          <h2 className="text-2xl">Study Assistant</h2>
          <button type="button" onClick={onClose} aria-label="Close Study Assistant" className="text-muted hover:text-ink">
            <X size={18} />
          </button>
        </header>
        <AssistantPanel compact />
      </div>
    </div>
  );
}
