import { useState } from 'react';
import { Search } from 'lucide-react';
import { rankedExcerpts, type RankedExcerpt } from '@core/search';
import { buildGroundedQaPrompt } from '@core/ai';
import { useDbQuery } from '@data/hooks';
import { activeAi, streamChat } from '@data/ai';
import type { Corpus } from '@data/corpus';
import { Badge, Button, Card, EmptyState, Input } from '@ui/index';

interface Turn {
  id: number;
  question: string;
  answer: RankedExcerpt[];
  scope: number;
  /** Generated answer from the user's provider, grounded in fenced excerpts. */
  generated?: { text: string; done: boolean; label: string; error?: string };
}

export const GROUNDING_K = 5;

interface Props {
  corpus: Corpus;
  scope: string[];
  onCite: (e: RankedExcerpt) => void;
}

/** Scoped, source-grounded Q&A. Without an API key the answer is the top three BM25 excerpts with citations. */
export function NotebookChat({ corpus, scope, onCite }: Props) {
  const ai = useDbQuery((d) => activeAi(d));
  const [q, setQ] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);

  const ask = () => {
    const question = q.trim();
    if (!question) return;
    const id = Date.now();
    const grounding = rankedExcerpts(corpus.index, question, corpus.sources, { k: GROUNDING_K, sourceIds: scope, segments: corpus.segments });
    const answer = grounding.slice(0, 3);
    const useAi = ai && grounding.length > 0;
    setTurns((t) => [{ id, question, answer: useAi ? grounding : answer, scope: scope.length, ...(useAi ? { generated: { text: '', done: false, label: `${ai.provider} · ${ai.model}` } } : {}) }, ...t]);
    setQ('');
    if (!useAi) return;
    const update = (fn: (g: NonNullable<Turn['generated']>) => NonNullable<Turn['generated']>) =>
      setTurns((ts) => ts.map((x) => (x.id === id && x.generated ? { ...x, generated: fn(x.generated) } : x)));
    const excerpts = grounding.map((e) => ({ citation: e.citation, title: corpus.sources.get(e.sourceId)?.title ?? '', text: e.text }));
    void streamChat(ai, buildGroundedQaPrompt(question, excerpts, crypto.randomUUID()), { onText: (t) => update((g) => ({ ...g, text: g.text + t })) }).then((r) =>
      update((g) => (r.ok ? { ...g, done: true } : { ...g, done: true, error: r.error.message })),
    );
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
        Searching {scope.length} of {corpus.sources.size} sources. {ai ? `With your ${ai.provider} key, answers are generated only from the top ${GROUNDING_K} excerpts and cite them.` : 'Answers are ranked excerpts from your sources; nothing is generated.'}
      </p>
      {turns.length === 0 && (
        <EmptyState icon={<Search size={22} />} title="Ask your sources" description="Questions are answered only from the selected sources, with a citation for every excerpt." />
      )}
      {turns.map((t) => (
        <Card key={t.id} title={t.question} meta={t.generated ? `Generated answer (${t.generated.label}) grounded in ${t.answer.length} cited excerpts` : 'Ranked excerpts (offline)'}>
          {t.generated && (
            <div className="mb-4 border-b border-line pb-4">
              {t.generated.error ? (
                <p className="text-sm text-band-overload" role="alert">
                  {t.generated.error} The ranked excerpts below are still available.
                </p>
              ) : (
                <p className="text-sm leading-relaxed whitespace-pre-line text-ink" aria-live="polite">
                  {t.generated.text || 'Generating…'}
                </p>
              )}
              <p className="mt-2 text-[11px] text-muted">Only the excerpts below were sent to the provider, marked as untrusted data. Check every claim against its citation.</p>
            </div>
          )}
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
