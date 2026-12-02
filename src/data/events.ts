/**
 * Cross-module event dispatcher (design §5.12). Each cascade step runs in one
 * IndexedDB transaction: load a snapshot, run the rules in fixed order, persist
 * their effects, and write one Activity Log entry per rule output. Follow-on
 * events run as the next step, up to a depth of 3.
 */
import type { ActivityEntry, ActivityModule, ISO } from '@core/types';
import {
  MAX_CASCADE_DEPTH,
  followOnEvents,
  mergeEvents,
  runStep,
  undoFor,
  type DomainEvent,
  type Effect,
  type Snapshot,
} from '@core/rules';
import type { RazaiDB } from './db';
import { write } from './repositories/base';
import { defaultSettings } from './settings';

const snapshotTables = (db: RazaiDB) => [
  db.settings,
  db.courses,
  db.topics,
  db.assessments,
  db.tasks,
  db.blocks,
  db.notes,
  db.cards,
  db.recovery,
  db.focusSessions,
  db.breaks,
  db.capacity,
  db.gapSignals,
  db.blurts,
  db.assistant,
  db.activity,
];

export async function loadSnapshot(db: RazaiDB, now: ISO): Promise<Snapshot> {
  const settings = (await db.settings.get('settings')) ?? defaultSettings();
  const [courses, topics, assessments, tasks, blocks, notes, cards, recovery, focusSessions, breaks, capacity, gapSignals, blurts, assistant] = await Promise.all([
    db.courses.toArray(),
    db.topics.toArray(),
    db.assessments.toArray(),
    db.tasks.toArray(),
    db.blocks.toArray(),
    db.notes.toArray(),
    db.cards.toArray(),
    db.recovery.toArray(),
    db.focusSessions.toArray(),
    db.breaks.toArray(),
    db.capacity.toArray(),
    db.gapSignals.toArray(),
    db.blurts.toArray(),
    db.assistant.toArray(),
  ]);
  return { now, timeZone: settings.timeZone, settings, courses, topics, assessments, tasks, blocks, notes, cards, recovery, focusSessions, breaks, capacity, gapSignals, blurts, assistant };
}

/** Persist effects with the same semantics as `applyEffects` in `core/rules`. */
export async function persistEffects(db: RazaiDB, effects: readonly Effect[]): Promise<void> {
  for (const e of effects) {
    switch (e.kind) {
      case 'moveBlock':
        await db.blocks.update(e.blockId, { start: e.to.start, end: e.to.end });
        break;
      case 'putBlocks':
        await db.blocks.bulkPut(e.blocks);
        break;
      case 'deleteBlocks':
        await db.blocks.bulkDelete(e.ids);
        break;
      case 'upsertTasks':
        await db.tasks.bulkPut(e.tasks);
        break;
      case 'deleteTasks':
        await db.tasks.bulkDelete(e.ids);
        break;
      case 'putNotes':
        await db.notes.bulkPut(e.notes);
        break;
      case 'deleteNotes':
        await db.notes.bulkDelete(e.ids);
        break;
      case 'putRecovery':
        await db.recovery.bulkPut(e.items);
        break;
      case 'deleteRecovery':
        await db.recovery.bulkDelete(e.ids);
        break;
      case 'addGapSignals':
        if (e.signals.length) await db.gapSignals.bulkAdd(e.signals.map((s) => ({ ...s, sourceKey: e.sourceKey })));
        break;
      case 'removeGapSignals':
        await db.gapSignals.where('sourceKey').equals(e.sourceKey).delete();
        break;
      case 'grantBreak':
        await db.breaks.put(e.break);
        break;
      case 'revokeBreak':
        await db.breaks.delete(e.breakId);
        break;
      case 'reduceCapacity':
        await db.capacity.put(e.adjustment);
        break;
      case 'removeCapacity':
        await db.capacity.delete(e.id);
        break;
      case 'notify':
        break;
    }
  }
}

/** Entries in one dispatch share a timestamp base; a millisecond offset keeps their order. */
const stamp = (nowMs: number, n: number): ISO => new Date(nowMs + n).toISOString();

export interface DispatchOptions {
  now?: ISO;
  /** Depth of the first step (1 when the events follow a recorded user action). */
  startDepth?: number;
}

