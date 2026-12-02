/**
 * Effects, their pure application to a snapshot, generic undo, and follow-on
 * events (design §5.12). The data layer persists the same effects to IndexedDB
 * with identical semantics.
 */
import type {
  Assessment,
  AssistantTurn,
  BlurtAttempt,
  Block,
  CapacityAdjustment,
  Card,
  ConceptGapSignal,
  Course,
  DayKey,
  FocusSession,
  ID,
  ISO,
  Note,
  RecoveryBreak,
  RecoveryItem,
  ReviewLog,
  Settings,
  SyllabusTopic,
  Task,
} from '../types';
import { splitByLocalDay, toMs } from '../time';
import type { KeyTerm } from '../recall';

export type DomainEvent =
  | { type: 'BlocksChanged'; days: DayKey[] }
  | { type: 'TaskCompleted'; taskId: ID }
  | { type: 'FocusSessionCompleted'; sessionId: ID }
  | { type: 'BlurtScored'; attemptId: ID; missed: KeyTerm[]; courseId?: ID }
  | { type: 'CardsReviewed'; reviews: { reviewId: ID; cardId: string; rating: ReviewLog['rating'] }[] }
  | { type: 'CardsSynced' }
  | { type: 'NoteSaved'; noteId: ID }
  | { type: 'ConfidenceRecorded'; turnId: ID }
  | { type: 'RecoveryPinned'; itemId: ID }
  | { type: 'AssessmentGraded'; assessmentId: ID };

export type DomainEventType = DomainEvent['type'];

export type Effect =
  | { kind: 'moveBlock'; blockId: ID; to: { start: ISO; end: ISO } }
  | { kind: 'putBlocks'; blocks: Block[] }
  | { kind: 'deleteBlocks'; ids: ID[] }
  | { kind: 'upsertTasks'; tasks: Task[] }
  | { kind: 'deleteTasks'; ids: ID[] }
  | { kind: 'putNotes'; notes: Note[] }
  | { kind: 'deleteNotes'; ids: ID[] }
  | { kind: 'putRecovery'; items: RecoveryItem[] }
  | { kind: 'deleteRecovery'; ids: ID[] }
  | { kind: 'addGapSignals'; sourceKey: string; signals: Omit<ConceptGapSignal, 'seq' | 'sourceKey'>[] }
  | { kind: 'removeGapSignals'; sourceKey: string }
  | { kind: 'grantBreak'; break: RecoveryBreak }
  | { kind: 'revokeBreak'; breakId: ID }
  | { kind: 'reduceCapacity'; adjustment: CapacityAdjustment }
  | { kind: 'removeCapacity'; id: ID }
  | { kind: 'notify'; text: string };

/** Read-only view of the workspace that rules evaluate against. */
export interface Snapshot {
  now: ISO;
  timeZone: string;
  settings: Settings;
  courses: Course[];
  topics: SyllabusTopic[];
  assessments: Assessment[];
  tasks: Task[];
  blocks: Block[];
  notes: Note[];
  cards: Card[];
  recovery: RecoveryItem[];
  focusSessions: FocusSession[];
  breaks: RecoveryBreak[];
  capacity: CapacityAdjustment[];
  gapSignals: ConceptGapSignal[];
  blurts: BlurtAttempt[];
  assistant: AssistantTurn[];
}

const upsert = <T extends { id: string }>(list: readonly T[], items: readonly T[]): T[] => {
  const byId = new Map(list.map((x) => [x.id, x]));
  for (const i of items) byId.set(i.id, i);
  return [...byId.values()];
};
const remove = <T extends { id: string }>(list: readonly T[], ids: readonly string[]): T[] => {
  const drop = new Set(ids);
  return list.filter((x) => !drop.has(x.id));
};

