import { useEffect, useState } from 'react';
import type { Course } from '@core/types';
import { DEFAULT_GRADE_SCALE } from '@core/grade';
import { useWorkspace } from '@data/WorkspaceContext';
import { Button, Dialog, Field, Input } from '@ui/index';
import { newId } from '@features/common/time';

export const COURSE_COLORS = ['#C9A84C', '#7FA6A0', '#A07F9B', '#8FA06A', '#B08060', '#6F86A8', '#A86F6F', '#8A8478'];

interface Props {
  open: boolean;
  course?: Course;
  onClose: () => void;
  onSaved: (id: string) => void;
}

interface Draft {
  code: string;
  title: string;
  credits: string;
  targetPct: string;
  color: string;
}

const toDraft = (c?: Course): Draft => ({
  code: c?.code ?? '',
  title: c?.title ?? '',
  credits: String(c?.credits ?? 3),
  targetPct: c?.targetPct !== undefined ? String(c.targetPct) : '',
  color: c?.color ?? COURSE_COLORS[0]!,
});

export function CourseDialog({ open, course, onClose, onSaved }: Props) {
  const { repos, db } = useWorkspace();
  const [d, setD] = useState<Draft>(() => toDraft(course));
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  useEffect(() => {
    if (open) {
      setD(toDraft(course));
      setErrors({});
    }
  }, [open, course]);

  const save = async () => {
    const e: typeof errors = {};
    const code = d.code.trim();
    if (!code) e.code = 'Enter a course code.';
    else if (!/^[A-Za-z][A-Za-z0-9 _-]*$/.test(code)) e.code = 'Use letters, digits, spaces, hyphens, or underscores.';
    else {
      const clash = await db.courses.filter((c) => c.code.toLowerCase() === code.toLowerCase() && c.id !== course?.id).count();
      if (clash) e.code = 'Another course already uses this code.';
    }
    if (!d.title.trim()) e.title = 'Enter a course title.';
    const credits = Number(d.credits);
    if (!Number.isFinite(credits) || credits < 0 || credits > 30) e.credits = 'Enter credits between 0 and 30.';
    const target = d.targetPct.trim() === '' ? undefined : Number(d.targetPct);
    if (target !== undefined && (!Number.isFinite(target) || target < 0 || target > 100)) e.targetPct = 'Enter a target between 0 and 100.';
    setErrors(e);
    if (Object.keys(e).length) return;
    const id = course?.id ?? newId();
    await repos.courses.put({
      ...(course ?? {}),
      id,
      code,
      title: d.title.trim(),
      credits,
      color: d.color,
      gradeScale: course?.gradeScale ?? DEFAULT_GRADE_SCALE,
      ...(target !== undefined ? { targetPct: target } : { targetPct: undefined }),
    });
    onSaved(id);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={course ? 'Edit course' : 'New course'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()}>
            Save course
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
        <Field label="Course code" error={errors.code}>
          {(id) => <Input id={id} value={d.code} onChange={(e) => setD({ ...d, code: e.target.value })} placeholder="CS201" autoFocus />}
        </Field>
        <Field label="Credits" error={errors.credits}>
          {(id) => <Input id={id} type="number" min={0} max={30} step={0.5} value={d.credits} onChange={(e) => setD({ ...d, credits: e.target.value })} />}
        </Field>
        <Field label="Course title" error={errors.title} className="col-span-2">
          {(id) => <Input id={id} value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} placeholder="Data Structures" />}
        </Field>
        <Field label="Target grade (%)" hint="Optional. Used by the target-grade solver." error={errors.targetPct}>
          {(id) => <Input id={id} type="number" min={0} max={100} value={d.targetPct} onChange={(e) => setD({ ...d, targetPct: e.target.value })} />}
        </Field>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-xs text-muted">Colour</legend>
          <div className="flex flex-wrap gap-1.5">
            {COURSE_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Colour ${c}`}
                aria-pressed={d.color === c}
                onClick={() => setD({ ...d, color: c })}
                className="h-6 w-6 rounded-sm border-2"
                style={{ background: c, borderColor: d.color === c ? '#E8E4D9' : 'transparent' }}
              />
            ))}
          </div>
        </fieldset>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
