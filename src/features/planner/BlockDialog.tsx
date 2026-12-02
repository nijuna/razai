import { useEffect, useState } from 'react';
import type { Block, BlockKind, Course, Task } from '@core/types';
import { splitByLocalDay, toDayKey, toMs, zonedTimeToMs } from '@core/time';
import { dispatch } from '@data/events';
import { useWorkspace } from '@data/WorkspaceContext';
import { Button, Checkbox, Dialog, Field, Input, Select } from '@ui/index';
import { formatTime, hhmmToMinutes, newId } from '@features/common/time';

export const KIND_LABEL: Record<BlockKind, string> = {
  study: 'Study',
  review: 'Review',
  class: 'Class',
  exam: 'Examination',
  leisure: 'Leisure',
  break: 'Break',
};

export interface BlockDraftSeed {
  block?: Block;
  /** For new blocks. */
  day?: string;
  startMin?: number;
}

interface Props {
  open: boolean;
  seed: BlockDraftSeed;
  courses: Course[];
  tasks: Task[];
  timeZone: string;
  onClose: () => void;
}

interface Draft {
  title: string;
  kind: BlockKind;
  day: string;
  start: string;
  end: string;
  courseId: string;
  taskId: string;
  pinned: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (min: number) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;

function toDraft(seed: BlockDraftSeed, tz: string): Draft {
  const b = seed.block;
  if (b) {
    return {
      title: b.title ?? '',
      kind: b.kind,
      day: toDayKey(b.start, tz),
      start: formatTime(b.start, tz),
      end: formatTime(b.end, tz),
      courseId: b.courseId ?? '',
      taskId: b.taskId ?? '',
      pinned: b.pinned,
    };
  }
  const startMin = seed.startMin ?? 9 * 60;
  return {
    title: '',
    kind: 'study',
    day: seed.day ?? toDayKey(Date.now(), tz),
    start: hhmm(startMin),
    end: hhmm(Math.min(startMin + 60, 23 * 60 + 30)),
    courseId: '',
    taskId: '',
    pinned: false,
  };
}

/** Accessible alternative to drag-and-drop: edit every block field with the keyboard. */
export function BlockDialog({ open, seed, courses, tasks, timeZone, onClose }: Props) {
  const { repos, db } = useWorkspace();
  const daysOf = (start: string, end: string) => splitByLocalDay(toMs(start), toMs(end), timeZone).map((x) => x.day);
  const [d, setD] = useState<Draft>(() => toDraft(seed, timeZone));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setD(toDraft(seed, timeZone));
      setError(null);
    }
  }, [open, seed, timeZone]);

  const save = async () => {
    const s = hhmmToMinutes(d.start);
    const e = hhmmToMinutes(d.end);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.day) || s === undefined || e === undefined) return setError('Enter a valid date and times.');
    const startMs = zonedTimeToMs(d.day, s, timeZone);
    // An end time at or before the start time means the block ends after midnight.
    const endMs = zonedTimeToMs(d.day, e <= s ? e + 24 * 60 : e, timeZone);
    if (endMs - startMs > 12 * 3_600_000) return setError('A block can be at most 12 hours long.');
    const task = tasks.find((t) => t.id === d.taskId);
    const title = d.title.trim() || task?.title || KIND_LABEL[d.kind];
    await repos.blocks.put({
      ...(seed.block ?? { origin: 'user' as const }),
      id: seed.block?.id ?? newId(),
      kind: d.kind,
      title,
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
      courseId: d.courseId || task?.courseId || undefined,
      taskId: d.taskId || undefined,
      pinned: d.pinned,
      origin: seed.block?.origin ?? 'user',
    });
    const changed = [...daysOf(new Date(startMs).toISOString(), new Date(endMs).toISOString()), ...(seed.block ? daysOf(seed.block.start, seed.block.end) : [])];
    onClose();
    await dispatch(db, [{ type: 'BlocksChanged', days: changed }]);
  };

  const remove = async () => {
    const removed = seed.block;
    if (removed) await repos.blocks.delete(removed.id);
    onClose();
    if (removed) await dispatch(db, [{ type: 'BlocksChanged', days: daysOf(removed.start, removed.end) }]);
  };

  const linkable = tasks.filter((t) => t.status === 'todo' || t.id === d.taskId);
  const durationMin = (() => {
    const s = hhmmToMinutes(d.start);
    const e = hhmmToMinutes(d.end);
    if (s === undefined || e === undefined) return null;
    return e > s ? e - s : e + 1440 - s;
  })();

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={seed.block ? 'Edit block' : 'New block'}
      footer={
        <>
          {seed.block && (
            <Button variant="danger" className="mr-auto" onClick={() => void remove()}>
              Delete
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()}>
            Save block
          </Button>
        </>
      }
    >
      <form
        className="grid grid-cols-2 gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Title" className="col-span-2" hint="Defaults to the linked task or block type.">
          {(id) => <Input id={id} value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} autoFocus />}
        </Field>
        <Field label="Type">
          {(id) => (
            <Select id={id} value={d.kind} onChange={(e) => setD({ ...d, kind: e.target.value as BlockKind })}>
              {(Object.keys(KIND_LABEL) as BlockKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Date">
          {(id) => <Input id={id} type="date" value={d.day} onChange={(e) => setD({ ...d, day: e.target.value })} />}
        </Field>
        <Field label="Start" hint="30-minute steps">
          {(id) => <Input id={id} type="time" step={1800} value={d.start} onChange={(e) => setD({ ...d, start: e.target.value })} />}
        </Field>
        <Field label="End" hint={durationMin !== null ? `${durationMin} min` : undefined}>
          {(id) => <Input id={id} type="time" step={1800} value={d.end} onChange={(e) => setD({ ...d, end: e.target.value })} />}
        </Field>
        <Field label="Course">
          {(id) => (
            <Select id={id} value={d.courseId} onChange={(e) => setD({ ...d, courseId: e.target.value })}>
              <option value="">None</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Linked task">
          {(id) => (
            <Select id={id} value={d.taskId} onChange={(e) => setD({ ...d, taskId: e.target.value })}>
              <option value="">None</option>
              {linkable.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Checkbox
          className="col-span-2"
          label="Pinned. The rebalancer will not move this block."
          checked={d.pinned}
          onChange={(e) => setD({ ...d, pinned: e.target.checked })}
        />
        {error && (
          <p role="alert" className="col-span-2 text-xs text-band-overload">
            {error}
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