/** Apply effects to a snapshot without mutating it. */
export function applyEffects(s: Snapshot, effects: readonly Effect[]): Snapshot {
  let next: Snapshot = { ...s };
  for (const e of effects) {
    switch (e.kind) {
      case 'moveBlock':
        next = { ...next, blocks: next.blocks.map((b) => (b.id === e.blockId ? { ...b, start: e.to.start, end: e.to.end } : b)) };
        break;
      case 'putBlocks':
        next = { ...next, blocks: upsert(next.blocks, e.blocks) };
        break;
      case 'deleteBlocks':
        next = { ...next, blocks: remove(next.blocks, e.ids) };
        break;
      case 'upsertTasks':
        next = { ...next, tasks: upsert(next.tasks, e.tasks) };
        break;
      case 'deleteTasks':
        next = { ...next, tasks: remove(next.tasks, e.ids) };
        break;
      case 'putNotes':
        next = { ...next, notes: upsert(next.notes, e.notes) };
        break;
      case 'deleteNotes':
        next = { ...next, notes: remove(next.notes, e.ids) };
        break;
      case 'putRecovery':
        next = { ...next, recovery: upsert(next.recovery, e.items) };
        break;
      case 'deleteRecovery':
        next = { ...next, recovery: remove(next.recovery, e.ids) };
        break;
      case 'addGapSignals':
        next = { ...next, gapSignals: [...next.gapSignals, ...e.signals.map((x) => ({ ...x, sourceKey: e.sourceKey }))] };
        break;
      case 'removeGapSignals':
        next = { ...next, gapSignals: next.gapSignals.filter((g) => g.sourceKey !== e.sourceKey) };
        break;
      case 'grantBreak':
        next = { ...next, breaks: upsert(next.breaks, [e.break]) };
        break;
      case 'revokeBreak':
        next = { ...next, breaks: remove(next.breaks, [e.breakId]) };
        break;
      case 'reduceCapacity':
        next = { ...next, capacity: upsert(next.capacity, [e.adjustment]) };
        break;
      case 'removeCapacity':
        next = { ...next, capacity: remove(next.capacity, [e.id]) };
        break;
      case 'notify':
        break;
    }
  }
  return next;
}

function inversePut<T extends { id: string }>(list: readonly T[], items: readonly T[], put: (xs: T[]) => Effect, del: (ids: ID[]) => Effect): Effect[] {
  const byId = new Map(list.map((x) => [x.id, x]));
  const restore = items.map((i) => byId.get(i.id)).filter((x): x is T => !!x);
  const created = items.filter((i) => !byId.has(i.id)).map((i) => i.id);
  const out: Effect[] = [];
  if (created.length) out.push(del(created));
  if (restore.length) out.push(put(restore));
  return out;
}

function inverseDelete<T extends { id: string }>(list: readonly T[], ids: readonly ID[], put: (xs: T[]) => Effect): Effect[] {
  const set = new Set(ids);
  const restore = list.filter((x) => set.has(x.id));
  return restore.length ? [put(restore)] : [];
}

