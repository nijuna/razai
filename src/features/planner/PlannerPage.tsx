import { useEffect, useMemo, useState } from 'react';
import { Download, CalendarPlus, ChevronLeft, ChevronRight, Coffee, Scale } from 'lucide-react';
import type { Block, Course, DayKey, Task } from '@core/types';
import { computeDailyLoad, type DailyLoad } from '@core/load';
import { rebalance } from '@core/planner';
import { effectiveCapacityMin } from '@core/leisure';
import { splitByLocalDay, toMs } from '@core/time';
import { addDays, dayRange, diffDays, toDayKey, weekDays } from '@core/time';
import { useWorkspace } from '@data/WorkspaceContext';
import { useDbQuery } from '@data/hooks';
import { applyRebalance, type RebalanceSummary } from '@data/planner';
import { dispatch, undoEntry } from '@data/events';
import { buildIcs } from '@data/export/ics';
import { downloadBlob, fileStamp } from '@data/export/download';
import { Badge, Button, Checkbox, ErrorBanner } from '@ui/index';
import { useSettings } from '@features/common/useSettings';
import { formatDay } from '@features/common/time';
import { WeekGrid } from './WeekGrid';
import { QuickAddBar } from './QuickAddBar';
import { BlockDialog, type BlockDraftSeed } from './BlockDialog';
import { TaskDialog } from './TaskDialog';
import { TaskList } from './TaskList';
import { RebalanceDialog, type RebalancePreview } from './RebalanceDialog';

export const REBALANCE_HORIZON_DAYS = 14;

