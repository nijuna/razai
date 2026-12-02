/** `.ics` export of the schedule (V3.4). */
import { toICS } from '@core/ical';
import type { RazaiDB } from '../db';

export async function buildIcs(db: RazaiDB, now: string, calName = 'Razai schedule'): Promise<string> {
  const [blocks, courses, tasks] = await Promise.all([db.blocks.toArray(), db.courses.toArray(), db.tasks.toArray()]);
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  return toICS(blocks, {
    calName,
    now,
    describe: (b) => {
      const parts: string[] = [];
      const c = b.courseId ? courseById.get(b.courseId) : undefined;
      if (c) parts.push(`${c.code} ${c.title}`);
      const t = b.taskId ? taskById.get(b.taskId) : undefined;
      if (t && t.title !== b.title) parts.push(`Task: ${t.title}`);
      if (b.pinned) parts.push('Pinned');
      return parts.join('\n') || undefined;
    },
  });
}
