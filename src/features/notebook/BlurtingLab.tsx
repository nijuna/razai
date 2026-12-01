import { useMemo, useState, type ReactNode } from 'react';
import { EyeOff, RotateCcw } from 'lucide-react';
import type { Source, SourceSegment, SyllabusTopic } from '@core/types';
import { diffRecall, extractKeyTerms, termRanges, type KeyTerm, type RecallDiff } from '@core/recall';
import { idf } from '@core/search';
import { useWorkspace } from '@data/WorkspaceContext';
import { useDbQuery } from '@data/hooks';
import { saveBlurtAttempt } from '@data/recall';
import type { Corpus } from '@data/corpus';
import { sourceText } from '@data/corpus';
import { Badge, Button, Card, Textarea } from '@ui/index';
import { formatDateTime } from '@features/common/time';

type Phase = 'study' | 'recall' | 'result';

interface Props {
  source: Source;
  segments: SourceSegment[];
  topics: SyllabusTopic[];
  corpus: Corpus;
  timeZone: string;
  /** Hide the attempt history (used inside the SQ3R "Recite" step). */
  compact?: boolean;
}

/** Corpus IDF so common words across all sources rank lower than this source's distinctive terms. */
export function corpusIdf(corpus: Corpus): Map<string, number> {
  const m = new Map<string, number>();
  for (const term of corpus.index.df.keys()) m.set(term, idf(corpus.index, term));
  return m;
}

export function keyTermsFor(source: Source, segments: SourceSegment[], topics: SyllabusTopic[], corpus: Corpus): KeyTerm[] {
  const relevant = source.courseId ? topics.filter((t) => t.courseId === source.courseId) : topics;
  return extractKeyTerms(sourceText(segments), { topics: relevant, corpusIdf: corpusIdf(corpus) });
}

/** Text with key terms highlighted: green when recalled, red when missed. */
export function HighlightedText({ text, diff }: { text: string; diff: RecallDiff }) {
  const remembered = new Set(diff.remembered.map((t) => t.label));
  const ranges = termRanges(text, [...diff.remembered, ...diff.missed]);
  const parts: ReactNode[] = [];
  let cursor = 0;
  ranges.forEach((r, i) => {
    if (r.start > cursor) parts.push(text.slice(cursor, r.start));
    const ok = remembered.has(r.term.label);
    parts.push(
      <mark
        key={i}
        title={ok ? 'Recalled' : 'Missed'}
        className={ok ? 'rounded-sm bg-band-light/25 px-0.5 text-ink' : 'rounded-sm bg-band-overload/30 px-0.5 text-ink'}
      >
        {text.slice(r.start, r.end)}
        <span className="sr-only">{ok ? ' (recalled)' : ' (missed)'}</span>
      </mark>,
    );
    cursor = r.end;
  });
  parts.push(text.slice(cursor));
  return <p className="text-sm leading-relaxed whitespace-pre-line text-ink">{parts}</p>;
}

