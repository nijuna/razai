import { RefreshCw, Trash2 } from 'lucide-react';
import type { Course, Source } from '@core/types';
import { ERROR_MESSAGES, type ApiErrorCode } from '@shared/api';
import { Badge, Button, cn } from '@ui/index';
import { SOURCE_KIND_LABEL } from './locators';

interface Props {
  sources: Source[];
  courses: Map<string, Course>;
  activeId: string | null;
  scope: Set<string>;
  retrying: string | null;
  serverOnline: boolean;
  onSelect: (id: string) => void;
  onToggleScope: (id: string) => void;
  onRetry: (s: Source) => void;
  onDelete: (s: Source) => void;
}

export function SourceList({ sources, courses, activeId, scope, retrying, serverOnline, onSelect, onToggleScope, onRetry, onDelete }: Props) {
  return (
    <ul className="flex flex-col gap-1" aria-label="Sources">
      {sources.map((s) => {
        const c = s.courseId ? courses.get(s.courseId) : undefined;
        const failed = s.status === 'error';
        return (
          <li key={s.id} className={cn('group rounded border px-2 py-2', s.id === activeId ? 'border-line bg-surface' : 'border-transparent hover:bg-surface/60')}>
            <div className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1 h-3.5 w-3.5 accent-[var(--color-gold)]"
                checked={!failed && scope.has(s.id)}
                disabled={failed}
                onChange={() => onToggleScope(s.id)}
                aria-label={`Include ${s.title} in search`}
              />
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onSelect(s.id)} aria-current={s.id === activeId ? 'true' : undefined}>
                <span className={cn('block truncate text-sm', failed ? 'text-muted' : 'text-ink')}>{s.title}</span>
                <span className="flex items-center gap-1.5 text-[11px] text-muted">
                  <span>{SOURCE_KIND_LABEL[s.kind]}</span>
                  {c && (
                    <span className="font-mono" style={{ color: c.color }}>
                      {c.code}
                    </span>
                  )}
                </span>
              </button>
              <div className={cn('flex gap-0.5 transition-opacity', failed ? 'opacity-100' : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100')}>
                {failed && s.url && (
                  <Button size="sm" variant="ghost" aria-label={`Retry ${s.title}`} icon={<RefreshCw size={12} />} busy={retrying === s.id} disabled={!serverOnline} onClick={() => onRetry(s)} />
                )}
                <Button size="sm" variant="ghost" aria-label={`Delete ${s.title}`} icon={<Trash2 size={12} />} onClick={() => onDelete(s)} />
              </div>
            </div>
            {failed && (
              <p className="mt-1 pl-5 text-[11px] text-band-overload">
                <Badge tone="overload" mono>
                  {s.error}
                </Badge>{' '}
                {ERROR_MESSAGES[s.error as ApiErrorCode] ?? 'Import failed.'}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
