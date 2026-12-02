import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { ReviewRating } from '../types';
import { dueCards, formatInterval, newCardState, previewIntervals, review, toReviewTasks } from './index';

const NOW = '2026-10-26T09:00:00.000Z';
const ms = (iso: string) => Date.parse(iso);

describe('core/fsrs adapter', () => {
  it('creates a new card due immediately', () => {
    const s = newCardState(NOW);
    expect(s.state).toBe(0);
    expect(s.due).toBe(NOW);
    expect(dueCards([{ id: 'a', fsrs: s }], NOW)).toHaveLength(1);
  });

  it('P-23: Again schedules earlier than Good from the same state', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom<ReviewRating>(1, 2, 3, 4), { maxLength: 6 }), (history) => {
        let s = newCardState(NOW);
        let t = ms(NOW);
        for (const r of history) {
          s = review(s, r, new Date(t).toISOString()).state;
          t = Math.max(t + 60_000, ms(s.due));
        }
        const at = new Date(t).toISOString();
        expect(ms(review(s, 1, at).state.due)).toBeLessThan(ms(review(s, 3, at).state.due));
      }),
    );
  });

  it('P-24: intervals are non-decreasing across consecutive Good reviews', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 10 }), fc.integer({ min: 0, max: 72 }), (n, lateHours) => {
        let s = newCardState(NOW);
        let t = ms(NOW);
        let prevInterval = 0;
        for (let i = 0; i < n; i++) {
          const at = new Date(t).toISOString();
          s = review(s, 3, at).state;
          const interval = ms(s.due) - t;
          expect(interval).toBeGreaterThanOrEqual(prevInterval);
          prevInterval = interval;
          t = ms(s.due) + lateHours * 3_600_000;
        }
      }),
    );
  });

  it('previews all four outcomes in increasing order', () => {
    const p = previewIntervals(newCardState(NOW), NOW);
    expect(ms(p[1])).toBeLessThanOrEqual(ms(p[2]));
    expect(ms(p[2])).toBeLessThanOrEqual(ms(p[3]));
    expect(ms(p[3])).toBeLessThan(ms(p[4]));
  });

  it('is deterministic (fuzz disabled)', () => {
    const a = review(review(newCardState(NOW), 3, NOW).state, 3, '2026-10-27T09:00:00.000Z');
    const b = review(review(newCardState(NOW), 3, NOW).state, 3, '2026-10-27T09:00:00.000Z');
    expect(a).toEqual(b);
  });

  it('formats intervals', () => {
    expect(formatInterval(NOW, '2026-10-26T09:10:00.000Z')).toBe('10m');
    expect(formatInterval(NOW, '2026-10-29T09:00:00.000Z')).toBe('3d');
    expect(formatInterval(NOW, '2026-12-26T09:00:00.000Z')).toBe('2mo');
  });
});

describe('core/fsrs toReviewTasks', () => {
  const TZ = 'Asia/Karachi';
  const card = (id: string, due: string, courseId?: string) => ({ id, courseId, fsrs: { ...newCardState(NOW), due } });
  const cards = [
    card('a', '2026-10-20T09:00:00.000Z', 'c1'), // overdue → today
    card('b', '2026-10-26T10:00:00.000Z', 'c1'),
    card('c', '2026-10-28T10:00:00.000Z', 'c1'),
    card('d', '2026-10-26T10:00:00.000Z'),
    card('e', '2026-12-01T10:00:00.000Z', 'c1'), // beyond lookahead
  ];

  it('groups cards by course and due day with stable IDs', () => {
    const tasks = toReviewTasks(cards, NOW, TZ);
    expect(tasks.map((t) => [t.id, t.title, t.durationMin])).toEqual([
      ['fsrs-c1-2026-10-26', 'Flashcard review', 5],
      ['fsrs-c1-2026-10-28', 'Flashcard review', 5],
      ['fsrs-general-2026-10-26', 'Flashcard review', 5],
    ]);
    const t = tasks[0]!;
    expect(t).toMatchObject({ courseId: 'c1', weight: 1, source: 'fsrs', status: 'todo', splittable: true });
    expect(t.deadline).toBe('2026-10-26T19:00:00.000Z'); // midnight PKT
  });

  it('sizes tasks at 40 seconds per card, rounded up to 5 minutes', () => {
    const many = Array.from({ length: 20 }, (_, i) => card(`x${i}`, NOW, 'c2'));
    expect(toReviewTasks(many, NOW, TZ)[0]!.durationMin).toBe(15); // 800 s = 13.3 min → 15
  });

  it('P-25: is idempotent for the same inputs', () => {
    expect(toReviewTasks(cards, NOW, TZ)).toEqual(toReviewTasks(structuredClone(cards), NOW, TZ));
    expect(toReviewTasks([], NOW, TZ)).toEqual([]);
  });
});
