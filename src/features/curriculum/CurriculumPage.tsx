import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Assessment, Course } from '@core/types';
import { projectGrade } from '@core/grade';
import { useWorkspace } from '@data/WorkspaceContext';
import { useDbQuery } from '@data/hooks';
import { deleteCourseCascade } from '@data/curriculum';
import { Button, Dialog, EmptyState, cn } from '@ui/index';
import { useSettings } from '@features/common/useSettings';
import { useDebouncedCallback, useKeyedDebounce } from '@features/common/useDebounced';
import { formatPct } from '@features/common/time';
import { CourseDialog } from './CourseDialog';
import { AssessmentDialog } from './AssessmentDialog';
import { AssessmentTable } from './AssessmentTable';
import { GradeProjectionPanel } from './GradeProjectionPanel';
import { TopicChecklist } from './TopicChecklist';
import { ConceptGapsCard } from './ConceptGapsCard';
import { useConceptGraph } from '@features/common/useConceptGraph';
import { useNavIntent } from '@app/navigation';

export default function CurriculumPage() {
  const { db } = useWorkspace();
  const courses = useDbQuery((d) => d.courses.toArray());
  const allAssessments = useDbQuery((d) => d.assessments.toArray());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [courseDialog, setCourseDialog] = useState<{ open: boolean; course?: Course }>({ open: false });
  const [confirmDelete, setConfirmDelete] = useState<Course | null>(null);

  const sorted = useMemo(() => [...(courses ?? [])].sort((a, b) => a.code.localeCompare(b.code)), [courses]);
  useNavIntent('curriculum', (i) => setSelectedId(i.courseId));
  useEffect(() => {
    if (sorted.length && !sorted.some((c) => c.id === selectedId)) setSelectedId(sorted[0]!.id);
  }, [sorted, selectedId]);
  const selected = sorted.find((c) => c.id === selectedId);

  if (!courses) return null;
  if (courses.length === 0) {
    return (
      <>
        <EmptyState
          icon={<BookOpen size={24} />}
          title="No courses yet"
          description="Add a course to track its syllabus, weighted assessments, and projected grade. Or load the Demo Student from the header."
          action={
            <Button variant="primary" icon={<Plus size={14} />} onClick={() => setCourseDialog({ open: true })}>
              New course
            </Button>
          }
        />
        <CourseDialog
          open={courseDialog.open}
          onClose={() => setCourseDialog({ open: false })}
          onSaved={(id) => {
            setSelectedId(id);
            setCourseDialog({ open: false });
          }}
        />
      </>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
      <aside className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg">Courses</h2>
          <Button size="sm" icon={<Plus size={14} />} onClick={() => setCourseDialog({ open: true })}>
            New
          </Button>
        </div>
        <ul className="flex flex-col gap-1" aria-label="Courses">
          {sorted.map((c) => {
            const p = projectGrade((allAssessments ?? []).filter((a) => a.courseId === c.id), c.gradeScale);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  aria-current={c.id === selectedId ? 'true' : undefined}
                  onClick={() => setSelectedId(c.id)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded border px-3 py-2 text-left transition-colors',
                    c.id === selectedId ? 'border-line bg-surface' : 'border-transparent hover:bg-surface/60',
                  )}
                >
                  <span className="h-8 w-1 rounded-full" style={{ background: c.color }} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block font-mono text-xs text-muted">{c.code}</span>
                    <span className="block truncate text-ink">{c.title}</span>
                  </span>
                  <span className="font-mono text-xs text-muted">{formatPct(p.projectedPct ?? p.currentPct, 0)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      {selected && (
        <CourseDetail
          key={selected.id}
          course={selected}
          onEdit={() => setCourseDialog({ open: true, course: selected })}
          onDelete={() => setConfirmDelete(selected)}
        />
      )}

      <CourseDialog
        open={courseDialog.open}
        course={courseDialog.course}
        onClose={() => setCourseDialog({ open: false })}
        onSaved={(id) => {
          setSelectedId(id);
          setCourseDialog({ open: false });
        }}
      />
      <Dialog
        open={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        title="Delete course?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (confirmDelete) void deleteCourseCascade(db, confirmDelete.id, new Date().toISOString());
                setConfirmDelete(null);
              }}
            >
              Delete course
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          {confirmDelete?.code} and its syllabus topics and assessments will be deleted. Tasks, schedule blocks, notes, and sources are
          kept and unlinked from the course.
        </p>
      </Dialog>
    </div>
  );
}

function CourseDetail({ course, onEdit, onDelete }: { course: Course; onEdit: () => void; onDelete: () => void }) {
  const { repos } = useWorkspace();
  const settings = useSettings();
  const assessments = useDbQuery((d) => d.assessments.where('courseId').equals(course.id).toArray(), [course.id]);
  const topics = useDbQuery((d) => d.topics.where('courseId').equals(course.id).sortBy('order'), [course.id]);
  const concept = useConceptGraph();
  const courseGaps = useMemo(() => (concept?.gaps ?? []).filter((g) => g.courseId === course.id), [concept, course.id]);
  const gapTopicIds = useMemo(() => new Set(courseGaps.map((g) => g.topicId)), [courseGaps]);
  const [dialog, setDialog] = useState<{ open: boolean; assessment?: Assessment }>({ open: false });

  // What-if values and the target are edited locally for instant feedback and persisted after a pause.
  const [whatIf, setWhatIf] = useState<Record<string, number | undefined>>({});
  const [target, setTarget] = useState<number | undefined>(course.targetPct);
  const [whatIfReady, setWhatIfReady] = useState(false);
  useEffect(() => {
    if (assessments && !whatIfReady) {
      setWhatIf(Object.fromEntries(assessments.map((a) => [a.id, a.whatIfPct])));
      setWhatIfReady(true);
    }
  }, [assessments, whatIfReady]);

  const persistWhatIf = useKeyedDebounce<number | undefined>((id, v) => void repos.assessments.update(id, { whatIfPct: v }), 400);
  const persistTarget = useDebouncedCallback((v: number | undefined) => void repos.courses.update(course.id, { targetPct: v }), 400);

  const merged = useMemo(
    () => (assessments ?? []).map((a) => (a.scorePct === undefined ? { ...a, whatIfPct: a.id in whatIf ? whatIf[a.id] : a.whatIfPct } : a)),
    [assessments, whatIf],
  );
  const projection = useMemo(
    () => projectGrade(merged, course.gradeScale, target !== undefined ? { targetPct: target } : {}),
    [merged, course.gradeScale, target],
  );
  const categories = useMemo(() => [...new Set((assessments ?? []).map((a) => a.category))].sort(), [assessments]);
  const hasWhatIf = merged.some((a) => a.scorePct === undefined && a.whatIfPct !== undefined);

  if (!assessments || !topics || !settings) return null;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <p className="font-mono text-xs text-muted">
            {course.code} · {course.credits} credits
          </p>
          <h2 className="text-3xl">{course.title}</h2>
        </div>
        <div className="flex gap-2">
          <Button size="sm" icon={<Pencil size={13} />} onClick={onEdit}>
            Edit
          </Button>
          <Button size="sm" variant="danger" icon={<Trash2 size={13} />} onClick={onDelete}>
            Delete
          </Button>
        </div>
      </header>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-6">
          <AssessmentTable
            assessments={assessments}
            whatIf={whatIf}
            droppedIds={projection.droppedIds}
            timeZone={settings.timeZone}
            onWhatIf={(id, v) => {
              setWhatIf((w) => ({ ...w, [id]: v }));
              persistWhatIf(id, v);
            }}
            onAdd={() => setDialog({ open: true })}
            onEdit={(a) => setDialog({ open: true, assessment: a })}
            onDelete={(a) => void repos.assessments.delete(a.id)}
          />
          <TopicChecklist courseId={course.id} topics={topics} gapTopicIds={gapTopicIds} />
        </div>
        <div className="flex flex-col gap-6">
          <ConceptGapsCard gaps={courseGaps} />
          <GradeProjectionPanel
            projection={projection}
            targetPct={target}
            onTargetChange={(v) => {
              setTarget(v);
              persistTarget(v);
            }}
            hasWhatIf={hasWhatIf}
            onResetWhatIf={() => {
              const ids = merged.filter((a) => a.scorePct === undefined && a.whatIfPct !== undefined).map((a) => a.id);
              setWhatIf((w) => ({ ...w, ...Object.fromEntries(ids.map((id) => [id, undefined])) }));
              for (const id of ids) persistWhatIf(id, undefined);
            }}
          />
        </div>
      </div>

      <AssessmentDialog
        open={dialog.open}
        courseId={course.id}
        assessment={dialog.assessment}
        topics={topics}
        categories={categories}
        timeZone={settings.timeZone}
        onClose={() => setDialog({ open: false })}
      />
    </div>
  );
}
