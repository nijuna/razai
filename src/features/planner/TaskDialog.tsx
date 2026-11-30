import { useEffect, useState } from 'react';
import type { CognitiveWeight, Course, Task } from '@core/types';
import { useWorkspace } from '@data/WorkspaceContext';
import { Button, Checkbox, Dialog, Field, Input, Select } from '@ui/index';
import { fromDateTimeLocal, newId, toDateTimeLocal } from '@features/common/time';

interface Props {
  open: boolean;
  task?: Task;
  courses: Course[];
  timeZone: string;
  onClose: () => void;
}

interface Draft {
  title: string;
  courseId: string;
  durationMin: string;
  weight: CognitiveWeight;
  deadline: string;
  splittable: boolean;
}

const toDraft = (t: Task | undefined, tz: string): Draft => ({
  title: t?.title ?? '',
  courseId: t?.courseId ?? '',
  durationMin: String(t?.durationMin ?? 60),
  weight: t?.weight ?? 2,
  deadline: toDateTimeLocal(t?.deadline, tz),
  splittable: t?.splittable ?? true,
});

export const WEIGHT_LABEL: Record<CognitiveWeight, string> = {
  1: '!1 Routine',
  2: '!2 Moderate',
  3: '!3 Demanding',
};

export function TaskDialog({ open, task, courses, timeZone, onClose }: Props) {
  const { repos } = useWorkspace();
  const [d, setD] = useState<Draft>(() => toDraft(task, timeZone));
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  useEffect(() => {
    if (open) {
      setD(toDraft(task, timeZone));
      setErrors({});
    }
  }, [open, task, timeZone]);

  const save = async () => {
    const e: typeof errors = {};
    if (!d.title.trim()) e.title = 'Enter a title.';
    const dur = Number(d.durationMin);
    if (!Number.isInteger(dur) || dur < 5 || dur > 24 * 60) e.durationMin = 'Enter whole minutes from 5 to 1440.';
    const deadline = d.deadline ? fromDateTimeLocal(d.deadline, timeZone) : undefined;
    if (d.deadline && !deadline) e.deadline = 'Enter a valid date and time.';
    setErrors(e);
    if (Object.keys(e).length) return;
    await repos.tasks.put({
      ...(task ?? { status: 'todo' as const, source: 'manual' as const }),
      id: task?.id ?? newId(),
      title: d.title.trim(),
      courseId: d.courseId || undefined,
      durationMin: dur,
      weight: d.weight,
      deadline,
      splittable: d.splittable,
      status: task?.status ?? 'todo',
      source: task?.source ?? 'manual',
    });
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={task ? 'Edit task' : 'New task'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()}>
            Save task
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
        <Field label="Title" error={errors.title} className="col-span-2">
          {(id) => <Input id={id} value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} autoFocus />}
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
        <Field label="Duration (min)" error={errors.durationMin}>
          {(id) => <Input id={id} type="number" min={5} step={5} value={d.durationMin} onChange={(e) => setD({ ...d, durationMin: e.target.value })} />}
        </Field>
        <Field label="Cognitive weight">
          {(id) => (
            <Select id={id} value={d.weight} onChange={(e) => setD({ ...d, weight: Number(e.target.value) as CognitiveWeight })}>
              {([1, 2, 3] as const).map((w) => (
                <option key={w} value={w}>
                  {WEIGHT_LABEL[w]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Deadline" error={errors.deadline}>
          {(id) => <Input id={id} type="datetime-local" value={d.deadline} onChange={(e) => setD({ ...d, deadline: e.target.value })} />}
        </Field>
        <Checkbox
          className="col-span-2"
          label="Splittable. The rebalancer may divide this task into sessions of 25 minutes or more."
          checked={d.splittable}
          onChange={(e) => setD({ ...d, splittable: e.target.checked })}
        />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
