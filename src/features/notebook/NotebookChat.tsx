import { useState } from 'react';
import { Search } from 'lucide-react';
import { rankedExcerpts, type RankedExcerpt } from '@core/search';
import type { Corpus } from '@data/corpus';
import { Badge, Button, Card, EmptyState, Input } from '@ui/index';

interface Turn {
  id: number;
  question: string;
  answer: RankedExcerpt[];
  scope: number;
}

interface Props {
  corpus: Corpus;
  scope: string[];
  onCite: (e: RankedExcerpt) => void;
}

/** Scoped, source-grounded Q&A. Without an API key the answer is the top three BM25 excerpts with citations. */
export function NotebookChat({ corpus, scope, onCite }: Props) {
  const [q, setQ] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);

  const ask = () => {
    const question = q.trim();
    if (!question) return;
    const answer = rankedExcerpts(corpus.index, question, corpus.sources, { k: 3, sourceIds: scope, segments: corpus.segments });
    setTurns((t) => [{ id: Date.now(), question, answer, scope: scope.length }, ...t]);
    setQ('');
  };

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          ask();
        }}
      >
        <Input aria-label="Ask the selected sources" value={q} onChange={(e) => setQ(e.target.value)} placeholder="What is the successor of a node with two children?" />
        <Button type="submit" variant="primary" icon={<Search size={14} />} disabled={!q.trim() || scope.length === 0}>
          Ask
        </Button>
      </form>
      <p className="text-xs text-muted">
        Searching {scope.length} of {corpus.sources.size} sources. Answers are ranked excerpts from your sources; nothing is generated.
      </p>
      {turns.length === 0 && (
        <EmptyState icon={<Search size={22} />} title="Ask your sources" description="Questions are answered only from the selected sources, with a citation for every excerpt." />
      )}
      {turns.map((t) => (
        <Card key={t.id} title={t.question} meta="Ranked excerpts (offline)">
          {t.answer.length === 0 ? (
            <p className="text-sm text-muted">No passage in the selected sources matches this question. Try other words or select more sources.</p>
          ) : (
            <ol className="flex flex-col gap-4">
              {t.answer.map((e, i) => (
                <li key={e.chunkId} className="flex gap-3">
                  <span className="font-mono text-xs text-muted">{i + 1}.</span>
                  <div className="flex flex-col gap-1">
                    <blockquote className="border-l-2 border-gold/50 pl-3 text-sm leading-relaxed text-ink">{e.text}</blockquote>
                    <div className="flex items-center gap-2">
                      <button type="button" className="font-mono text-xs text-gold hover:underline" onClick={() => onCite(e)} aria-label={`Open citation ${e.citation} in ${corpus.sources.get(e.sourceId)?.title}`}>
                        {e.citation}
                      </button>
                      <span className="truncate text-xs text-muted">{corpus.sources.get(e.sourceId)?.title}</span>
                      <Badge mono>score {e.score.toFixed(2)}</Badge>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
      ))}
    </div>
  );
}