/** Effects that restore the snapshot to its state before `effects` were applied (P-41). */
export function undoFor(s: Snapshot, effects: readonly Effect[]): Effect[] {
  const inverses: Effect[][] = [];
  let cur = s;
  for (const e of effects) {
    let inv: Effect[] = [];
    switch (e.kind) {
      case 'moveBlock': {
        const b = cur.blocks.find((x) => x.id === e.blockId);
        if (b) inv = [{ kind: 'moveBlock', blockId: b.id, to: { start: b.start, end: b.end } }];
        break;
      }
      case 'putBlocks':
        inv = inversePut(cur.blocks, e.blocks, (blocks) => ({ kind: 'putBlocks', blocks }), (ids) => ({ kind: 'deleteBlocks', ids }));
        break;
      case 'deleteBlocks':
        inv = inverseDelete(cur.blocks, e.ids, (blocks) => ({ kind: 'putBlocks', blocks }));
        break;
      case 'upsertTasks':
        inv = inversePut(cur.tasks, e.tasks, (tasks) => ({ kind: 'upsertTasks', tasks }), (ids) => ({ kind: 'deleteTasks', ids }));
        break;
      case 'deleteTasks':
        inv = inverseDelete(cur.tasks, e.ids, (tasks) => ({ kind: 'upsertTasks', tasks }));
        break;
      case 'putNotes':
        inv = inversePut(cur.notes, e.notes, (notes) => ({ kind: 'putNotes', notes }), (ids) => ({ kind: 'deleteNotes', ids }));
        break;
      case 'deleteNotes':
        inv = inverseDelete(cur.notes, e.ids, (notes) => ({ kind: 'putNotes', notes }));
        break;
      case 'putRecovery':
        inv = inversePut(cur.recovery, e.items, (items) => ({ kind: 'putRecovery', items }), (ids) => ({ kind: 'deleteRecovery', ids }));
        break;
      case 'deleteRecovery':
        inv = inverseDelete(cur.recovery, e.ids, (items) => ({ kind: 'putRecovery', items }));
        break;
      case 'addGapSignals': {
        const prior = cur.gapSignals.filter((g) => g.sourceKey === e.sourceKey);
        inv = [{ kind: 'removeGapSignals', sourceKey: e.sourceKey }];
        if (prior.length) inv.push({ kind: 'addGapSignals', sourceKey: e.sourceKey, signals: prior.map(({ seq: _s, sourceKey: _k, ...rest }) => rest) });
        break;
      }
      case 'removeGapSignals': {
        const prior = cur.gapSignals.filter((g) => g.sourceKey === e.sourceKey);
        if (prior.length) inv = [{ kind: 'addGapSignals', sourceKey: e.sourceKey, signals: prior.map(({ seq: _s, sourceKey: _k, ...rest }) => rest) }];
        break;
      }
      case 'grantBreak': {
        const prev = cur.breaks.find((b) => b.id === e.break.id);
        inv = prev ? [{ kind: 'grantBreak', break: prev }] : [{ kind: 'revokeBreak', breakId: e.break.id }];
        break;
      }
      case 'revokeBreak': {
        const prev = cur.breaks.find((b) => b.id === e.breakId);
        if (prev) inv = [{ kind: 'grantBreak', break: prev }];
        break;
      }
      case 'reduceCapacity': {
        const prev = cur.capacity.find((c) => c.id === e.adjustment.id);
        inv = prev ? [{ kind: 'reduceCapacity', adjustment: prev }] : [{ kind: 'removeCapacity', id: e.adjustment.id }];
        break;
      }
      case 'removeCapacity': {
        const prev = cur.capacity.find((c) => c.id === e.id);
        if (prev) inv = [{ kind: 'reduceCapacity', adjustment: prev }];
        break;
      }
      case 'notify':
        break;
    }
    inverses.push(inv);
    cur = applyEffects(cur, [e]);
  }
  return inverses.reverse().flat();
}

const daysOf = (b: Pick<Block, 'start' | 'end'>, tz: string): DayKey[] => splitByLocalDay(toMs(b.start), toMs(b.end), tz).map((x) => x.day);

/** Events caused by applying `effects` to `before` (block and capacity changes). */
export function followOnEvents(before: Snapshot, effects: readonly Effect[]): DomainEvent[] {
  const days = new Set<DayKey>();
  const tz = before.timeZone;
  const blockById = new Map(before.blocks.map((b) => [b.id, b]));
  for (const e of effects) {
    if (e.kind === 'moveBlock') {
      const b = blockById.get(e.blockId);
      if (b) daysOf(b, tz).forEach((d) => days.add(d));
      daysOf(e.to, tz).forEach((d) => days.add(d));
    } else if (e.kind === 'putBlocks') {
      for (const b of e.blocks) {
        const prev = blockById.get(b.id);
        if (prev) daysOf(prev, tz).forEach((d) => days.add(d));
        daysOf(b, tz).forEach((d) => days.add(d));
      }
    } else if (e.kind === 'deleteBlocks') {
      for (const id of e.ids) {
        const prev = blockById.get(id);
        if (prev) daysOf(prev, tz).forEach((d) => days.add(d));
      }
    } else if (e.kind === 'reduceCapacity') days.add(e.adjustment.day);
    else if (e.kind === 'removeCapacity') {
      const prev = before.capacity.find((c) => c.id === e.id);
      if (prev) days.add(prev.day);
    }
  }
  return days.size ? [{ type: 'BlocksChanged', days: [...days].sort() }] : [];
}

/** Order-independent comparison form of a snapshot (for tests and change detection). */
export function normaliseSnapshot(s: Snapshot): Snapshot {
  const byId = <T extends { id: string }>(xs: readonly T[]) => [...xs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    ...s,
    tasks: byId(s.tasks),
    blocks: byId(s.blocks),
    notes: byId(s.notes),
    recovery: byId(s.recovery),
    breaks: byId(s.breaks),
    capacity: byId(s.capacity),
    gapSignals: s.gapSignals
      .map(({ seq: _seq, ...rest }) => rest)
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  };
}
