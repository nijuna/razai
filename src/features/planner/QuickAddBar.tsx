import { useMemo, useRef, useState } from 'react';
import { CornerDownLeft } from 'lucide-react';
import type { Course } from '@core/types';
import { parseQuickAdd, segmentText, type TokenKind } from '@core/quickadd';
import { useWorkspace } from '@data/WorkspaceContext';
import { Badge, Button, cn } from '@ui/index';
import { formatDateTime, formatMinutes, newId } from '@features/common/time';

const TOKEN_STYLE: Record<TokenKind, string> = {
  course: 'bg-[#7FA6A0]/25 rounded-sm',
  duration: 'bg-[#8FA06A]/25 rounded-sm',
  weight: 'bg-[#B5584A]/25 rounded-sm',
  date: 'bg-[#C9A84C]/25 rounded-sm',
};

export const DEFAULT_QUICKADD_DURATION = 60;
export const DEFAULT_QUICKADD_WEIGHT = 2;

interface Props {
  courses: Course[];
  timeZone: string;
  onCreated?: (title: string) => void;
}

export function QuickAddBar({ courses, timeZone, onCreated }: Props) {
  const { repos } = useWorkspace();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const overlay = useRef<HTMLDivElement>(null);
  // Parse against a stable "now" per keystroke; relative dates resolve at submit time too.
  const parsed = useMemo(() => parseQuickAdd(text, { now: new Date().toISOString(), timeZone, courses }), [text, timeZone, courses]);
  const segments = useMemo(() => segmentText(text, parsed.spans), [text, parsed]);
  const course = courses.find((c) => c.id === parsed.courseId);

  const submit = async () => {
    const r = parseQuickAdd(text, { now: new Date().toISOString(), timeZone, courses });
    if (!r.title) {
      setError('Enter a task title before the tokens.');
      return;
    }
    await repos.tasks.put({
      id: newId(),
      title: r.title,
      courseId: r.courseId,
      durationMin: r.durationMin ?? DEFAULT_QUICKADD_DURATION,
      weight: r.weight ?? DEFAULT_QUICKADD_WEIGHT,
      deadline: r.deadline,
      splittable: true,
      status: 'todo',
      source: 'quickadd',
    });
    setText('');
    setError(null);
    onCreated?.(r.title);
  };

  return (
    <div className="flex flex-col gap-2">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="relative flex-1">
          <div
            ref={overlay}
            aria-hidden
            className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre rounded border border-transparent px-3 py-2 font-mono text-sm text-transparent"
          >
            {segments.map((s, i) => (
              <span key={i} className={s.kind ? TOKEN_STYLE[s.kind] : undefined}>
                {s.text}
              </span>
            ))}
          </div>
          <input
            aria-label="Quick add task"
            aria-describedby="quickadd-help"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            onScroll={(e) => {
              if (overlay.current) overlay.current.scrollLeft = e.currentTarget.scrollLeft;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setText('');
            }}
            placeholder="Finish lab report #CS201 90m !3 thursday 5pm"
            spellCheck={false}
            className="relative w-full rounded border border-line bg-transparent px-3 py-2 font-mono text-sm text-ink placeholder:text-muted/60 focus:border-gold focus:outline-none"
          />
        </div>
        <Button type="submit" variant="primary" icon={<CornerDownLeft size={14} />} disabled={!text.trim()}>
          Add task
        </Button>
      </form>
      <div id="quickadd-help" className="flex min-h-5 flex-wrap items-center gap-2 text-xs text-muted" aria-live="polite">
        {error ? (
          <span role="alert" className="text-band-overload">
            {error}
          </span>
        ) : text.trim() ? (
          <>
            <span className="text-ink">{parsed.title || 'Untitled'}</span>
            {course && <Badge className={cn(TOKEN_STYLE.course, 'border-transparent text-ink')}>{course.code}</Badge>}
            {parsed.unknownCourseTag && <Badge tone="high">Unknown course #{parsed.unknownCourseTag}</Badge>}
            <Badge mono className={parsed.durationMin ? cn(TOKEN_STYLE.duration, 'border-transparent text-ink') : undefined}>
              {formatMinutes(parsed.durationMin ?? DEFAULT_QUICKADD_DURATION)}
              {parsed.durationMin ? '' : ' (default)'}
            </Badge>
            <Badge mono className={parsed.weight ? cn(TOKEN_STYLE.weight, 'border-transparent text-ink') : undefined}>
              !{parsed.weight ?? DEFAULT_QUICKADD_WEIGHT}
              {parsed.weight ? '' : ' (default)'}
            </Badge>
            {parsed.deadline && (
              <Badge mono className={cn(TOKEN_STYLE.date, 'border-transparent text-ink')}>
                Due {formatDateTime(parsed.deadline, timeZone)}
              </Badge>
            )}
          </>
        ) : (
          <span>
            Tokens: <code className="font-mono">#course</code> · <code className="font-mono">90m</code> /{' '}
            <code className="font-mono">1.5h</code> · weight <code className="font-mono">!1</code>–<code className="font-mono">!3</code> · a
            date or time. Press Enter to add.
          </span>
        )}
      </div>
    </div>
  );
}