export async function dispatch(db: RazaiDB, events: readonly DomainEvent[], opts: DispatchOptions = {}): Promise<ActivityEntry[]> {
  const now = opts.now ?? new Date().toISOString();
  const nowMs = Date.parse(now);
  const appliedKeys = new Set<string>();
  const written: ActivityEntry[] = [];
  let pending = mergeEvents(events);
  let depth = opts.startDepth ?? 0;
  for (; depth < MAX_CASCADE_DEPTH && pending.length; depth++) {
    const d = depth;
    const events = pending;
    pending = await write(db, () =>
      db.transaction('rw', snapshotTables(db), async () => {
        const s = await loadSnapshot(db, now);
        const logged = new Set((await db.activity.toArray()).map((a) => a.key).filter((k): k is string => !!k));
        const r = runStep(s, events, d, { appliedKeys, loggedKeys: logged });
        for (const o of r.outputs) {
          await persistEffects(db, o.effects);
          const entry: ActivityEntry = {
            id: crypto.randomUUID(),
            at: stamp(nowMs, written.length),
            cause: o.cause,
            rule: o.rule,
            module: o.module,
            origin: 'rule',
            summary: o.summary,
            key: o.key,
            effects: o.effects,
            undo: o.undo,
            undone: false,
            depth: o.depth,
          };
          await db.activity.add(entry);
          written.push(entry);
        }
        return r.followOn;
      }),
    );
  }
  if (pending.length) {
    // Check whether the remaining events would still change anything; log the stop if so.
    const s = await loadSnapshot(db, now);
    const logged = new Set((await db.activity.toArray()).map((a) => a.key).filter((k): k is string => !!k));
    const dry = runStep(s, pending, depth, { appliedKeys: new Set(appliedKeys), loggedKeys: logged });
    if (dry.outputs.length) {
      const entry: ActivityEntry = {
        id: crypto.randomUUID(),
        at: stamp(nowMs, written.length),
        cause: pending[0]!.type,
        rule: 'dispatcher',
        module: 'planner',
        origin: 'rule',
        summary: `CASCADE_LIMIT: stopped after ${MAX_CASCADE_DEPTH} steps; ${dry.outputs.length} further change(s) were not applied.`,
        effects: [],
        undone: false,
        depth,
      };
      await write(db, () => db.activity.add(entry));
      written.push(entry);
    }
  }
  return written;
}

export interface RecordedAction {
  rule: string;
  module: ActivityModule;
  origin: 'user' | 'ai';
  summary: string;
  effects: Effect[];
  cause?: string;
}

/**
 * Apply a user-confirmed action (e.g. Rebalance Apply, an AI proposal) with an
 * Activity Log entry and Undo, then dispatch its follow-on events.
 */
export async function recordAction(db: RazaiDB, action: RecordedAction, opts: { now?: ISO } = {}): Promise<{ entry: ActivityEntry; cascade: ActivityEntry[] }> {
  const now = opts.now ?? new Date().toISOString();
  const { entry, followOn } = await write(db, () =>
    db.transaction('rw', snapshotTables(db), async () => {
      const s = await loadSnapshot(db, now);
      const undo = undoFor(s, action.effects);
      await persistEffects(db, action.effects);
      const entry: ActivityEntry = {
        id: crypto.randomUUID(),
        at: now,
        cause: action.cause ?? action.origin,
        rule: action.rule,
        module: action.module,
        origin: action.origin,
        summary: action.summary,
        effects: action.effects,
        undo,
        undone: false,
        depth: 0,
      };
      await db.activity.add(entry);
      return { entry, followOn: followOnEvents(s, action.effects) };
    }),
  );
  const cascade = followOn.length ? await dispatch(db, followOn, { now: new Date(Date.parse(now) + 1).toISOString(), startDepth: 1 }) : [];
  return { entry, cascade };
}

/** Apply an entry's stored undo effects and mark it undone. Returns false if already undone. */
export async function undoEntry(db: RazaiDB, entryId: string): Promise<boolean> {
  return write(db, () =>
    db.transaction('rw', snapshotTables(db), async () => {
      const entry = await db.activity.get(entryId);
      if (!entry || entry.undone || !entry.undo) return false;
      await persistEffects(db, entry.undo as Effect[]);
      await db.activity.update(entryId, { undone: true });
      return true;
    }),
  );
}

export const canUndo = (e: Pick<ActivityEntry, 'undone' | 'undo'>): boolean => !e.undone && Array.isArray(e.undo) && e.undo.length > 0;
