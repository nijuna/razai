import { beforeEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { loadDemoStudent } from './seed/loadDemo';
import { getDb, releaseDb } from './workspace';
import { deleteCourseCascade, deleteTopic } from './curriculum';

const NOW = '2026-10-26T03:00:00.000Z';

describe('curriculum data operations', () => {
  beforeEach(async () => {
    releaseDb('demo');
    await Dexie.delete('razai-demo');
    await loadDemoStudent(NOW, 'Asia/Karachi');
  });

  it('deletes a course with its topics and assessments and unlinks everything else', async () => {
    const db = getDb('demo');
    const tasksBefore = await db.tasks.where('courseId').equals('c-cs201').count();
    expect(tasksBefore).toBeGreaterThan(0);
    await deleteCourseCascade(db, 'c-cs201', NOW);
    expect(await db.courses.get('c-cs201')).toBeUndefined();
    expect(await db.topics.where('courseId').equals('c-cs201').count()).toBe(0);
    expect(await db.assessments.where('courseId').equals('c-cs201').count()).toBe(0);
    expect(await db.tasks.where('courseId').equals('c-cs201').count()).toBe(0);
    expect(await db.tasks.count()).toBeGreaterThanOrEqual(tasksBefore);
    const bst = await db.notes.get('n-bst');
    expect(bst?.courseId).toBeUndefined();
    expect(bst?.topicIds).toEqual([]);
    expect((await db.blocks.filter((b) => b.courseId === 'c-cs201').count())).toBe(0);
  });

  it('deletes a topic and strips references to it', async () => {
    const db = getDb('demo');
    await deleteTopic(db, 't-cs220-induction', NOW);
    expect(await db.topics.get('t-cs220-induction')).toBeUndefined();
    expect((await db.assessments.get('a-cs220-mid'))?.topicIds).not.toContain('t-cs220-induction');
    expect((await db.notes.get('n-induction'))?.topicIds).toEqual([]);
  });
});
