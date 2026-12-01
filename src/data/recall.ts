/** Recall Lab persistence: Blurting attempts and the Concept Gap signals their misses produce. */
import type { BlurtAttempt, ID, ISO, SyllabusTopic } from '@core/types';
import { missesToGapSignals, type RecallDiff } from '@core/recall';
import type { RazaiDB } from './db';
import { write } from './repositories/base';

/**
 * Save an attempt and its gap signals in one transaction. In Version 3 the
 * signal step moves into the `recall.blurtToGaps` cross-module rule.
 */
export async function saveBlurtAttempt(
  db: RazaiDB,
  input: { sourceId: ID; topicIds: ID[]; recallText: string; diff: RecallDiff; topics: readonly SyllabusTopic[] },
  now: ISO,
): Promise<BlurtAttempt> {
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
  const signals = missesToGapSignals(input.diff.missed, input.topics, now);
  await write(db, () =>
    db.transaction('rw', [db.blurts, db.gapSignals], async () => {
      await db.blurts.add(attempt);
      if (signals.length) await db.gapSignals.bulkAdd(signals);
    }),
  );
  return attempt;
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
