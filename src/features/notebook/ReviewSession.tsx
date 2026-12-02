import { useEffect, useMemo, useState } from 'react';
import { Layers } from 'lucide-react';
import type { Card as FlashCard, Note, ReviewRating } from '@core/types';
import { dueCards, formatInterval, previewIntervals, RATING_LABEL } from '@core/fsrs';
import { useWorkspace } from '@data/WorkspaceContext';
import { useDbQuery } from '@data/hooks';
import { recordReview, syncAllCards, syncReviewTasks } from '@data/cards';
import { Badge, Button, Card, EmptyState } from '@ui/index';
import { MarkdownView } from '@features/knowledge/MarkdownView';
import { useNavigate } from '@app/navigation';

const RATING_TONE: Record<ReviewRating, 'secondary' | 'primary'> = { 1: 'secondary', 2: 'secondary', 3: 'primary', 4: 'secondary' };

/** FSRS review session over all due cards (V2.3). */
export function ReviewSession({ timeZone }: { timeZone: string }) {
  const { db } = useWorkspace();
  const navigate = useNavigate();
  const [now, setNow] = useState(() => new Date().toISOString());
  const [synced, setSynced] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [reviewed, setReviewed] = useState(0);
  const cards = useDbQuery((d) => d.cards.toArray());
  const notes = useDbQuery((d) => d.notes.toArray());

  // Pick up cards added or edited in notes since the last visit.
  useEffect(() => {
    const now = new Date().toISOString();
    void syncAllCards(db, now)
      .then(() => syncReviewTasks(db, now, timeZone))
      .then(() => setSynced(true));
  }, [db, timeZone]);

  const queue = useMemo(() => dueCards(cards ?? [], now), [cards, now]);
  const noteById = useMemo(() => new Map<string, Note>((notes ?? []).map((n) => [n.id, n])), [notes]);
  const card: FlashCard | undefined = queue[0];
  const intervals = useMemo(() => (card ? previewIntervals(card.fsrs, now) : null), [card, now]);

  const rate = async (rating: ReviewRating) => {
    if (!card) return;
    const at = new Date().toISOString();
    await recordReview(db, card.id, rating, at);
    setReviewed((n) => n + 1);
    setRevealed(false);
    setNow(at);

  };

  useEffect(() => {
    if (!card) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, textarea, select')) return;
      if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed && ['1', '2', '3', '4'].includes(e.key)) {
        void rate(Number(e.key) as ReviewRating);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!cards || !notes || !synced) return <p className="text-sm text-muted">Loading cards…</p>;
  if (cards.length === 0) {
    return (
      <EmptyState
        icon={<Layers size={22} />}
        title="No flashcards yet"
        description={
          <>
            Write <code className="font-mono">==cloze==</code> spans or <code className="font-mono">Question::Answer</code> lines in a note to create cards.
          </>
        }
      />
    );
  }
  if (!card) {
    const next = [...cards].sort((a, b) => Date.parse(a.fsrs.due) - Date.parse(b.fsrs.due))[0];
    return (
      <EmptyState
        icon={<Layers size={22} />}
        title={reviewed > 0 ? `Session complete: ${reviewed} reviewed` : 'No cards are due'}
        description={next ? `Next card is due in ${formatInterval(now, next.fsrs.due)}. Upcoming reviews are scheduled as Planner tasks.` : undefined}
      />
    );
  }

  const note = noteById.get(card.noteId);
  const resolve = () => undefined;
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <div className="flex items-center justify-between text-xs text-muted">
        <span>
          <Badge tone="gold">{queue.length} due</Badge> <span className="ml-2">{reviewed} reviewed this session</span>
        </span>
        {note && (
          <button type="button" className="hover:text-ink hover:underline" onClick={() => navigate({ module: 'knowledge', noteId: note.id })}>
            From {note.title}
          </button>
        )}
      </div>
      <Card title={card.kind === 'cloze' ? 'Fill the blank' : 'Question'}>
        <div className="py-2 text-base">
          <MarkdownView source={card.front} resolve={resolve} onOpenNote={() => {}} onCreateNote={() => {}} />
        </div>
        {revealed ? (
          <div className="mt-3 border-t border-line pt-3">
            <p className="mb-1 text-xs text-muted">Answer</p>
            <MarkdownView source={card.back} resolve={resolve} onOpenNote={() => {}} onCreateNote={() => {}} />
          </div>
        ) : (
          <Button className="mt-3" variant="primary" onClick={() => setRevealed(true)}>
            Show answer
          </Button>
        )}
      </Card>
      {revealed && intervals && (
        <div className="grid grid-cols-4 gap-2" role="group" aria-label="Rate your recall">
          {([1, 2, 3, 4] as const).map((r) => (
            <Button key={r} variant={RATING_TONE[r]} onClick={() => void rate(r)} className="flex-col !h-auto py-2">
              <span>{RATING_LABEL[r]}</span>
              <span className="font-mono text-[11px] opacity-80">{formatInterval(now, intervals[r])}</span>
            </Button>
          ))}
        </div>
      )}
      <p className="text-xs text-muted">Keyboard: Space shows the answer, 1–4 rate it.</p>
    </div>
  );
}
