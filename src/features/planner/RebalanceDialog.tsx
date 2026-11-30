import type { ReactNode } from 'react';
import type { Block, DayKey, Task } from '@core/types';
import type { DailyLoad } from '@core/load';
import type { RebalanceResult, UnscheduledReason } from '@core/planner';
import { Badge, Button, Dialog } from '@ui/index';
import { formatDateTime, formatDay, formatMinutes } from '@features/common/time';
import { BAND_TONE } from './LoadBadge';

export const REASON_TEXT: Record<UnscheduledReason, string> = {
  DEADLINE_INFEASIBLE: 'Not enough free time before the deadline.',
  NO_CAPACITY_IN_HORIZON: 'Daily capacity is used up for the planning horizon.',
  NO_GAP_FOR_UNSPLITTABLE: 'No single free period is long enough for this unsplittable task.',
};

export interface RebalancePreview {
  result: RebalanceResult;
  before: Block[];
  loadsBefore: DailyLoad[];
  loadsAfter: DailyLoad[];
  horizonDays: number;
}

interface Props {
  open: boolean;
  preview: RebalancePreview | null;
  tasks: Map<string, Task>;
  timeZone: string;
  interleave: boolean;
  busy: boolean;
  onApply: () => void;
  onClose: () => void;
}

export function RebalanceDialog({ open, preview, tasks, timeZone, interleave, busy, onApply, onClose }: Props) {
  const r = preview?.result;
  const before = new Map((preview?.before ?? []).map((b) => [b.id, b]));
  const after = new Map((r?.blocks ?? []).map((b) => [b.id, b]));
  const titleOf = (blockId: string, taskId?: string) =>
    after.get(blockId)?.title ?? before.get(blockId)?.title ?? (taskId ? tasks.get(taskId)?.title : undefined) ?? 'Study block';
  const changedDays: { day: DayKey; from: DailyLoad; to: DailyLoad }[] = [];
  preview?.loadsBefore.forEach((l, i) => {
    const a = preview.loadsAfter[i]!;
    if (Math.abs(a.score - l.score) > 1e-6) changedDays.push({ day: l.day, from: l, to: a });
  });
  const moved = r?.diff.filter((d) => d.kind === 'moved') ?? [];
  const added = r?.diff.filter((d) => d.kind === 'added') ?? [];
  const removed = r?.diff.filter((d) => d.kind === 'removed') ?? [];
  const nothing = r && r.diff.length === 0;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Rebalance preview"
      className="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={onApply} disabled={!r || nothing} busy={busy}>
            Apply changes
          </Button>
        </>
      }
    >
      {!r ? (
        <p className="text-sm text-muted">Computing proposal…</p>
      ) : (
        <div className="flex max-h-[60vh] flex-col gap-5 overflow-auto pr-1 text-sm">
          <p className="text-muted">
            Earliest deadline first over the next {preview.horizonDays} days, filling each day to 85% of capacity before using the
            remainder. Pinned blocks, classes, examinations, and leisure are not moved.
            {interleave && ' Interleaving is on: study blocks are limited to 50 minutes and alternate courses where possible.'}
          </p>
          {nothing && r.unscheduled.length === 0 && <p className="text-ink">The schedule is already balanced. No changes are proposed.</p>}

          {changedDays.length > 0 && (
            <section>
              <h3 className="mb-2 text-base">Cognitive Load Index</h3>
              <ul className="grid grid-cols-2 gap-x-6 gap-y-1">
                {changedDays.map(({ day, from, to }) => (
                  <li key={day} className="flex items-center justify-between gap-2">
                    <span className="text-muted">{formatDay(day)}</span>
                    <span className="flex items-center gap-1.5">
                      <Badge tone={BAND_TONE[from.band]}>{from.band}</Badge>
                      <span aria-label="becomes" className="text-muted">
                        →
                      </span>
                      <Badge tone={BAND_TONE[to.band]}>{to.band}</Badge>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {moved.length > 0 && (
            <DiffSection title={`Moved (${moved.length})`}>
              {moved.map((d) => (
                <li key={d.blockId}>
                  <span className="text-ink">{titleOf(d.blockId, d.taskId)}</span>
                  <span className="block font-mono text-xs text-muted">
                    {formatDateTime(d.from!.start, timeZone)} → {formatDateTime(d.to!.start, timeZone)}
                  </span>
                </li>
              ))}
            </DiffSection>
          )}
          {added.length > 0 && (
            <DiffSection title={`Added (${added.length})`}>
              {added.map((d) => (
                <li key={d.blockId}>
                  <span className="text-ink">{titleOf(d.blockId, d.taskId)}</span>
                  <span className="block font-mono text-xs text-muted">{formatDateTime(d.to!.start, timeZone)}</span>
                </li>
              ))}
            </DiffSection>
          )}
          {removed.length > 0 && (
            <DiffSection title={`Removed (${removed.length})`}>
              {removed.map((d) => (
                <li key={d.blockId}>
                  <span className="text-ink">{titleOf(d.blockId, d.taskId)}</span>
                  <span className="block font-mono text-xs text-muted">Was {formatDateTime(d.from!.start, timeZone)}</span>
                </li>
              ))}
            </DiffSection>
          )}
          {r.unscheduled.length > 0 && (
            <DiffSection title={`Unscheduled (${r.unscheduled.length})`} tone="warn">
              {r.unscheduled.map((u) => (
                <li key={u.taskId}>
                  <span className="text-ink">{tasks.get(u.taskId)?.title ?? u.taskId}</span>
                  <span className="block text-xs text-band-high">
                    {formatMinutes(u.remainingMin)} left. {REASON_TEXT[u.reason]}
                  </span>
                </li>
              ))}
            </DiffSection>
          )}
        </div>
      )}
    </Dialog>
  );
}

function DiffSection({ title, tone, children }: { title: string; tone?: 'warn'; children: ReactNode }) {
  return (
    <section>
      <h3 className={`mb-2 text-base ${tone === 'warn' ? 'text-band-high' : ''}`}>{title}</h3>
      <ul className="flex flex-col gap-2">{children}</ul>
    </section>
  );
}
