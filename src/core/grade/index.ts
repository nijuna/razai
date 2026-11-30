/**
 * Grade Projection & What-If (design §5.1, requirement V1.2).
 */
import type { Assessment, GradeBand, ID } from '../types';

export type GradeWarning =
  | { code: 'WEIGHTS_NOT_100'; totalWeight: number }
  | { code: 'NO_WEIGHT' }
  | { code: 'SCORE_OUT_OF_RANGE'; assessmentId: ID };

export interface GradeProjection {
  /** Weighted average of graded items, or `null` if nothing is graded. */
  currentPct: number | null;
  /** Projection using scores, then what-if values, then the current average. */
  projectedPct: number | null;
  gradedWeight: number;
  /** Weight of items with neither a score nor a what-if value. */
  remainingWeight: number;
  totalWeight: number;
  letter: string | null;
  /** Average needed on open items to reach `targetPct`. Undefined without a target or open weight. */
  requiredOnRemainingPct?: number;
  /** Target reachable with scores ≤ 100 on open items. Undefined without a target. */
  feasible?: boolean;
  /** Target already guaranteed even with 0 on open items. Undefined without a target. */
  secured?: boolean;
  droppedIds: ID[];
  warnings: GradeWarning[];
}

const EPS = 0.01;

interface WeightedItem {
  a: Assessment;
  w: number;
}

/**
 * Drop the N lowest graded items per category and redistribute their weight
 * across the kept items of the same category, so the category keeps its share.
 */
function applyDrops(assessments: Assessment[]): { kept: WeightedItem[]; droppedIds: ID[] } {
  const byCategory = new Map<string, Assessment[]>();
  for (const a of assessments) {
    const list = byCategory.get(a.category) ?? [];
    list.push(a);
    byCategory.set(a.category, list);
  }
  const kept: WeightedItem[] = [];
  const droppedIds: ID[] = [];
  for (const items of byCategory.values()) {
    const n = Math.max(0, ...items.map((i) => i.dropLowestInCategory ?? 0));
    const graded = items
      .filter((i) => i.scorePct !== undefined)
      .sort((x, y) => (x.scorePct! - y.scorePct!) || x.id.localeCompare(y.id));
    // Never drop every item in a category.
    const dropCount = Math.min(n, Math.max(0, items.length - 1), graded.length);
    const dropped = new Set(graded.slice(0, dropCount).map((i) => i.id));
    const categoryWeight = items.reduce((s, i) => s + i.weightPct, 0);
    const keptItems = items.filter((i) => !dropped.has(i.id));
    const keptWeight = keptItems.reduce((s, i) => s + i.weightPct, 0);
    const scale = keptWeight > 0 ? categoryWeight / keptWeight : 1;
    for (const a of keptItems) kept.push({ a, w: a.weightPct * scale });
    droppedIds.push(...dropped);
  }
  return { kept, droppedIds: droppedIds.sort() };
}

export function letterFor(pct: number | null, scale: GradeBand[]): string | null {
  if (pct === null) return null;
  const sorted = [...scale].sort((a, b) => b.minPct - a.minPct);
  for (const band of sorted) if (pct + 1e-9 >= band.minPct) return band.letter;
  return sorted.at(-1)?.letter ?? null;
}

const weightedMean = (items: { w: number; v: number }[]): number | null => {
  const W = items.reduce((s, i) => s + i.w, 0);
  return W > 0 ? items.reduce((s, i) => s + i.w * i.v, 0) / W : null;
};

export function projectGrade(
  assessments: Assessment[],
  scale: GradeBand[],
  opts: { targetPct?: number } = {},
): GradeProjection {
  const warnings: GradeWarning[] = [];
  for (const a of assessments) {
    for (const v of [a.scorePct, a.whatIfPct]) {
      if (v !== undefined && (!Number.isFinite(v) || v < 0)) {
        warnings.push({ code: 'SCORE_OUT_OF_RANGE', assessmentId: a.id });
        break;
      }
    }
  }
  const valid = assessments.filter((a) => a.weightPct > 0 && Number.isFinite(a.weightPct));
  const { kept, droppedIds } = applyDrops(valid);
  const totalWeight = kept.reduce((s, i) => s + i.w, 0);

  const empty: GradeProjection = {
    currentPct: null,
    projectedPct: null,
    gradedWeight: 0,
    remainingWeight: 0,
    totalWeight: 0,
    letter: null,
    droppedIds,
    warnings,
  };
  if (totalWeight <= 0) {
    if (assessments.length > 0) warnings.push({ code: 'NO_WEIGHT' });
    return empty;
  }
  if (Math.abs(totalWeight - 100) > EPS) warnings.push({ code: 'WEIGHTS_NOT_100', totalWeight });

  const graded = kept.filter((i) => i.a.scorePct !== undefined).map((i) => ({ w: i.w, v: i.a.scorePct! }));
  const assumed = kept
    .filter((i) => i.a.scorePct === undefined && i.a.whatIfPct !== undefined)
    .map((i) => ({ w: i.w, v: i.a.whatIfPct! }));
  const open = kept.filter((i) => i.a.scorePct === undefined && i.a.whatIfPct === undefined);

  const gradedWeight = graded.reduce((s, i) => s + i.w, 0);
  const remainingWeight = open.reduce((s, i) => s + i.w, 0);
  const currentPct = weightedMean(graded);
  const baseline = currentPct ?? weightedMean(assumed);

  let projectedPct: number | null;
  if (remainingWeight > 0 && baseline === null) projectedPct = null;
  else {
    projectedPct = weightedMean([...graded, ...assumed, ...open.map((i) => ({ w: i.w, v: baseline ?? 0 }))]);
  }

  const result: GradeProjection = {
    currentPct,
    projectedPct,
    gradedWeight,
    remainingWeight,
    totalWeight,
    letter: letterFor(projectedPct ?? currentPct, scale),
    droppedIds,
    warnings,
  };

  if (opts.targetPct !== undefined) {
    const known = [...graded, ...assumed].reduce((s, i) => s + i.w * i.v, 0);
    if (remainingWeight > 0) {
      const required = (opts.targetPct * totalWeight - known) / remainingWeight;
      result.requiredOnRemainingPct = required;
      result.feasible = required <= 100 + 1e-9;
      result.secured = required <= 1e-9;
    } else {
      const final = projectedPct ?? currentPct ?? 0;
      result.feasible = final + 1e-9 >= opts.targetPct;
      result.secured = result.feasible;
    }
  }
  return result;
}

/** Default letter scale for new courses. */
export const DEFAULT_GRADE_SCALE: GradeBand[] = [
  { letter: 'A', minPct: 90 },
  { letter: 'A-', minPct: 85 },
  { letter: 'B+', minPct: 80 },
  { letter: 'B', minPct: 75 },
  { letter: 'B-', minPct: 70 },
  { letter: 'C+', minPct: 65 },
  { letter: 'C', minPct: 60 },
  { letter: 'D', minPct: 50 },
  { letter: 'F', minPct: 0 },
];
