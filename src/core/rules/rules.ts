/**
 * Cross-module rules (design §5.12, requirements V3.2, V3.4). Each rule is a
 * pure function of an event and a snapshot. The cascade engine applies rule
 * outputs in a fixed order, de-duplicates them by key, and stops at depth 3.
 */
import type { ActivityModule, Block, CapacityAdjustment, ConceptGapSignal, DayKey, ID, Task } from '../types';
import { computeDailyLoad, type DailyLoad } from '../load';
import { DEFAULT_LIVE_MATCH_MIN, LIVE_MATCH_BUFFER_MIN, breakUnlocks, effectiveCapacityMin, isLiveMatch, planLeisure } from '../leisure';
import { rebalance, type RebalanceResult } from '../planner';
import { missesToGapSignals } from '../recall';
import { toReviewTasks } from '../fsrs';
import { MINUTE_MS, addDays, dayRange, diffDays, formatDayLabel, formatDuration, formatInstantLabel, toDayKey, toISO, toMs } from '../time';
import { applyEffects, followOnEvents, undoFor, type DomainEvent, type DomainEventType, type Effect, type Snapshot } from './effects';

export interface RuleOutput {
  rule: string;
  module: ActivityModule;
  summary: string;
  effects: Effect[];
  /** Idempotency key. */
  key: string;
  /** Persistent keys are never re-applied once logged, even after Undo. */
  persistent: boolean;
}

export interface Rule {
  id: string;
  module: ActivityModule;
  on: readonly DomainEventType[];
  run(event: DomainEvent, s: Snapshot): RuleOutput[];
}

export const REBALANCE_HORIZON_DAYS = 14;
export const LAPSE_SIGNAL_STRENGTH = 0.5;
export const OVERCONFIDENCE_SIGNAL_STRENGTH = 1.5;
export const OVERCONFIDENCE_THRESHOLD = 4;

// ---------- Helpers shared with the data layer ----------

/** Daily loads using weekday capacity minus capacity adjustments. */
export function loadsFor(s: Snapshot, days: readonly DayKey[], blocks: readonly Block[] = s.blocks): DailyLoad[] {
  const tasks = new Map(s.tasks.map((t) => [t.id, t]));
  return days.map((day) =>
    computeDailyLoad({ day, blocks, tasks, assessments: s.assessments, capacityMin: effectiveCapacityMin(day, s.settings.capacityMinByWeekday, s.capacity), timeZone: s.timeZone }),
  );
}

export function capacityMap(s: Snapshot, first: DayKey, count: number): Record<DayKey, number> {
  return Object.fromEntries(dayRange(first, count).map((d) => [d, effectiveCapacityMin(d, s.settings.capacityMinByWeekday, s.capacity)]));
}

export function runRebalance(s: Snapshot): RebalanceResult {
  const today = toDayKey(s.now, s.timeZone);
  return rebalance({
    now: s.now,
    timeZone: s.timeZone,
    horizonDays: REBALANCE_HORIZON_DAYS,
    tasks: s.tasks,
    blocks: s.blocks,
    assessments: s.assessments,
    capacityMinByDay: capacityMap(s, today, REBALANCE_HORIZON_DAYS),
    workingHours: s.settings.workingHours,
    interleave: s.settings.interleave,
  });
}

/** The effects that persist a rebalance proposal's diff. */
export function effectsFromRebalance(result: RebalanceResult): Effect[] {
  const after = new Map(result.blocks.map((b) => [b.id, b]));
  const effects: Effect[] = [];
  const removed = result.diff.filter((d) => d.kind === 'removed').map((d) => d.blockId);
  if (removed.length) effects.push({ kind: 'deleteBlocks', ids: removed });
  for (const d of result.diff) if (d.kind === 'moved' && d.to) effects.push({ kind: 'moveBlock', blockId: d.blockId, to: d.to });
  const added = result.diff.filter((d) => d.kind === 'added').map((d) => after.get(d.blockId)).filter((b): b is Block => !!b);
  if (added.length) effects.push({ kind: 'putBlocks', blocks: added });
  return effects;
}

