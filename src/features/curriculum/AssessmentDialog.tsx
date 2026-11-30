import { useEffect, useState } from 'react';
import type { Assessment, SyllabusTopic } from '@core/types';
import { useWorkspace } from '@data/WorkspaceContext';
import { Button, Checkbox, Dialog, Field, Input } from '@ui/index';
import { fromDateTimeLocal, newId, toDateTimeLocal } from '@features/common/time';

interface Props {
  open: boolean;
  courseId: string;
  assessment?: Assessment;
  topics: SyllabusTopic[];
  categories: string[];
  timeZone: string;
  onClose: () => void;
}

interface Draft {
  title: string;
  category: string;
  weightPct: string;
  due: string;
  scorePct: string;
  dropLowest: string;
  topicIds: string[];
}

const toDraft = (a: Assessment | undefined, tz: string): Draft => ({
  title: a?.title ?? '',
  category: a?.category ?? '',
  weightPct: a ? String(a.weightPct) : '',
  due: toDateTimeLocal(a?.dueAt, tz),
  scorePct: a?.scorePct !== undefined ? String(a.scorePct) : '',
  dropLowest: a?.dropLowestInCategory ? String(a.dropLowestInCategory) : '',
  topicIds: a?.topicIds ?? [],
});

export function AssessmentDialog({ open, courseId, assessment, topics, categories, timeZone, onClose }: Props) {
  const { repos } = useWorkspace();
  const [d, setD] = useState<Draft>(() => toDraft(assessment, timeZone));
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  useEffect(() => {
    if (open) {
      setD(toDraft(assessment, timeZone));
      setErrors({});
    }
  }, [open, assessment, timeZone]);

  const save = async () => {
    const e: typeof errors = {};
    if (!d.title.trim()) e.title = 'Enter a title.';
    if (!d.category.trim()) e.category = 'Enter a category, such as Exams or Labs.';
    const weight = Number(d.weightPct);
    if (!Number.isFinite(weight) || weight <= 0 || weight > 100) e.weightPct = 'Enter a weight above 0 and at most 100.';
    const score = d.scorePct.trim() === '' ? undefined : Number(d.scorePct);
    if (score !== undefined && (!Number.isFinite(score) || score < 0 || score > 150)) e.scorePct = 'Enter a score between 0 and 150.';
    const drop = d.dropLowest.trim() === '' ? 0 : Number(d.dropLowest);
    if (!Number.isInteger(drop) || drop < 0 || drop > 10) e.dropLowest = 'Enter a whole number from 0 to 10.';
    const dueAt = d.due ? fromDateTimeLocal(d.due, timeZone) : undefined;
    if (d.due && !dueAt) e.due = 'Enter a valid date and time.';
    setErrors(e);
    if (Object.keys(e).length) return;
    await repos.assessments.put({
      ...(assessment ?? {}),
      id: assessment?.id ?? newId(),
      courseId,
      title: d.title.trim(),
      category: d.category.trim(),
      weightPct: weight,
      dueAt,
      scorePct: score,
      // A recorded score replaces any what-if value.
      whatIfPct: score !== undefined ? undefined : assessment?.whatIfPct,
      dropLowestInCategory: drop > 0 ? drop : undefined,
      topicIds: d.topicIds,
    });
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={assessment ? 'Edit assessment' : 'New assessment'}
      className="max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()}>
            Save assessment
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
        <Field label="Category" error={errors.category}>
          {(id) => (
            <>
              <Input id={id} list={`${id}-cats`} value={d.category} onChange={(e) => setD({ ...d, category: e.target.value })} />
              <datalist id={`${id}-cats`}>
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <Field label="Weight (%)" error={errors.weightPct}>
          {(id) => <Input id={id} type="number" min={0} max={100} step={0.5} value={d.weightPct} onChange={(e) => setD({ ...d, weightPct: e.target.value })} />}
        </Field>
        <Field label="Due" error={errors.due} hint={`Time zone: ${timeZone}`}>
          {(id) => <Input id={id} type="datetime-local" value={d.due} onChange={(e) => setD({ ...d, due: e.target.value })} />}
        </Field>
        <Field label="Score (%)" hint="Leave empty while ungraded." error={errors.scorePct}>
          {(id) => <Input id={id} type="number" min={0} max={150} step={0.1} value={d.scorePct} onChange={(e) => setD({ ...d, scorePct: e.target.value })} />}
        </Field>
        <Field label="Drop lowest in category" hint="Number of lowest graded items to drop." error={errors.dropLowest}>
          {(id) => <Input id={id} type="number" min={0} max={10} value={d.dropLowest} onChange={(e) => setD({ ...d, dropLowest: e.target.value })} />}
        </Field>
        {topics.length > 0 && (
          <fieldset className="col-span-2">
            <legend className="mb-1 text-xs text-muted">Syllabus topics assessed</legend>
            <div className="grid max-h-40 grid-cols-2 gap-1 overflow-auto">
              {topics.map((t) => (
                <Checkbox
                  key={t.id}
                  label={t.title}
                  checked={d.topicIds.includes(t.id)}
                  onChange={(e) =>
                    setD({ ...d, topicIds: e.target.checked ? [...d.topicIds, t.id] : d.topicIds.filter((x) => x !== t.id) })
                  }
                />
              ))}
            </div>
          </fieldset>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