export function BlurtingLab({ source, segments, topics, corpus, timeZone, compact }: Props) {
  const { db } = useWorkspace();
  const [phase, setPhase] = useState<Phase>('study');
  const [recall, setRecall] = useState('');
  const [diff, setDiff] = useState<RecallDiff | null>(null);
  const [gapTopics, setGapTopics] = useState<string[]>([]);
  const terms = useMemo(() => keyTermsFor(source, segments, topics, corpus), [source, segments, topics, corpus]);
  const text = useMemo(() => sourceText(segments), [segments]);
  const history = useDbQuery((d) => d.blurts.where('sourceId').equals(source.id).reverse().sortBy('at'), [source.id]);

  const score = async () => {
    const d = diffRecall(terms, recall);
    setDiff(d);
    setPhase('result');
    const relevant = source.courseId ? topics.filter((t) => t.courseId === source.courseId) : topics;
    const before = new Set((await db.gapSignals.toArray()).map((g) => g.seq));
    await saveBlurtAttempt(db, { sourceId: source.id, topicIds: source.topicIds, recallText: recall, diff: d, topics: relevant }, new Date().toISOString());
    const added = (await db.gapSignals.toArray()).filter((g) => !before.has(g.seq));
    setGapTopics([...new Set(added.map((g) => topics.find((t) => t.id === g.topicId)?.title ?? g.topicId))]);
  };

  const reset = () => {
    setPhase('study');
    setRecall('');
    setDiff(null);
    setGapTopics([]);
  };

  return (
    <div className="flex flex-col gap-4">
      {phase === 'study' && (
        <Card
          title="1. Study the source"
          meta={`${terms.length} key terms will be checked. When ready, hide the source and write everything you remember.`}
          actions={
            <Button variant="primary" icon={<EyeOff size={14} />} onClick={() => setPhase('recall')} disabled={terms.length === 0}>
              Hide source and start recall
            </Button>
          }
        >
          <div className="max-h-[50vh] overflow-auto">
            <p className="text-sm leading-relaxed whitespace-pre-line text-ink">{text}</p>
          </div>
        </Card>
      )}
      {phase === 'recall' && (
        <Card
          title="2. Recall on a blank page"
          meta="The source is hidden. Write freely; order and phrasing do not matter."
          actions={
            <Button variant="primary" onClick={() => void score()} disabled={!recall.trim()}>
              Compare with source
            </Button>
          }
        >
          <Textarea aria-label="Your recall" autoFocus rows={12} value={recall} onChange={(e) => setRecall(e.target.value)} className="font-sans text-sm" />
        </Card>
      )}
      {phase === 'result' && diff && (
        <>
          <Card
            title={`Recall score ${Math.round(diff.score * 100)}%`}
            meta={`${diff.remembered.length} of ${terms.length} key terms recalled, weighted by importance.`}
            actions={
              <Button icon={<RotateCcw size={14} />} onClick={reset}>
                Try again
              </Button>
            }
          >
            <div className="flex flex-col gap-3">
              <div>
                <p className="mb-1 text-xs text-muted">Recalled</p>
                <div className="flex flex-wrap gap-1">
                  {diff.remembered.map((t) => (
                    <Badge key={t.label} tone="light">
                      {t.label}
                    </Badge>
                  ))}
                  {diff.remembered.length === 0 && <span className="text-xs text-muted">None</span>}
                </div>
              </div>
              <div>
                <p className="mb-1 text-xs text-muted">Missed</p>
                <div className="flex flex-wrap gap-1">
                  {diff.missed.map((t) => (
                    <Badge key={t.label} tone="overload">
                      {t.label}
                    </Badge>
                  ))}
                  {diff.missed.length === 0 && <span className="text-xs text-muted">None</span>}
                </div>
              </div>
              <p className="text-xs text-muted" aria-live="polite">
                Attempt saved.{gapTopics.length > 0 && ` Concept Gap signals updated for: ${gapTopics.join(', ')}.`}
              </p>
            </div>
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Source">
              <div className="max-h-[50vh] overflow-auto">
                <HighlightedText text={text} diff={diff} />
              </div>
            </Card>
            <Card title="Your recall">
              <p className="text-sm leading-relaxed whitespace-pre-line text-ink">{recall}</p>
            </Card>
          </div>
        </>
      )}
      {!compact && history && history.length > 0 && (
        <Card title="Previous attempts">
          <ul className="flex flex-col gap-1 text-sm">
            {history.slice(0, 8).map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-3">
                <span className="font-mono text-xs text-muted">{formatDateTime(h.at, timeZone)}</span>
                <span className="truncate text-xs text-muted">Missed: {h.missed.slice(0, 5).join(', ') || 'none'}</span>
                <Badge mono tone={h.score >= 0.75 ? 'light' : h.score >= 0.5 ? 'high' : 'overload'}>
                  {Math.round(h.score * 100)}%
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
