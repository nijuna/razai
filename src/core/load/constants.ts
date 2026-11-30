/** Cognitive Load Index constants (design §5.2). */
import type { CognitiveWeight } from '../types';

/** Effort multiplier per hour of study, by cognitive weight. */
export const WEIGHT_MULTIPLIER: Record<CognitiveWeight, number> = { 1: 1.0, 2: 1.5, 3: 2.0 };
/** Weight used for study blocks that are not linked to a task. */
export const DEFAULT_STUDY_WEIGHT: CognitiveWeight = 2;
export const CLASS_MULTIPLIER = 1.0;
export const EXAM_MULTIPLIER = 2.5;
/** Hour-equivalents contributed by a 100%-weight assessment due tomorrow-ish. */
export const PRESSURE_HOURS = 3;
export const PRESSURE_WINDOW_DAYS = 7;
/** Courses on one day before switching costs apply. */
export const SWITCHING_FREE_COURSES = 2;
export const SWITCHING_COST_PER_COURSE = 0.25;

export const BAND_THRESHOLDS = { light: 0.5, balanced: 0.85, high: 1.1 } as const;
export const DEFAULT_CAPACITY_MIN = 360;
