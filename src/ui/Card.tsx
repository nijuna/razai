import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

export interface CardProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
}

export function Card({ title, meta, actions, className, children, ...rest }: CardProps) {
  return (
    <section className={cn('rounded-md border border-line bg-surface', className)} {...rest}>
      {(title || actions) && (
        <header className="flex items-start justify-between gap-4 border-b border-line px-4 py-3">
          <div>
            {title && <h3 className="text-lg leading-tight text-ink">{title}</h3>}
            {meta && <p className="mt-0.5 text-xs text-muted">{meta}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}
