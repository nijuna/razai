import { useId, type ReactNode } from 'react';
import { cn } from './cn';

export interface TabItem<K extends string> {
  key: K;
  label: ReactNode;
}

export interface TabsProps<K extends string> {
  items: readonly TabItem<K>[];
  value: K;
  onChange: (key: K) => void;
  label: string;
  className?: string;
}

/** Horizontal tab list with arrow-key navigation (WAI-ARIA tabs pattern). */
export function Tabs<K extends string>({ items, value, onChange, label, className }: TabsProps<K>) {
  const id = useId();
  const move = (delta: number) => {
    const i = items.findIndex((t) => t.key === value);
    const next = items[(i + delta + items.length) % items.length];
    if (next) onChange(next.key);
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn('flex gap-1 border-b border-line', className)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') move(1);
        if (e.key === 'ArrowLeft') move(-1);
      }}
    >
      {items.map((t) => {
        const selected = t.key === value;
        return (
          <button
            key={t.key}
            id={`${id}-${t.key}`}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(t.key)}
            className={cn(
              '-mb-px border-b px-3 py-2 text-sm transition-colors',
              selected ? 'border-gold text-ink' : 'border-transparent text-muted hover:text-ink',
            )}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
