/**
 * "Load Demo Student" / "Reset Demo" (task 7.3). Deletes and reseeds only the
 * `razai-demo` database, in one transaction. `razai-user` is never touched.
 */
import Dexie from 'dexie';
import type { ISO } from '@core/types';
import { dbNameFor } from '../db';
import { getDb, releaseDb } from '../workspace';
import { dispatch } from '../events';
import { tabSync } from '../tabSync';
import { dayRange, toDayKey } from '@core/time';

export interface LoadDemoResult {
  anchorMonday: string;
  overloadedDay: string;
  counts: Record<string, number>;
  /** Rules that produced Activity Log entries during seeding. */
  activity: string[];
  elapsedMs: number;
}

export async function loadDemoStudent(now: ISO, timeZone: string, clockMs: () => number = () => performance.now()): Promise<LoadDemoResult> {
  const t0 = clockMs();
  const { generateDemoStudent } = await import('./demoStudent');
  const bundle = generateDemoStudent(now, timeZone);

  releaseDb('demo');
  await Dexie.delete(dbNameFor('demo'));
  const db = getDb('demo');
  await db.open();

  await db.transaction('rw', db.tables, async () => {
    await Promise.all([
      db.courses.bulkPut(bundle.courses),
      db.topics.bulkPut(bundle.topics),
      db.assessments.bulkPut(bundle.assessments),
      db.tasks.bulkPut(bundle.tasks),
      db.blocks.bulkPut(bundle.blocks),
      db.focusSessions.bulkPut(bundle.focusSessions),
      db.notes.bulkPut(bundle.notes),
      db.sources.bulkPut(bundle.sources),
      db.segments.bulkPut(bundle.segments),
      db.recovery.bulkPut(bundle.recovery),
      db.cards.bulkPut(bundle.cards),
      db.reviews.bulkPut(bundle.reviews),
      db.blurts.bulkPut(bundle.blurts),
      db.gapSignals.bulkAdd(bundle.gapSignals),
      db.settings.put(bundle.settings),
      db.meta.bulkPut(bundle.meta),
    ]);
  });

  // Run the cross-module rules once so the Activity Log starts populated (design §9):
  // the overloaded Thursday defers the heavy film, and due flashcards become Planner tasks.
  const entries = await dispatch(db, [{ type: 'BlocksChanged', days: dayRange(toDayKey(now, timeZone), 21) }, { type: 'CardsSynced' }], { now });

  // Other open tabs reopen the recreated database instead of showing stale data.
  tabSync().announceReset('demo', 'demo-reset');

  const counts: Record<string, number> = {};
  for (const t of db.tables) counts[t.name] = await t.count();
  return { anchorMonday: bundle.anchorMonday, overloadedDay: bundle.overloadedDay, counts, activity: entries.map((e) => e.rule), elapsedMs: clockMs() - t0 };
}
