/**
 * Flashcards and reviews (V2.3): sync cards from note text, record FSRS
 * reviews, and keep one Planner review task per course and day.
 */
import type { Card, ID, ISO, Note, ReviewRating, Task } from '@core/types';
import { extractCards } from '@core/notes';
import { newCardState, review, toReviewTasks } from '@core/fsrs';
import type { RazaiDB } from './db';
import { write } from './repositories/base';

/** Add new cards, update edited ones, and delete cards whose text is gone. Review state is preserved by ID. */
export async function syncCardsForNote(db: RazaiDB, note: Pick<Note, 'id' | 'body' | 'topicIds'>, now: ISO): Promise<{ added: number; removed: number }> {
  const extracted = extractCards(note);
  let added = 0;
  let removed = 0;
  await write(db, () =>
    db.transaction('rw', db.cards, async () => {
      const existing = new Map((await db.cards.where('noteId').equals(note.id).toArray()).map((c) => [c.id, c]));
      const keep = new Set<string>();
      const puts: Card[] = [];
      for (const e of extracted) {
        keep.add(e.id);
        const old = existing.get(e.id);
        if (!old) {
          puts.push({ ...e, fsrs: newCardState(now), createdAt: now, updatedAt: now });
          added++;
        } else if (old.front !== e.front || old.back !== e.back || old.topicIds.join() !== e.topicIds.join()) {
          puts.push({ ...old, front: e.front, back: e.back, topicIds: e.topicIds, updatedAt: now });
        }
      }
      const stale = [...existing.keys()].filter((id) => !keep.has(id));
      removed = stale.length;
      await db.cards.bulkDelete(stale);
      await db.cards.bulkPut(puts);
    }),
  );
  return { added, removed };
}

export async function syncAllCards(db: RazaiDB, now: ISO): Promise<void> {
  for (const n of await db.notes.toArray()) await syncCardsForNote(db, n, now);
}

export async function recordReview(db: RazaiDB, cardId: string, rating: ReviewRating, now: ISO): Promise<Card | undefined> {
  return write(db, () =>
    db.transaction('rw', [db.cards, db.reviews], async () => {
      const card = await db.cards.get(cardId);
      if (!card) return undefined;
      const r = review(card.fsrs, rating, now);
      const next: Card = { ...card, fsrs: r.state, updatedAt: now };
      await db.cards.put(next);
      await db.reviews.add({ id: crypto.randomUUID(), cardId, rating, reviewedAt: now });
      return next;
    }),
  );
}

/**
 * Reconcile FSRS review tasks with the cards currently due (design §5.7). The
 * Planner's rebalancer then places them like any other task. Completed tasks
 * are left alone; open tasks that are no longer needed are removed with their
 * unpinned blocks.
 */
export async function syncReviewTasks(db: RazaiDB, now: ISO, timeZone: string): Promise<Task[]> {
  return write(db, () =>
    db.transaction('rw', [db.cards, db.notes, db.tasks, db.blocks], async () => {
      const courseOf = new Map<ID, ID | undefined>((await db.notes.toArray()).map((n) => [n.id, n.courseId]));
      const cards = (await db.cards.toArray()).map((c) => ({ id: c.id, fsrs: c.fsrs, courseId: courseOf.get(c.noteId) }));
      const desired = toReviewTasks(cards, now, timeZone);
      const existing = new Map((await db.tasks.filter((t) => t.source === 'fsrs').toArray()).map((t) => [t.id, t]));
      const desiredIds = new Set(desired.map((t) => t.id));
      const puts: Task[] = [];
      for (const t of desired) {
        const old = existing.get(t.id);
        if (old?.status === 'done') continue;
        if (old && old.title === t.title && old.durationMin === t.durationMin) continue;
        puts.push(old ? { ...old, title: t.title, durationMin: t.durationMin, deadline: t.deadline, earliestStart: t.earliestStart, updatedAt: now } : t);
      }
      const stale = [...existing.values()].filter((t) => t.status === 'todo' && !desiredIds.has(t.id)).map((t) => t.id);
      if (stale.length) {
        const blocks = await db.blocks.where('taskId').anyOf(stale).toArray();
        await db.blocks.bulkDelete(blocks.filter((b) => !b.pinned).map((b) => b.id));
        await db.tasks.bulkDelete(stale);
      }
      await db.tasks.bulkPut(puts);
      return desired;
    }),
  );
}