function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export default function PlannerPage() {
  const { db, repos, workspaceId } = useWorkspace();
  const settings = useSettings();
  const nowMs = useNow();
  const data = useDbQuery(async (d) => {
    const [blocks, tasks, assessments, courses, anchor, capacity, breaks] = await Promise.all([
      d.blocks.toArray(),
      d.tasks.toArray(),
      d.assessments.toArray(),
      d.courses.toArray(),
      d.meta.get('demoAnchorMonday'),
      d.capacity.toArray(),
      d.breaks.toArray(),
    ]);
    return { blocks, tasks, assessments, courses, capacity, breaks, demoAnchor: anchor?.value as string | undefined };
  });

  const [weekStart, setWeekStart] = useState<DayKey | null>(null);
  const [blockDialog, setBlockDialog] = useState<{ open: boolean; seed: BlockDraftSeed }>({ open: false, seed: {} });
  const [taskDialog, setTaskDialog] = useState<{ open: boolean; task?: Task }>({ open: false });
  const [preview, setPreview] = useState<RebalancePreview | null>(null);
  const [rebalanceOpen, setRebalanceOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const [lastApply, setLastApply] = useState<{ entryId: string; summary: RebalanceSummary; cascade: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const tz = settings?.timeZone ?? 'UTC';
  const thisWeek = weekDays(toDayKey(nowMs, tz))[0]!;

  // Default week: the Demo Student's anchor week when it is current or upcoming, otherwise this week.
  useEffect(() => {
    if (weekStart || !data || !settings) return;
    const anchor = workspaceId === 'demo' ? data.demoAnchor : undefined;
    setWeekStart(anchor && diffDays(thisWeek, anchor) >= 0 ? anchor : thisWeek);
  }, [weekStart, data, settings, workspaceId, thisWeek]);

  const courseMap = useMemo(() => new Map<string, Course>((data?.courses ?? []).map((c) => [c.id, c])), [data]);
  const taskMap = useMemo(() => new Map<string, Task>((data?.tasks ?? []).map((t) => [t.id, t])), [data]);
  const days = useMemo(() => (weekStart ? weekDays(weekStart) : []), [weekStart]);

  // Weekday capacity minus adjustments such as a pinned live match (design §5.11).
  const capacityOf = (day: DayKey): number => (settings ? effectiveCapacityMin(day, settings.capacityMinByWeekday, data?.capacity ?? []) : 0);
  const loadsFor = (blocks: Block[], forDays: DayKey[]): DailyLoad[] =>
    forDays.map((day) =>
      computeDailyLoad({
        day,
        blocks,
        tasks: taskMap,
        assessments: data?.assessments ?? [],
        capacityMin: capacityOf(day),
        timeZone: tz,
      }),
    );
  const weekLoads = useMemo(
    () => new Map(loadsFor(data?.blocks ?? [], days).map((l) => [l.day, l])),
    [data, days, settings, taskMap],
  );

  if (!data || !settings || !weekStart) return null;

  const openRebalance = () => {
    const now = new Date().toISOString();
    const today = toDayKey(now, tz);
    const result = rebalance({
      now,
      timeZone: tz,
      horizonDays: REBALANCE_HORIZON_DAYS,
      tasks: data.tasks,
      blocks: data.blocks,
      assessments: data.assessments,
      capacityMinByDay: Object.fromEntries(dayRange(today, REBALANCE_HORIZON_DAYS).map((d) => [d, capacityOf(d)])),
      workingHours: settings.workingHours,
      interleave: settings.interleave,
    });
    const horizon = Array.from({ length: REBALANCE_HORIZON_DAYS }, (_, i) => addDays(today, i));
    setPreview({
      result,
      before: data.blocks,
      loadsBefore: loadsFor(data.blocks, horizon),
      loadsAfter: loadsFor(result.blocks, horizon),
      horizonDays: REBALANCE_HORIZON_DAYS,
    });
    setRebalanceOpen(true);
  };

  const apply = async () => {
    if (!preview) return;
    setApplying(true);
    try {
      const r = await applyRebalance(db, preview.result);
      setLastApply({ entryId: r.entry.id, summary: r.summary, cascade: r.cascade.map((c) => c.summary) });
      setRebalanceOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setApplying(false);
    }
  };

  const daysOf = (b: Pick<Block, 'start' | 'end'>) => splitByLocalDay(toMs(b.start), toMs(b.end), tz).map((x) => x.day);
  // A manual move can change a day's load; let the cross-module rules react (e.g. defer heavy leisure).
  const onMove = (block: Block, times: { start: string; end: string }) =>
    void repos.blocks
      .update(block.id, { ...times, origin: 'user' })
      .then(() => dispatch(db, [{ type: 'BlocksChanged', days: [...daysOf(block), ...daysOf(times)] }]))
      .catch((e: unknown) => setError(String(e)));
  const exportIcs = async () => {
    const now = new Date().toISOString();
    downloadBlob(await buildIcs(db, now), `razai-schedule-${fileStamp(now)}.ics`, 'text/calendar;charset=utf-8');
  };
  const today = toDayKey(nowMs, tz);
  const todayBreaks = data.breaks.filter((b) => b.day === today);
  const availableBreaks = todayBreaks.filter((b) => !b.usedAt);

  return (
    <div className="flex flex-col gap-5">
      <QuickAddBar courses={data.courses} timeZone={tz} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" aria-label="Previous week" icon={<ChevronLeft size={16} />} onClick={() => setWeekStart(addDays(weekStart, -7))} />
          <Button size="sm" onClick={() => setWeekStart(thisWeek)} disabled={weekStart === thisWeek}>
            This week
          </Button>
          <Button size="sm" variant="ghost" aria-label="Next week" icon={<ChevronRight size={16} />} onClick={() => setWeekStart(addDays(weekStart, 7))} />
          <h2 className="ml-2 text-lg" aria-live="polite">
            {formatDay(days[0]!)} – {formatDay(days[6]!)}
          </h2>
        </div>
        <div className="flex items-center gap-4">
          <Checkbox
            label="Interleaved study blocks"
            checked={settings.interleave}
            onChange={(e) => void repos.settings.save({ ...settings, interleave: e.target.checked })}
          />
          <Button size="sm" icon={<CalendarPlus size={14} />} onClick={() => setBlockDialog({ open: true, seed: { day: days[0] } })}>
            Add block
          </Button>
          <Button size="sm" icon={<Download size={14} />} onClick={() => void exportIcs()}>
            Export .ics
          </Button>
          <Button size="sm" variant="primary" icon={<Scale size={14} />} onClick={openRebalance}>
            Rebalance
          </Button>
        </div>
      </div>

      {lastApply && (
        <ErrorBanner
          tone="info"
          onDismiss={() => setLastApply(null)}
          action={
            <Button
              size="sm"
              onClick={() => {
                void undoEntry(db, lastApply.entryId).then(() => setLastApply(null));
              }}
            >
              Undo
            </Button>
          }
        >
          Rebalance applied: {lastApply.summary.moved} moved, {lastApply.summary.added} added, {lastApply.summary.removed} removed. Recorded in the Activity Log.
          {lastApply.cascade.length > 0 && <span className="block text-xs text-muted">{lastApply.cascade.join(' ')}</span>}
        </ErrorBanner>
      )}
      {(todayBreaks.length > 0 || data.capacity.some((c) => days.includes(c.day))) && (
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted" role="status">
          {todayBreaks.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <Coffee size={13} className="text-band-light" aria-hidden />
              Recovery Breaks today: {availableBreaks.length} available of {todayBreaks.length} unlocked ({availableBreaks.reduce((s, b) => s + b.minutes, 0)} min)
            </span>
          )}
          {data.capacity
            .filter((c) => days.includes(c.day))
            .map((c) => (
              <Badge key={c.id} mono>
                {formatDay(c.day)}: capacity −{c.minutes} min ({c.reason})
              </Badge>
            ))}
        </div>
      )}
      {error && <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>}

      <WeekGrid
        days={days}
        blocks={data.blocks}
        loads={weekLoads}
        courses={courseMap}
        timeZone={tz}
        nowMs={nowMs}
        onMove={onMove}
        onOpenBlock={(block) => setBlockDialog({ open: true, seed: { block } })}
        onCreateAt={(day, startMin) => setBlockDialog({ open: true, seed: { day, startMin } })}
      />
      <p className="text-xs text-muted">
        Drag a block to move it in 30-minute steps. Select a block, or press Enter on it, to edit it with the keyboard. Select an empty slot to
        add a block.
      </p>

      <TaskList
        tasks={data.tasks}
        blocks={data.blocks}
        courses={courseMap}
        timeZone={tz}
        nowMs={nowMs}
        onAdd={() => setTaskDialog({ open: true })}
        onEdit={(task) => setTaskDialog({ open: true, task })}
      />

      <BlockDialog
        open={blockDialog.open}
        seed={blockDialog.seed}
        courses={data.courses}
        tasks={data.tasks}
        timeZone={tz}
        onClose={() => setBlockDialog({ open: false, seed: {} })}
      />
      <TaskDialog open={taskDialog.open} task={taskDialog.task} courses={data.courses} timeZone={tz} onClose={() => setTaskDialog({ open: false })} />
      <RebalanceDialog
        open={rebalanceOpen}
        preview={preview}
        tasks={taskMap}
        timeZone={tz}
        interleave={settings.interleave}
        busy={applying}
        onApply={() => void apply()}
        onClose={() => setRebalanceOpen(false)}
      />
    </div>
  );
}