const blockTitle = (s: Snapshot, b: Block): string => {
  const item = b.recoveryItemId ? s.recovery.find((r) => r.id === b.recoveryItemId) : undefined;
  return b.title ?? item?.title ?? 'Block';
};
const topicTitles = (s: Snapshot, ids: Iterable<ID>): string => {
  const names = [...new Set(ids)].map((id) => s.topics.find((t) => t.id === id)?.title ?? id);
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------- Rules ----------

const deferOnOverload: Rule = {
  id: 'leisure.deferOnOverload',
  module: 'leisure',
  on: ['BlocksChanged'],
  run(e, s) {
    if (e.type !== 'BlocksChanged') return [];
    const today = toDayKey(s.now, s.timeZone);
    const eventDays = e.days.filter((d) => diffDays(today, d) >= 0);
    if (eventDays.length === 0) return [];
    const last = addDays([...eventDays].sort().at(-1)!, 14);
    const days = dayRange(today, diffDays(today, last) + 1);
    const plan = planLeisure({ days: loadsFor(s, days), blocks: s.blocks, items: s.recovery, now: s.now, timeZone: s.timeZone, onlyDays: eventDays });
    const outputs: RuleOutput[] = plan.moves.map((m) => {
      const b = s.blocks.find((x) => x.id === m.blockId)!;
      return {
        rule: this.id,
        module: this.module,
        key: `${this.id}:${m.blockId}:${m.from.start}`,
        persistent: true,
        effects: [{ kind: 'moveBlock', blockId: m.blockId, to: m.to }],
        summary: `Deferred “${blockTitle(s, b)}” from ${formatInstantLabel(m.from.start, s.timeZone)} to ${formatInstantLabel(m.to.start, s.timeZone)} because ${formatDayLabel(m.fromDay)} is ${m.reason}.`,
      };
    });
    for (const u of plan.unplaced) {
      const b = s.blocks.find((x) => x.id === u.blockId)!;
      outputs.push({
        rule: this.id,
        module: this.module,
        key: `${this.id}:unplaced:${u.blockId}:${b.start}`,
        persistent: true,
        effects: [{ kind: 'notify', text: 'NO_RECOVERY_SLOT' }],
        summary: `No recovery slot within 14 days for “${blockTitle(s, b)}” on ${formatDayLabel(u.day)}. The block was kept.`,
      });
    }
    return outputs;
  },
};

const protectLiveMatch: Rule = {
  id: 'leisure.protectLiveMatch',
  module: 'leisure',
  on: ['RecoveryPinned'],
  run(e, s) {
    if (e.type !== 'RecoveryPinned') return [];
    const item = s.recovery.find((r) => r.id === e.itemId);
    if (!item || !item.pinned || !isLiveMatch(item)) return [];
    const liveAt = item.liveAt!;
    const duration = item.durationMin ?? DEFAULT_LIVE_MATCH_MIN;
    const existing = s.blocks.find((b) => b.kind === 'leisure' && b.recoveryItemId === item.id);
    const block: Block = existing
      ? { ...existing, pinned: true }
      : {
          id: `b-live-${item.id}`,
          kind: 'leisure',
          title: item.title,
          start: liveAt,
          end: toISO(toMs(liveAt) + duration * MINUTE_MS),
          recoveryItemId: item.id,
          pinned: true,
          origin: 'rule',
          createdAt: s.now,
          updatedAt: s.now,
        };
    const day = toDayKey(block.start, s.timeZone);
    const minutes = Math.round((toMs(block.end) - toMs(block.start)) / MINUTE_MS) + LIVE_MATCH_BUFFER_MIN;
    const adjustment: CapacityAdjustment = { id: `cap-live-${item.id}`, day, minutes, reason: `Live match: ${item.title}` };
    const effects: Effect[] = [{ kind: 'putBlocks', blocks: [block] }, { kind: 'reduceCapacity', adjustment }];
    const after = applyEffects(s, effects);
    // Front-load study when the reduced day is no longer comfortable.
    const band = loadsFor(after, [day])[0]!.band;
    let moved = 0;
    if (band === 'HIGH' || band === 'OVERLOAD') {
      const extra = effectsFromRebalance(runRebalance(after));
      moved = extra.filter((x) => x.kind !== 'deleteBlocks').length;
      effects.push(...extra);
    }
    return [
      {
        rule: this.id,
        module: this.module,
        key: `${this.id}:${item.id}:${liveAt}:${item.updatedAt}`,
        persistent: true,
        effects,
        summary:
          `Protected the live match “${item.title}” on ${formatInstantLabel(block.start, s.timeZone)}. ` +
          `${formatDayLabel(day)} capacity reduced by ${formatDuration(minutes)}` +
          (moved > 0 ? `; study rebalanced onto other days (${plural(moved, 'change')}).` : '.'),
      },
    ];
  },
};

const unlockBreak: Rule = {
  id: 'focus.unlockBreak',
  module: 'planner',
  on: ['FocusSessionCompleted'],
  run(e, s) {
    if (e.type !== 'FocusSessionCompleted') return [];
    const session = s.focusSessions.find((f) => f.id === e.sessionId);
    if (!session?.completed) return [];
    const day = toDayKey(session.endedAt ?? session.startedAt, s.timeZone);
    return breakUnlocks(s.focusSessions, day, s.timeZone)
      .breaks.filter((b) => !s.breaks.some((x) => x.id === `break-${day}-${b.index}`))
      .map((b) => ({
        rule: this.id,
        module: this.module,
        key: `${this.id}:${day}:${b.index}`,
        persistent: true,
        effects: [{ kind: 'grantBreak', break: { id: `break-${day}-${b.index}`, day, minutes: b.minutes, grantedAt: s.now, sessionIds: b.sessionIds } }],
        summary: `Two focus sessions completed: a ${b.minutes}-minute Recovery Break is unlocked for ${formatDayLabel(day)}.`,
      }));
  },
};

const blurtToGaps: Rule = {
  id: 'recall.blurtToGaps',
  module: 'notebook',
  on: ['BlurtScored'],
  run(e, s) {
    if (e.type !== 'BlurtScored') return [];
    const attempt = s.blurts.find((b) => b.id === e.attemptId);
    if (!attempt) return [];
    const courseIds = new Set(e.courseId ? [e.courseId] : attempt.topicIds.map((id) => s.topics.find((t) => t.id === id)?.courseId).filter(Boolean));
    const topics = courseIds.size ? s.topics.filter((t) => courseIds.has(t.courseId)) : s.topics;
    const signals = missesToGapSignals(e.missed, topics, attempt.at);
    if (signals.length === 0) return [];
    const key = `${this.id}:${attempt.id}`;
    return [
      {
        rule: this.id,
        module: this.module,
        key,
        persistent: true,
        effects: [{ kind: 'addGapSignals', sourceKey: key, signals }],
        summary: `Blurting missed ${plural(e.missed.length, 'key term')}. Concept Gap signals updated for ${topicTitles(s, signals.map((g) => g.topicId))}.`,
      },
    ];
  },
};

const lapseToGaps: Rule = {
  id: 'recall.lapseToGaps',
  module: 'notebook',
  on: ['CardsReviewed'],
  run(e, s) {
    if (e.type !== 'CardsReviewed') return [];
    const lapses = e.reviews.filter((r) => r.rating === 1);
    const signals: Omit<ConceptGapSignal, 'seq' | 'sourceKey'>[] = [];
    for (const r of lapses) {
      const card = s.cards.find((c) => c.id === r.cardId);
      for (const topicId of card?.topicIds ?? []) signals.push({ topicId, kind: 'card_lapse', strength: LAPSE_SIGNAL_STRENGTH, at: s.now });
    }
    if (signals.length === 0) return [];
    const key = `${this.id}:${lapses.map((l) => l.reviewId).join(',')}`;
    return [
      {
        rule: this.id,
        module: this.module,
        key,
        persistent: true,
        effects: [{ kind: 'addGapSignals', sourceKey: key, signals }],
        summary: `${plural(lapses.length, 'flashcard')} rated Again. Concept Gap signals added for ${topicTitles(s, signals.map((g) => g.topicId))}.`,
      },
    ];
  },
};

const cardsToPlanner: Rule = {
  id: 'notes.cardsToPlanner',
  module: 'planner',
  on: ['NoteSaved', 'CardsReviewed', 'CardsSynced'],
  run(_e, s) {
    const courseOf = new Map(s.notes.map((n) => [n.id, n.courseId]));
    const desired = toReviewTasks(
      s.cards.map((c) => ({ id: c.id, fsrs: c.fsrs, ...(courseOf.get(c.noteId) ? { courseId: courseOf.get(c.noteId)! } : {}) })),
      s.now,
      s.timeZone,
    );
    const existing = new Map(s.tasks.filter((t) => t.source === 'fsrs').map((t) => [t.id, t]));
    const desiredIds = new Set(desired.map((t) => t.id));
    const upserts: Task[] = [];
    let added = 0;
    for (const t of desired) {
      const old = existing.get(t.id);
      if (old?.status === 'done') continue;
      if (!old) {
        upserts.push(t);
        added++;
      } else if (old.durationMin !== t.durationMin || old.deadline !== t.deadline) {
        upserts.push({ ...old, durationMin: t.durationMin, deadline: t.deadline, earliestStart: t.earliestStart, updatedAt: s.now });
      }
    }
    const stale = [...existing.values()].filter((t) => t.status === 'todo' && !desiredIds.has(t.id)).map((t) => t.id);
    const effects: Effect[] = [];
    if (stale.length) {
      const staleSet = new Set(stale);
      const blocks = s.blocks.filter((b) => b.taskId && staleSet.has(b.taskId) && !b.pinned).map((b) => b.id);
      if (blocks.length) effects.push({ kind: 'deleteBlocks', ids: blocks });
      effects.push({ kind: 'deleteTasks', ids: stale });
    }
    if (upserts.length) effects.push({ kind: 'upsertTasks', tasks: upserts });
    if (effects.length === 0) return [];
    const due = s.cards.filter((c) => toMs(c.fsrs.due) <= toMs(s.now)).length;
    const parts = [added && `${added} added`, upserts.length - added && `${upserts.length - added} resized`, stale.length && `${stale.length} removed`].filter(Boolean);
    return [
      {
        rule: this.id,
        module: this.module,
        key: `${this.id}:${JSON.stringify([upserts.map((t) => [t.id, t.durationMin]), stale])}`,
        persistent: false,
        effects,
        summary: `Flashcard review tasks updated for the Planner (${parts.join(', ')}); ${plural(due, 'card')} due now.`,
      },
    ];
  },
};

const calibrationToGaps: Rule = {
  id: 'assistant.calibrationToGaps',
  module: 'assistant',
  on: ['ConfidenceRecorded'],
  run(e, s) {
    if (e.type !== 'ConfidenceRecorded') return [];
    const turn = s.assistant.find((t) => t.id === e.turnId);
    if (!turn || turn.correct !== false || (turn.confidence ?? 0) < OVERCONFIDENCE_THRESHOLD || turn.topicIds.length === 0) return [];
    const key = `${this.id}:${turn.id}`;
    return [
      {
        rule: this.id,
        module: this.module,
        key,
        persistent: true,
        effects: [{ kind: 'addGapSignals', sourceKey: key, signals: turn.topicIds.map((topicId) => ({ topicId, kind: 'low_confidence' as const, strength: OVERCONFIDENCE_SIGNAL_STRENGTH, at: s.now })) }],
        summary: `Confidence ${turn.confidence}/5 with an incorrect answer. Concept Gap signal added for ${topicTitles(s, turn.topicIds)}.`,
      },
    ];
  },
};

/** Fixed evaluation order. */
export const RULES: readonly Rule[] = [protectLiveMatch, deferOnOverload, unlockBreak, blurtToGaps, lapseToGaps, cardsToPlanner, calibrationToGaps];

// ---------- Cascade engine ----------

export const MAX_CASCADE_DEPTH = 3;

export interface AppliedOutput extends RuleOutput {
  cause: DomainEventType;
  depth: number;
  undo: Effect[];
}

export interface StepResult {
  outputs: AppliedOutput[];
  snapshot: Snapshot;
  followOn: DomainEvent[];
}

/** Merge BlocksChanged events and drop exact duplicates. */
export function mergeEvents(events: readonly DomainEvent[]): DomainEvent[] {
  const days = new Set<DayKey>();
  const rest = new Map<string, DomainEvent>();
  for (const e of events) {
    if (e.type === 'BlocksChanged') e.days.forEach((d) => days.add(d));
    else rest.set(JSON.stringify(e), e);
  }
  return [...(days.size ? [{ type: 'BlocksChanged' as const, days: [...days].sort() }] : []), ...rest.values()];
}

/**
 * Run one cascade step. Outputs whose key was applied earlier in this cascade,
 * or whose persistent key is already logged, are dropped (P-42).
 */
export function runStep(
  s: Snapshot,
  events: readonly DomainEvent[],
  depth: number,
  ctx: { appliedKeys: Set<string>; loggedKeys: ReadonlySet<string>; rules?: readonly Rule[] },
): StepResult {
  let cur = s;
  const outputs: AppliedOutput[] = [];
  const followOn: DomainEvent[] = [];
  for (const e of events) {
    for (const rule of ctx.rules ?? RULES) {
      if (!rule.on.includes(e.type)) continue;
      for (const o of rule.run(e, cur)) {
        if (ctx.appliedKeys.has(o.key) || (o.persistent && ctx.loggedKeys.has(o.key))) continue;
        ctx.appliedKeys.add(o.key);
        const undo = undoFor(cur, o.effects);
        followOn.push(...followOnEvents(cur, o.effects));
        cur = applyEffects(cur, o.effects);
        outputs.push({ ...o, cause: e.type, depth, undo });
      }
    }
  }
  return { outputs, snapshot: cur, followOn: mergeEvents(followOn) };
}

export interface CascadeResult {
  steps: AppliedOutput[][];
  snapshot: Snapshot;
  /** True when work was still pending at the depth limit and was not applied. */
  limited: boolean;
}

/** Pure cascade over an in-memory snapshot (the data dispatcher persists each step). */
export function cascade(s: Snapshot, events: readonly DomainEvent[], opts: { loggedKeys?: ReadonlySet<string>; maxDepth?: number; rules?: readonly Rule[] } = {}): CascadeResult {
  const maxDepth = opts.maxDepth ?? MAX_CASCADE_DEPTH;
  const ctx = { appliedKeys: new Set<string>(), loggedKeys: opts.loggedKeys ?? new Set<string>(), ...(opts.rules ? { rules: opts.rules } : {}) };
  let cur = s;
  let pending = mergeEvents(events);
  const steps: AppliedOutput[][] = [];
  for (let depth = 0; depth < maxDepth && pending.length; depth++) {
    const r = runStep(cur, pending, depth, ctx);
    if (r.outputs.length) steps.push(r.outputs);
    cur = r.snapshot;
    pending = r.followOn;
  }
  const limited = pending.length > 0 && runStep(cur, pending, maxDepth, { ...ctx, appliedKeys: new Set(ctx.appliedKeys) }).outputs.length > 0;
  return { steps, snapshot: cur, limited };
}
