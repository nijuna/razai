import { describe, expect, it } from 'vitest';
import { computeDailyLoad } from '@core/load';
import { capacityForDays, rebalance } from '@core/planner';
import { addDays, toDayKey, toMs, weekdayOf } from '@core/time';
import { demoAnchorMonday, generateDemoStudent, type SeedBundle } from './demoStudent';
import { dueCards } from '@core/fsrs';
import { buildConceptGraph, detectConceptGaps } from '@core/graph';

const TZ = 'Asia/Karachi';
// Monday 26 October 2026, 08:00 local.
const NOW = '2026-10-26T03:00:00.000Z';

const dayLoad = (b: SeedBundle, blocks = b.blocks, day = b.overloadedDay) =>
  computeDailyLoad({
    day,
    blocks,
    tasks: new Map(b.tasks.map((t) => [t.id, t])),
    assessments: b.assessments,
    capacityMin: b.settings.capacityMinByWeekday[weekdayOf(day)]!,
    timeZone: TZ,
  });

describe('Demo Student generator', () => {
  it('is deterministic for a fixed now and time zone', () => {
    expect(generateDemoStudent(NOW, TZ)).toEqual(generateDemoStudent(NOW, TZ));
  });

  it('always places the overloaded Thursday at least two days ahead', () => {
    for (let i = 0; i < 14; i++) {
      const today = addDays('2026-10-26', i);
      const now = `${today}T06:00:00.000Z`;
      const anchor = demoAnchorMonday(now, TZ);
      const thursday = addDays(anchor, 3);
      expect(weekdayOf(anchor)).toBe(1);
      const ahead = (toMs(`${thursday}T00:00:00Z`) - toMs(`${today}T00:00:00Z`)) / 86_400_000;
      expect(ahead).toBeGreaterThanOrEqual(2);
      expect(ahead).toBeLessThanOrEqual(8);
    }
  });

  it('has referential integrity across entities', () => {
    const b = generateDemoStudent(NOW, TZ);
    const courseIds = new Set(b.courses.map((c) => c.id));
    const topicIds = new Set(b.topics.map((t) => t.id));
    const taskIds = new Set(b.tasks.map((t) => t.id));
    const recoveryIds = new Set(b.recovery.map((r) => r.id));
    const sourceIds = new Set(b.sources.map((s) => s.id));
    const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
    for (const list of [b.courses, b.topics, b.assessments, b.tasks, b.blocks, b.notes, b.sources, b.recovery]) {
      expect(new Set(ids(list)).size).toBe(list.length);
    }
    for (const t of b.topics) expect(courseIds).toContain(t.courseId);
    for (const a of b.assessments) {
      expect(courseIds).toContain(a.courseId);
      for (const t of a.topicIds) expect(topicIds).toContain(t);
    }
    for (const t of b.tasks) if (t.courseId) expect(courseIds).toContain(t.courseId);
    for (const bl of b.blocks) {
      if (bl.taskId) expect(taskIds).toContain(bl.taskId);
      if (bl.courseId) expect(courseIds).toContain(bl.courseId);
      if (bl.recoveryItemId) expect(recoveryIds).toContain(bl.recoveryItemId);
      expect(toMs(bl.end)).toBeGreaterThan(toMs(bl.start));
    }
    for (const n of b.notes) for (const t of n.topicIds) expect(topicIds).toContain(t);
    for (const s of b.sources) for (const t of s.topicIds) expect(topicIds).toContain(t);
    for (const seg of b.segments) expect(sourceIds).toContain(seg.sourceId);
    for (const bl of b.blurts) expect(sourceIds).toContain(bl.sourceId);
    for (const g of b.gapSignals) expect(topicIds).toContain(g.topicId);
  });

  it('matches the scale described in design §9', () => {
    const b = generateDemoStudent(NOW, TZ);
    expect(b.courses).toHaveLength(4);
    for (const c of b.courses) {
      const n = b.topics.filter((t) => t.courseId === c.id).length;
      expect(n).toBeGreaterThanOrEqual(6);
      expect(n).toBeLessThanOrEqual(8);
    }
    expect(b.assessments.length).toBeGreaterThanOrEqual(12);
    expect(b.tasks.length).toBeGreaterThanOrEqual(20);
    expect(b.notes).toHaveLength(8);
    expect(b.sources.filter((s) => s.kind === 'youtube')).toHaveLength(2);
    expect(b.sources.filter((s) => s.kind === 'pdf')).toHaveLength(1);
    expect(b.sources.filter((s) => s.kind === 'web')).toHaveLength(1);
    expect(b.recovery.some((r) => r.kind === 'sport' && r.pinned && r.liveAt)).toBe(true);
  });

  it('keeps fixed blocks (classes, exams, pinned leisure) free of overlaps', () => {
    const b = generateDemoStudent(NOW, TZ);
    const fixed = b.blocks.filter((x) => x.pinned).sort((x, y) => toMs(x.start) - toMs(y.start));
    for (let i = 1; i < fixed.length; i++) expect(toMs(fixed[i]!.start)).toBeGreaterThanOrEqual(toMs(fixed[i - 1]!.end));
  });

  it('dates history in the past and the overloaded day in the future', () => {
    const b = generateDemoStudent(NOW, TZ);
    for (const f of b.focusSessions) expect(toMs(f.endedAt!)).toBeLessThan(toMs(NOW));
    for (const a of b.assessments.filter((x) => x.scorePct !== undefined)) expect(toMs(a.dueAt!)).toBeLessThan(toMs(NOW));
    expect(toDayKey(NOW, TZ) < b.overloadedDay).toBe(true);
  });

  it('P-07: the anchor Thursday is OVERLOAD before rebalancing and at most HIGH after', () => {
    const b = generateDemoStudent(NOW, TZ);
    expect(dayLoad(b).band).toBe('OVERLOAD');

    const horizon = 14;
    const out = rebalance({
      now: NOW,
      timeZone: TZ,
      horizonDays: horizon,
      tasks: b.tasks,
      blocks: b.blocks,
      assessments: b.assessments,
      capacityMinByDay: capacityForDays(toDayKey(NOW, TZ), horizon, b.settings.capacityMinByWeekday),
      workingHours: b.settings.workingHours,
      interleave: false,
    });
    const after = dayLoad(b, out.blocks);
    expect(['LIGHT', 'BALANCED', 'HIGH']).toContain(after.band);
    // Every task due before or on the overloaded day still gets scheduled.
    const dueByThursday = b.tasks.filter((t) => t.status === 'todo' && t.deadline && toDayKey(t.deadline, TZ) <= b.overloadedDay);
    for (const t of dueByThursday) expect(out.unscheduled.map((u) => u.taskId)).not.toContain(t.id);
  });

  it('P-07 holds for every possible weekday the demo is opened on', () => {
    for (let i = 0; i < 7; i++) {
      const now = `${addDays('2026-10-26', i)}T04:00:00.000Z`; // 09:00 PKT
      const b = generateDemoStudent(now, TZ);
      expect(dayLoad(b).band).toBe('OVERLOAD');
      const out = rebalance({
        now,
        timeZone: TZ,
        horizonDays: 14,
        tasks: b.tasks,
        blocks: b.blocks,
        assessments: b.assessments,
        capacityMinByDay: capacityForDays(toDayKey(now, TZ), 14, b.settings.capacityMinByWeekday),
        workingHours: b.settings.workingHours,
        interleave: true,
      });
      expect(dayLoad(b, out.blocks).band).not.toBe('OVERLOAD');
    }
  });

  it('has at least one flashcard due today, with review history (design §9)', () => {
    const b = generateDemoStudent(NOW, TZ);
    expect(b.cards.length).toBeGreaterThanOrEqual(10);
    expect(dueCards(b.cards, NOW).length).toBeGreaterThanOrEqual(1);
    expect(b.cards.some((c) => c.fsrs.lapses > 0)).toBe(true);
    expect(b.cards.some((c) => Date.parse(c.fsrs.due) > Date.parse(NOW) + 86_400_000)).toBe(true);
    const ids = new Set(b.cards.map((c) => c.id));
    for (const r of b.reviews) expect(ids).toContain(r.cardId);
  });

  it('has at least two Concept Gaps, one with an assessment due within 14 days (design §9)', () => {
    const b = generateDemoStudent(NOW, TZ);
    const graph = buildConceptGraph({ notes: b.notes, sources: b.sources, topics: b.topics });
    const gaps = detectConceptGaps({ topics: b.topics, graph, gapSignals: b.gapSignals, assessments: b.assessments, now: NOW });
    expect(gaps.length).toBeGreaterThanOrEqual(2);
    expect(gaps.some((g) => g.dueSoonAssessmentId)).toBe(true);
    // The two Blurting-driven gaps are present.
    expect(gaps.map((g) => g.topicId)).toEqual(expect.arrayContaining(['t-cs220-pigeonhole', 't-cs201-avl']));
  });
});

