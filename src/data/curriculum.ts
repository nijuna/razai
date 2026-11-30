/** Curriculum write operations that span several tables. */
import type { ID, ISO } from '@core/types';
import type { RazaiDB } from './db';
import { write } from './repositories/base';

/**
 * Delete a course with its topics and assessments. Tasks, blocks, notes, and
 * sources are kept but unlinked from the course, so no study history is lost.
 */
export async function deleteCourseCascade(db: RazaiDB, courseId: ID, now: ISO): Promise<void> {
  await write(db, () =>
    db.transaction('rw', [db.courses, db.topics, db.assessments, db.tasks, db.blocks, db.notes, db.sources], async () => {
      const topicIds = new Set((await db.topics.where('courseId').equals(courseId).primaryKeys()) as ID[]);
      await db.topics.where('courseId').equals(courseId).delete();
      await db.assessments.where('courseId').equals(courseId).delete();
      const unlink = { courseId: undefined, updatedAt: now };
      await db.tasks.where('courseId').equals(courseId).modify(unlink);
      await db.blocks.filter((b) => b.courseId === courseId).modify(unlink);
      await db.notes.where('courseId').equals(courseId).modify((n) => {
        n.courseId = undefined;
        n.topicIds = n.topicIds.filter((t) => !topicIds.has(t));
        n.updatedAt = now;
      });
      await db.sources.where('courseId').equals(courseId).modify((s) => {
        s.courseId = undefined;
        s.topicIds = s.topicIds.filter((t) => !topicIds.has(t));
        s.updatedAt = now;
      });
      await db.courses.delete(courseId);
    }),
  );
}

/** Delete a topic and remove it from assessments, notes, and sources. */
export async function deleteTopic(db: RazaiDB, topicId: ID, now: ISO): Promise<void> {
  await write(db, () =>
    db.transaction('rw', [db.topics, db.assessments, db.notes, db.sources], async () => {
      const strip = (x: { topicIds: ID[]; updatedAt: ISO }) => {
        if (!x.topicIds.includes(topicId)) return;
        x.topicIds = x.topicIds.filter((t) => t !== topicId);
        x.updatedAt = now;
      };
      await db.assessments.toCollection().modify(strip);
      await db.notes.toCollection().modify(strip);
      await db.sources.toCollection().modify(strip);
      await db.topics.delete(topicId);
    }),
  );
}
