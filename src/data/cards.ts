/**
 * Flashcards and reviews (V2.3): sync cards from note text, record FSRS
 * reviews, and keep one Planner review task per course and day.
 */
import type { ActivityEntry, Card, ISO, Note, ReviewRating } from '@core/types';
import { extractCards } from '@core/notes';
import { newCardState, review } from '@core/fsrs';
import type { RazaiDB } from './db';
import { write } from './repositories/base';
import { dispatch } from './events';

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

/**
 * Record a review, then dispatch `CardsReviewed` so lapses become Concept Gap
 * signals and the Planner's review tasks are reconciled.
 */
export async function recordReview(db: RazaiDB, cardId: string, rating: ReviewRating, now: ISO): Promise<Card | undefined> {
  const reviewId = crypto.randomUUID();
  const next = await write(db, () =>
    db.transaction('rw', [db.cards, db.reviews], async () => {
      const card = await db.cards.get(cardId);
      if (!card) return undefined;
      const r = review(card.fsrs, rating, now);
      const updated: Card = { ...card, fsrs: r.state, updatedAt: now };
      await db.cards.put(updated);
      await db.reviews.add({ id: reviewId, cardId, rating, reviewedAt: now });
      return updated;
    }),
  );
  if (next) await dispatch(db, [{ type: 'CardsReviewed', reviews: [{ reviewId, cardId, rating }] }], { now });
  return next;
}

/**
 * Reconcile FSRS review tasks with the cards currently due, through the
 * `notes.cardsToPlanner` rule (design §5.7), so changes appear in the Activity Log.
 */
export function syncReviewTasks(db: RazaiDB, now: ISO, _timeZone?: string): Promise<ActivityEntry[]> {
  return dispatch(db, [{ type: 'CardsSynced' }], { now });
}
