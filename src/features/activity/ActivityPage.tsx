import { useState } from 'react';
import { Activity, Undo2 } from 'lucide-react';
import type { ActivityEntry, ActivityModule } from '@core/types';
import { useWorkspace } from '@data/WorkspaceContext';
import { useDbQuery } from '@data/hooks';
import { canUndo, undoEntry } from '@data/events';
import { Badge, Button, EmptyState, ErrorBanner, Tabs, cn } from '@ui/index';
import { useSettings } from '@features/common/useSettings';
import { formatDateTime } from '@features/common/time';

type Filter = 'all' | ActivityModule;

export const MODULE_LABEL: Record<ActivityModule, string> = {
  curriculum: 'Curriculum & Assessment',
  planner: 'Academic Planner & Load Balancer',
  notebook: 'Source Notebook & Recall Lab',
  knowledge: 'Knowledge Repository & Concept Graph',
  leisure: 'Leisure & Recovery',
  assistant: 'Study Assistant',
};

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All modules' },
  { key: 'planner', label: 'Planner' },
  { key: 'leisure', label: 'Leisure & Recovery' },
  { key: 'notebook', label: 'Recall Lab' },
  { key: 'assistant', label: 'Study Assistant' },
];

const CAUSE_LABEL: Record<string, string> = {
  BlocksChanged: 'Schedule changed',
  RecoveryPinned: 'Live match pinned',
  FocusSessionCompleted: 'Focus session completed',
  BlurtScored: 'Blurting attempt scored',
  CardsReviewed: 'Flashcards reviewed',
  CardsSynced: 'Flashcards updated',
  NoteSaved: 'Note saved',
  ConfidenceRecorded: 'Confidence recorded',
  TaskCompleted: 'Task completed',
  user: 'User action',
  ai: 'AI proposal confirmed',
};

/** Cross-Module Activity Log (V3.4): cause → effect, newest first, with Undo. */
export default function ActivityPage() {
  const { db } = useWorkspace();
  const settings = useSettings();
  const [filter, setFilter] = useState<Filter>('all');
  const [error, setError] = useState<string | null>(null);
  const entries = useDbQuery((d) => d.activity.orderBy('at').reverse().toArray());
  if (!entries || !settings) return null;
  const shown = filter === 'all' ? entries : entries.filter((e) => e.module === filter);

  const undo = async (e: ActivityEntry) => {
    try {
      if (!(await undoEntry(db, e.id))) setError('This entry has already been undone.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <p className="text-muted">
        Every automatic cross-module change and every confirmed action is recorded here with its cause. Undo restores the state before that change.
      </p>
      <Tabs<Filter> items={FILTERS} value={filter} onChange={setFilter} label="Filter by module" />
      {error && <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>}
      {shown.length === 0 ? (
        <EmptyState icon={<Activity size={22} />} title="No activity yet" description="Changes appear here when modules react to each other, for example when a heavy evening is deferred on an overloaded day." />
      ) : (
        <ol className="flex flex-col" aria-label="Activity Log">
          {shown.map((e) => (
            <li key={e.id} className={cn('grid grid-cols-[140px_1fr_auto] gap-4 border-b border-line py-3', e.undone && 'opacity-60')}>
              <span className="font-mono text-xs text-muted">{formatDateTime(e.at, settings.timeZone)}</span>
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>{MODULE_LABEL[e.module] ?? e.module}</Badge>
                  {e.origin === 'ai' && <Badge tone="gold">AI proposal</Badge>}
                  {e.origin === 'user' && <Badge>Confirmed by you</Badge>}
                  {e.undone && <Badge tone="high">Undone</Badge>}
                  {e.depth > 0 && <Badge mono>cascade step {e.depth + 1}</Badge>}
                </div>
                <p className={cn('text-sm text-ink', e.undone && 'line-through')}>{e.summary}</p>
                <p className="font-mono text-[11px] text-muted">
                  {CAUSE_LABEL[e.cause] ?? e.cause} → {e.rule}
                </p>
              </div>
              <div>
                {canUndo(e) && (
                  <Button size="sm" icon={<Undo2 size={13} />} onClick={() => void undo(e)} aria-label={`Undo: ${e.summary}`}>
                    Undo
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
