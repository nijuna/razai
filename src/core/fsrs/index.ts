/**
 * FSRS adapter (design §5.7, D2). Wraps `ts-fsrs` behind Razai's own types so
 * the rest of the app never depends on the library's shapes. Fuzz is disabled
 * so scheduling is deterministic.
 */
import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card as FsrsCard, type Grade } from 'ts-fsrs';
import type { Card, DayKey, FsrsState, ID, ISO, ReviewRating, Task } from '../types';
import { addDays, startOfDayMs, toDayKey, toMs } from '../time';

const scheduler = fsrs(generatorParameters({ enable_fuzz: false }));

const toLib = (s: FsrsState): FsrsCard => ({
  due: new Date(s.due),
  stability: s.stability,
  difficulty: s.difficulty,
  elapsed_days: s.elapsedDays,
  scheduled_days: s.scheduledDays,
  learning_steps: s.learningSteps,
  reps: s.reps,
  lapses: s.lapses,
  state: s.state as State,
  ...(s.lastReview ? { last_review: new Date(s.lastReview) } : {}),
});

const fromLib = (c: FsrsCard): FsrsState => ({
  due: c.due.toISOString(),
  stability: c.stability,
  difficulty: c.difficulty,
  elapsedDays: c.elapsed_days,
  scheduledDays: c.scheduled_days,
  learningSteps: c.learning_steps,
  reps: c.reps,
  lapses: c.lapses,
  state: c.state as FsrsState['state'],
  ...(c.last_review ? { lastReview: c.last_review.toISOString() } : {}),
});

export const RATING_LABEL: Record<ReviewRating, string> = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' };

export function newCardState(now: ISO): FsrsState {
  return fromLib(createEmptyCard(new Date(now)));
}

export interface ReviewLogData {
  rating: ReviewRating;
  reviewedAt: ISO;
  previousDue: ISO;
  scheduledDays: number;
}

export function review(state: FsrsState, rating: ReviewRating, now: ISO): { state: FsrsState; log: ReviewLogData } {
  const r = scheduler.next(toLib(state), new Date(now), rating as Grade);
  return {
    state: fromLib(r.card),
    log: { rating, reviewedAt: now, previousDue: state.due, scheduledDays: r.card.scheduled_days },
  };
}

/** Next due date for each rating, for the "Again / Hard / Good / Easy" buttons. */
export function previewIntervals(state: FsrsState, now: ISO): Record<ReviewRating, ISO> {
  const p = scheduler.repeat(toLib(state), new Date(now));
  return {
    1: p[Rating.Again].card.due.toISOString(),
    2: p[Rating.Hard].card.due.toISOString(),
    3: p[Rating.Good].card.due.toISOString(),
    4: p[Rating.Easy].card.due.toISOString(),
  };
}

export function isDue(card: Pick<Card, 'fsrs'>, now: ISO): boolean {
  return toMs(card.fsrs.due) <= toMs(now);
}

/** Due cards, most overdue first (ties by ID). */
export function dueCards<C extends Pick<Card, 'id' | 'fsrs'>>(cards: readonly C[], now: ISO): C[] {
  return cards.filter((c) => isDue(c, now)).sort((a, b) => toMs(a.fsrs.due) - toMs(b.fsrs.due) || (a.id < b.id ? -1 : 1));
}

/** Compact interval label: "10m", "1d", "3w", "4mo". */
export function formatInterval(fromIso: ISO, toIso: ISO): string {
  const min = Math.max(1, Math.round((toMs(toIso) - toMs(fromIso)) / 60_000));
  if (min < 60) return `${min}m`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(h / 24);
  if (d < 14) return `${d}d`;
  if (d < 60) return `${Math.round(d / 7)}w`;
  if (d < 365) return `${Math.round(d / 30)}mo`;
  return `${(d / 365).toFixed(1)}y`;
}

export const SECONDS_PER_CARD = 40;
export const REVIEW_LOOKAHEAD_DAYS = 7;

export interface ReviewTaskCard extends Pick<Card, 'id' | 'fsrs'> {
  courseId?: ID;
}

export const reviewTaskId = (courseId: ID | undefined, day: DayKey): string => `fsrs-${courseId ?? 'general'}-${day}`;

/**
 * One review task per (course, day) for cards due within the lookahead window.
 * Overdue cards fall on today. Task IDs are stable per course and day, so the
 * function is idempotent (P-25). Task titles use course IDs; the UI resolves names.
 */
export function toReviewTasks(
  cards: readonly ReviewTaskCard[],
  now: ISO,
  timeZone: string,
  opts: { secondsPerCard?: number; lookaheadDays?: number } = {},
): Task[] {
  const secondsPerCard = opts.secondsPerCard ?? SECONDS_PER_CARD;
  const lookahead = opts.lookaheadDays ?? REVIEW_LOOKAHEAD_DAYS;
  const today = toDayKey(now, timeZone);
  const last = addDays(today, lookahead - 1);
  const groups = new Map<string, { courseId?: ID; day: DayKey; count: number }>();
  for (const c of cards) {
    let day = toDayKey(c.fsrs.due, timeZone);
    if (day < today) day = today;
    if (day > last) continue;
    const id = reviewTaskId(c.courseId, day);
    const g = groups.get(id) ?? { ...(c.courseId ? { courseId: c.courseId } : {}), day, count: 0 };
    g.count++;
    groups.set(id, g);
  }
  return [...groups.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([id, g]) => ({
      id,
      ...(g.courseId ? { courseId: g.courseId } : {}),
      // A stable title, so a review session only changes a task when its duration changes.
      title: 'Flashcard review',
      durationMin: Math.max(5, Math.ceil((g.count * secondsPerCard) / 60 / 5) * 5),
      weight: 1 as const,
      deadline: new Date(startOfDayMs(addDays(g.day, 1), timeZone)).toISOString(),
      earliestStart: new Date(startOfDayMs(g.day, timeZone)).toISOString(),
      splittable: true,
      status: 'todo' as const,
      source: 'fsrs' as const,
      createdAt: now,
      updatedAt: now,
    }));
}
