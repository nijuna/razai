import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { Block, Course, Task } from '@core/types';
import { toMs } from '@core/time';
import { useWorkspace } from '@data/WorkspaceContext';
import { deleteTaskWithBlocks } from '@data/planner';
import { dispatch } from '@data/events';
import { Badge, Button, Card } from '@ui/index';
import { formatDateTime, formatMinutes } from '@features/common/time';

interface Props {
  tasks: Task[];
  blocks: Block[];
  courses: Map<string, Course>;
  timeZone: string;
  nowMs: number;
  onAdd: () => void;
  onEdit: (t: Task) => void;
}

export function TaskList({ tasks, blocks, courses, timeZone, nowMs, onAdd, onEdit }: Props) {
  const { repos, db } = useWorkspace();
  const [showDone, setShowDone] = useState(false);
  const scheduled = new Map<string, number>();
  for (const b of blocks) {
    if (!b.taskId) continue;
    scheduled.set(b.taskId, (scheduled.get(b.taskId) ?? 0) + (toMs(b.end) - toMs(b.start)) / 60_000);
  }
  const byDeadline = (a: Task, b: Task) => (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999') || a.title.localeCompare(b.title);
  const todo = tasks.filter((t) => t.status === 'todo').sort(byDeadline);
  const done = tasks.filter((t) => t.status === 'done').sort(byDeadline);

  const row = (t: Task) => {
    const c = t.courseId ? courses.get(t.courseId) : undefined;
    const mins = Math.round(scheduled.get(t.id) ?? 0);
    const overdue = t.status === 'todo' && t.deadline && toMs(t.deadline) < nowMs;
    return (
      <li key={t.id} className="group flex items-start gap-3 border-b border-line/60 py-2 last:border-0">
        <input
          type="checkbox"
          className="mt-1 h-3.5 w-3.5 accent-[var(--color-gold)]"
          checked={t.status === 'done'}
          aria-label={`Mark ${t.title} as ${t.status === 'done' ? 'not done' : 'done'}`}
          onChange={(e) => {
            const done = e.target.checked;
            void repos.tasks.update(t.id, { status: done ? 'done' : 'todo' }).then(() => (done ? dispatch(db, [{ type: 'TaskCompleted', taskId: t.id }]) : undefined));
          }}
        />
        <div className="min-w-0 flex-1">
          <p className={t.status === 'done' ? 'text-muted line-through' : 'text-ink'}>{t.title}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted">
            {c && (
              <span className="font-mono" style={{ color: c.color }}>
                {c.code}
              </span>
            )}
            <span className="font-mono">{formatMinutes(t.durationMin)}</span>
            <span className="font-mono">!{t.weight}</span>
            {t.deadline && <span className={overdue ? 'text-band-overload' : undefined}>Due {formatDateTime(t.deadline, timeZone)}</span>}
            {t.status === 'todo' && (
              <Badge tone={mins >= t.durationMin ? 'light' : mins > 0 ? 'high' : 'neutral'} mono>
                {mins >= t.durationMin ? 'Scheduled' : `${formatMinutes(mins)} of ${formatMinutes(t.durationMin)} scheduled`}
              </Badge>
            )}
            {!t.splittable && <Badge>Unsplittable</Badge>}
          </div>
        </div>
        <div className="flex gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
          <Button size="sm" variant="ghost" aria-label={`Edit ${t.title}`} icon={<Pencil size={13} />} onClick={() => onEdit(t)} />
          <Button size="sm" variant="ghost" aria-label={`Delete ${t.title}`} icon={<Trash2 size={13} />} onClick={() => void deleteTaskWithBlocks(db, t.id)} />
        </div>
      </li>
    );
  };

  return (
    <Card
      title="Tasks"
      meta={`${todo.length} open · ${done.length} completed`}
      actions={
        <Button size="sm" icon={<Plus size={14} />} onClick={onAdd}>
          New task
        </Button>
      }
    >
      {todo.length === 0 ? <p className="py-2 text-sm text-muted">No open tasks. Use Quick Add above.</p> : <ul>{todo.map(row)}</ul>}
      {done.length > 0 && (
        <div className="mt-2">
          <Button size="sm" variant="ghost" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone}>
            {showDone ? 'Hide' : 'Show'} completed ({done.length})
          </Button>
          {showDone && <ul className="mt-1">{done.map(row)}</ul>}
        </div>
      )}
    </Card>
  );
}
