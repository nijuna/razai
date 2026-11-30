import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { letterFor, projectGrade } from './index';
import type { Assessment, GradeBand } from '../types';

const T = '2026-01-01T00:00:00.000Z';
const SCALE: GradeBand[] = [
  { letter: 'A', minPct: 90 },
  { letter: 'B', minPct: 80 },
  { letter: 'C', minPct: 70 },
  { letter: 'D', minPct: 60 },
  { letter: 'F', minPct: 0 },
];

const mk = (id: string, weightPct: number, extra: Partial<Assessment> = {}): Assessment => ({
  id,
  courseId: 'c1',
  title: id,
  category: extra.category ?? id,
  weightPct,
  topicIds: [],
  createdAt: T,
  updatedAt: T,
  ...extra,
});

/** Arbitrary assessment list whose weights are positive. Scores optional. */
const arbAssessments = fc
  .array(
    fc.record({
      weight: fc.integer({ min: 1, max: 40 }),
      score: fc.option(fc.integer({ min: 0, max: 100 }), { nil: undefined }),
    }),
    { minLength: 1, maxLength: 10 },
  )
  .map((rows) => rows.map((r, i) => mk(`a${i}`, r.weight, r.score === undefined ? {} : { scorePct: r.score })));

describe('core/grade projectGrade', () => {
  it('P-01: equal scores everywhere give that score as current and projected', () => {
    fc.assert(
      fc.property(arbAssessments, fc.integer({ min: 0, max: 100 }), (items, x) => {
        const all = items.map((a) => ({ ...a, scorePct: x }));
        const r = projectGrade(all, SCALE);
        expect(r.currentPct).toBeCloseTo(x, 6);
        expect(r.projectedPct).toBeCloseTo(x, 6);
      }),
    );
  });

  it('P-02: raising a single score never lowers the projection', () => {
    fc.assert(
      fc.property(arbAssessments, fc.nat(), fc.integer({ min: 1, max: 50 }), (items, pick, bump) => {
        const graded = items.filter((a) => a.scorePct !== undefined);
        fc.pre(graded.length > 0);
        const target = graded[pick % graded.length]!;
        const before = projectGrade(items, SCALE).projectedPct!;
        const raised = items.map((a) => (a.id === target.id ? { ...a, scorePct: Math.min(100, a.scorePct! + bump) } : a));
        const after = projectGrade(raised, SCALE).projectedPct!;
        expect(after).toBeGreaterThanOrEqual(before - 1e-9);
      }),
    );
  });

  it('P-03: scoring exactly the required average on open items reaches the target', () => {
    fc.assert(
      fc.property(arbAssessments, fc.integer({ min: 40, max: 95 }), (items, target) => {
        const r = projectGrade(items, SCALE, { targetPct: target });
        fc.pre(r.requiredOnRemainingPct !== undefined);
        const filled = items.map((a) => (a.scorePct === undefined ? { ...a, scorePct: r.requiredOnRemainingPct! } : a));
        expect(projectGrade(filled, SCALE).projectedPct!).toBeCloseTo(target, 6);
      }),
    );
  });

  it('P-04: an empty list returns nulls without throwing', () => {
    const r = projectGrade([], SCALE, { targetPct: 80 });
    expect(r.currentPct).toBeNull();
    expect(r.projectedPct).toBeNull();
    expect(r.letter).toBeNull();
    expect(r.warnings).toEqual([]);
  });

  it('computes current, projected, and the letter for a typical course', () => {
    const r = projectGrade(
      [mk('hw', 20, { scorePct: 95 }), mk('mid', 30, { scorePct: 78 }), mk('final', 50)],
      SCALE,
      { targetPct: 85 },
    );
    expect(r.currentPct).toBeCloseTo((20 * 95 + 30 * 78) / 50, 6); // 84.8
    expect(r.projectedPct).toBeCloseTo(84.8, 6);
    expect(r.letter).toBe('B');
    expect(r.requiredOnRemainingPct).toBeCloseTo((85 * 100 - 20 * 95 - 30 * 78) / 50, 6); // 85.2
    expect(r.feasible).toBe(true);
    expect(r.secured).toBe(false);
  });

  it('uses what-if values before falling back to the current average', () => {
    const r = projectGrade([mk('hw', 50, { scorePct: 80 }), mk('final', 50, { whatIfPct: 100 })], SCALE);
    expect(r.projectedPct).toBeCloseTo(90, 6);
    expect(r.remainingWeight).toBe(0);
  });

  it('reports an infeasible target', () => {
    const r = projectGrade([mk('mid', 60, { scorePct: 50 }), mk('final', 40)], SCALE, { targetPct: 90 });
    expect(r.requiredOnRemainingPct).toBeCloseTo(150, 6);
    expect(r.feasible).toBe(false);
  });

  it('reports a secured target', () => {
    const r = projectGrade([mk('mid', 90, { scorePct: 100 }), mk('final', 10)], SCALE, { targetPct: 80 });
    expect(r.secured).toBe(true);
    expect(r.feasible).toBe(true);
  });

  it('warns and normalises when weights do not sum to 100', () => {
    const r = projectGrade([mk('a', 30, { scorePct: 80 }), mk('b', 30, { scorePct: 60 })], SCALE);
    expect(r.warnings).toContainEqual({ code: 'WEIGHTS_NOT_100', totalWeight: 60 });
    expect(r.currentPct).toBeCloseTo(70, 6);
  });

  it('drops the lowest item in a category and redistributes its weight', () => {
    const quizzes = [40, 90, 100].map((s, i) =>
      mk(`q${i}`, 10, { category: 'quiz', scorePct: s, dropLowestInCategory: 1 }),
    );
    const r = projectGrade([...quizzes, mk('final', 70, { scorePct: 80 })], SCALE);
    expect(r.droppedIds).toEqual(['q0']);
    // Quiz category keeps its 30% share: (90 + 100) / 2 = 95.
    expect(r.currentPct).toBeCloseTo(0.3 * 95 + 0.7 * 80, 6);
    expect(r.warnings).toEqual([]);
  });

  it('flags negative scores', () => {
    const r = projectGrade([mk('a', 100, { scorePct: -5 })], SCALE);
    expect(r.warnings).toContainEqual({ code: 'SCORE_OUT_OF_RANGE', assessmentId: 'a' });
  });

  it('maps percentages to letters at band boundaries', () => {
    expect(letterFor(90, SCALE)).toBe('A');
    expect(letterFor(89.99, SCALE)).toBe('B');
    expect(letterFor(0, SCALE)).toBe('F');
    expect(letterFor(null, SCALE)).toBeNull();
  });
});
