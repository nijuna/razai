/** Recall Lab persistence: Blurting attempts and the Concept Gap signals their misses produce. */
import type { ActivityEntry, BlurtAttempt, ID, ISO } from '@core/types';
import type { RecallDiff } from '@core/recall';
import type { RazaiDB } from './db';
import { write } from './repositories/base';
import { dispatch } from './events';

/**
 * Save an attempt, then dispatch `BlurtScored`; the `recall.blurtToGaps` rule
 * turns the missed terms into Concept Gap signals with an Activity Log entry.
 */
export async function saveBlurtAttempt(
  db: RazaiDB,
  input: { sourceId: ID; topicIds: ID[]; recallText: string; diff: RecallDiff; courseId?: ID },
  now: ISO,
): Promise<{ attempt: BlurtAttempt; entries: ActivityEntry[] }> {
  const attempt: BlurtAttempt = {
    id: crypto.randomUUID(),
    sourceId: input.sourceId,
    topicIds: input.topicIds,
    recallText: input.recallText,
    remembered: input.diff.remembered.map((t) => t.label),
    missed: input.diff.missed.map((t) => t.label),
    score: input.diff.score,
    at: now,
  };
  await write(db, () => db.blurts.add(attempt));
  const entries = await dispatch(db, [{ type: 'BlurtScored', attemptId: attempt.id, missed: input.diff.missed, ...(input.courseId ? { courseId: input.courseId } : {}) }], { now });
  return { attempt, entries };
}

/** SQ3R progress per source, stored in `meta` under `sq3r:<sourceId>`. */
export interface Sq3rProgress {
  step: number;
  questions: { q: string; a: string }[];
}

export async function loadSq3r(db: RazaiDB, sourceId: ID): Promise<Sq3rProgress> {
  const raw = (await db.meta.get(`sq3r:${sourceId}`))?.value;
  if (typeof raw === 'string') {
    try {
      const v = JSON.parse(raw) as Sq3rProgress;
      if (typeof v.step === 'number' && Array.isArray(v.questions)) return v;
    } catch {
      /* fall through */
    }
  }
  return { step: 0, questions: [] };
}

export const saveSq3r = (db: RazaiDB, sourceId: ID, p: Sq3rProgress) =>
  write(db, () => db.meta.put({ key: `sq3r:${sourceId}`, value: JSON.stringify(p) }));
