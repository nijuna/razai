import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { Pin } from 'lucide-react';
import type { Block, Course, DayKey } from '@core/types';
import type { DailyLoad } from '@core/load';
import { minuteOfDay, toDayKey } from '@core/time';
import { cn } from '@ui/index';
import { formatDay, formatTime } from '@features/common/time';
import { LoadBadge } from './LoadBadge';
import { KIND_LABEL } from './BlockDialog';
import { GRID_END_MIN, GRID_HEIGHT_PX, GRID_START_MIN, PX_PER_MIN, droppedTimes, layoutDay, minuteAtOffset, type PlacedBlock } from './layout';

interface Props {
  days: DayKey[];
  blocks: Block[];
  loads: Map<DayKey, DailyLoad>;
  courses: Map<string, Course>;
  timeZone: string;
  nowMs: number;
  onMove: (block: Block, times: { start: string; end: string }) => void;
  onOpenBlock: (block: Block) => void;
  onCreateAt: (day: DayKey, startMin: number) => void;
}

const KIND_STYLE: Record<Block['kind'], string> = {
  study: 'bg-[#1f1d17] border-gold/40',
  review: 'bg-[#1b1f1d] border-[#7FA6A0]/50',
  class: 'bg-[#1c1c1c] border-line',
  exam: 'bg-[#2a1a17] border-band-overload/60',
  leisure: 'bg-[#191d22] border-[#6F86A8]/50',
  break: 'bg-[#181818] border-line border-dashed',
};

export function WeekGrid({ days, blocks, loads, courses, timeZone, nowMs, onMove, onOpenBlock, onCreateAt }: Props) {
  // A small movement threshold keeps clicks (open dialog) distinct from drags.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const today = toDayKey(nowMs, timeZone);

  const onDragEnd = (e: DragEndEvent) => {
    const block = e.active.data.current?.block as Block | undefined;
    const day = e.over?.id as DayKey | undefined;
    if (!block || !day) return;
    const times = droppedTimes(block, day, e.delta.y, timeZone);
    if (times.start !== block.start) onMove(block, times);
  };

  const hours: number[] = [];
  for (let m = GRID_START_MIN; m < GRID_END_MIN; m += 60) hours.push(m);

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="overflow-x-auto rounded-md border border-line bg-surface">
        <div className="grid min-w-[900px]" style={{ gridTemplateColumns: '56px repeat(7, minmax(0, 1fr))' }}>
          <div className="sticky top-0 z-20 border-b border-line bg-surface" />
          {days.map((d) => {
            const load = loads.get(d);
            return (
              <div
                key={d}
                className={cn('sticky top-0 z-20 flex flex-col gap-1 border-b border-l border-line bg-surface px-2 py-2', d === today && 'bg-gold-soft')}
              >
                <span className={cn('text-xs', d === today ? 'text-gold' : 'text-ink')}>{formatDay(d)}</span>
                {load && <LoadBadge load={load} />}
              </div>
            );
          })}

          <div className="relative" style={{ height: GRID_HEIGHT_PX }} aria-hidden>
            {hours.map((m) => (
              <div key={m} className="absolute right-2 font-mono text-[10px] text-muted" style={{ top: (m - GRID_START_MIN) * PX_PER_MIN - 6 }}>
                {String(m / 60).padStart(2, '0')}:00
              </div>
            ))}
          </div>
          {days.map((d) => (
            <DayColumn
              key={d}
              day={d}
              placed={layoutDay(blocks, d, timeZone)}
              courses={courses}
              timeZone={timeZone}
              nowMin={d === today ? minuteOfDay(nowMs, timeZone) : null}
              hours={hours}
              onOpenBlock={onOpenBlock}
              onCreateAt={onCreateAt}
            />
          ))}
        </div>
      </div>
    </DndContext>
  );
}

function DayColumn({
  day,
  placed,
  courses,
  timeZone,
  nowMin,
  hours,
  onOpenBlock,
  onCreateAt,
}: {
  day: DayKey;
  placed: PlacedBlock[];
  courses: Map<string, Course>;
  timeZone: string;
  nowMin: number | null;
  hours: number[];
  onOpenBlock: (b: Block) => void;
  onCreateAt: (day: DayKey, startMin: number) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: day });
  return (
    <div
      ref={setNodeRef}
      data-day={day}
      className={cn('relative border-l border-line', isOver && 'bg-gold-soft')}
      style={{ height: GRID_HEIGHT_PX }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const rect = e.currentTarget.getBoundingClientRect();
        onCreateAt(day, minuteAtOffset(e.clientY - rect.top));
      }}
    >
      {hours.map((m) => (
        <div key={m} className="pointer-events-none absolute inset-x-0 border-t border-line/50" style={{ top: (m - GRID_START_MIN) * PX_PER_MIN }} />
      ))}
      {nowMin !== null && nowMin >= GRID_START_MIN && (
        <div className="pointer-events-none absolute inset-x-0 z-10 border-t border-gold" style={{ top: (nowMin - GRID_START_MIN) * PX_PER_MIN }} />
      )}
      {placed.map((p) => (
        <GridBlock key={p.block.id} p={p} course={p.block.courseId ? courses.get(p.block.courseId) : undefined} timeZone={timeZone} onOpen={onOpenBlock} />
      ))}
    </div>
  );
}

function GridBlock({ p, course, timeZone, onOpen }: { p: PlacedBlock; course?: Course; timeZone: string; onOpen: (b: Block) => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: p.block.id, data: { block: p.block } });
  const top = (Math.max(p.startMin, GRID_START_MIN) - GRID_START_MIN) * PX_PER_MIN;
  const bottom = (Math.min(p.endMin, GRID_END_MIN) - GRID_START_MIN) * PX_PER_MIN;
  if (bottom <= 0) return null;
  const height = Math.max(14, bottom - top);
  const width = 100 / p.lanes;
  const b = p.block;
  const label = `${b.title ?? KIND_LABEL[b.kind]}, ${KIND_LABEL[b.kind]}, ${formatTime(b.start, timeZone)} to ${formatTime(b.end, timeZone)}${b.pinned ? ', pinned' : ''}`;
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...listeners}
      {...attributes}
      aria-roledescription="schedule block"
      aria-label={`${label}. Press Enter to edit.`}
      onClick={() => onOpen(b)}
      className={cn(
        'absolute overflow-hidden rounded-sm border px-1.5 py-0.5 text-left text-[11px] leading-tight text-ink transition-shadow',
        KIND_STYLE[b.kind],
        isDragging ? 'z-30 shadow-lg shadow-black/50 opacity-90' : 'z-10 hover:border-muted',
      )}
      style={{
        top,
        height,
        left: `calc(${p.lane * width}% + 2px)`,
        width: `calc(${width}% - 4px)`,
        borderLeft: course ? `3px solid ${course.color}` : undefined,
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
      }}
    >
      <span className="flex items-center gap-1">
        {b.pinned && <Pin size={9} className="shrink-0 text-muted" aria-hidden />}
        <span className="truncate">{b.title ?? KIND_LABEL[b.kind]}</span>
      </span>
      {height > 26 && (
        <span className="block truncate font-mono text-[10px] text-muted">
          {formatTime(b.start, timeZone)}–{formatTime(b.end, timeZone)}
          {course ? ` · ${course.code}` : ''}
        </span>
      )}
    </button>
  );
}
