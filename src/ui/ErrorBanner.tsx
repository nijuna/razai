import type { ReactNode } from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import { cn } from './cn';

export interface ErrorBannerProps {
  tone?: 'error' | 'info';
  children: ReactNode;
  action?: ReactNode;
  onDismiss?: () => void;
}

export function ErrorBanner({ tone = 'error', children, action, onDismiss }: ErrorBannerProps) {
  const Icon = tone === 'error' ? AlertTriangle : Info;
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex items-center gap-3 rounded-md border px-3 py-2 text-sm',
        tone === 'error' ? 'border-band-overload/50 bg-band-overload/10 text-ink' : 'border-line bg-surface text-ink',
      )}
    >
      <Icon size={16} className={tone === 'error' ? 'text-band-overload' : 'text-gold'} aria-hidden />
      <div className="flex-1">{children}</div>
      {action}
      {onDismiss && (
        <button type="button" onClick={onDismiss} className="text-xs text-muted hover:text-ink">
          Dismiss
        </button>
      )}
    </div>
  );
}
