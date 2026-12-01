import { useMemo, useState } from 'react';
import type { Source, SourceSegment, SyllabusTopic } from '@core/types';
import { checkExplanation } from '@core/recall';
import type { Corpus } from '@data/corpus';
import { useWorkspace } from '@data/WorkspaceContext';
import { Badge, Button, Card, Field, Input, Textarea, cn } from '@ui/index';
import { keyTermsFor } from './BlurtingLab';

const STEPS = ['Choose a concept', 'Explain it plainly', 'Identify gaps', 'Simplify'] as const;

/** Feynman Workbench (task 19.2): explain, check, simplify. Deterministic; no API key. */
export function FeynmanWorkbench({ source, segments, topics, corpus }: { source: Source; segments: SourceSegment[]; topics: SyllabusTopic[]; corpus: Corpus }) {
  const { repos } = useWorkspace();
  const terms = useMemo(() => keyTermsFor(source, segments, topics, corpus), [source, segments, topics, corpus]);
  const [step, setStep] = useState(0);
  const [concept, setConcept] = useState('');
  const [explanation, setExplanation] = useState('');
  const [simplified, setSimplified] = useState('');
  const [saved, setSaved] = useState(false);
  const checkTerms = terms.slice(0, 10);
  const first = useMemo(() => checkExplanation(explanation, checkTerms), [explanation, checkTerms]);
  const second = useMemo(() => checkExplanation(simplified, checkTerms), [simplified, checkTerms]);

  const save = async () => {
    const now = new Date().toISOString();
    await repos.notes.put({
      id: crypto.randomUUID(),
      title: `Feynman: ${concept || source.title}`,
      body: `# Feynman: ${concept || source.title}\n\n${simplified || explanation}\n\nSource: ${source.title}\n`,
      courseId: source.courseId,
      topicIds: source.topicIds,
      createdAt: now,
    });
    setSaved(true);
  };

  const Report = ({ r }: { r: typeof first }) => (
    <div className="flex flex-col gap-2 text-sm">
      <p className="font-mono text-xs text-muted">
        {r.wordCount} words · {r.sentenceCount} sentences · {r.avgSentenceWords.toFixed(1)} words per sentence
      </p>
      {r.warnings.length === 0 ? (
        <p className="text-band-light">No jargon or long sentences found.</p>
      ) : (
        <ul className="list-disc pl-5 text-band-high">
          {r.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      {r.missingTerms.length > 0 && (
        <div>
          <p className="mb-1 text-xs text-muted">Key ideas from the source not covered yet</p>
          <div className="flex flex-wrap gap-1">
            {r.missingTerms.map((t) => (
              <Badge key={t} tone="high">
                {t}
              </Badge>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <ol className="flex flex-wrap gap-2" aria-label="Feynman steps">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button
              type="button"
              aria-current={i === step ? 'step' : undefined}
              onClick={() => setStep(i)}
              className={cn('rounded-full border px-3 py-1 text-xs', i === step ? 'border-gold text-ink' : 'border-line text-muted hover:text-ink')}
            >
              {i + 1}. {s}
            </button>
          </li>
        ))}
      </ol>
      {step === 0 && (
        <Card title="Choose a concept from this source">
          <div className="mb-3 flex flex-wrap gap-1">
            {terms.slice(0, 12).map((t) => (
              <button key={t.label} type="button" onClick={() => setConcept(t.label)} className={cn('rounded-sm border px-2 py-0.5 text-xs', concept === t.label ? 'border-gold text-gold' : 'border-line text-muted hover:text-ink')}>
                {t.label}
              </button>
            ))}
          </div>
          <Field label="Concept">{(id) => <Input id={id} value={concept} onChange={(e) => setConcept(e.target.value)} />}</Field>
        </Card>
      )}
      {step === 1 && (
        <Card title={`Explain ${concept || 'the concept'} to a first-year student`} meta="Use everyday words and short sentences. Avoid copying the source.">
          <Textarea aria-label="Your explanation" rows={8} className="font-sans text-sm" value={explanation} onChange={(e) => setExplanation(e.target.value)} />
        </Card>
      )}
      {step === 2 && (
        <Card title="Gaps and jargon">
          {explanation.trim() ? <Report r={first} /> : <p className="text-sm text-muted">Write an explanation in step 2 first.</p>}
        </Card>
      )}
      {step === 3 && (
        <Card
          title="Simplify"
          meta="Rewrite the explanation to fix the issues found in step 3. The check updates as you type."
          actions={
            <Button size="sm" variant="primary" disabled={!simplified.trim() && !explanation.trim()} onClick={() => void save()}>
              Save as note
            </Button>
          }
        >
          <Textarea
            aria-label="Simplified explanation"
            rows={8}
            className="font-sans text-sm"
            value={simplified}
            onFocus={() => !simplified && setSimplified(explanation)}
            onChange={(e) => setSimplified(e.target.value)}
          />
          <div className="mt-3">{simplified.trim() && <Report r={second} />}</div>
          {saved && <p className="mt-2 text-xs text-muted">Saved to the Knowledge Repository.</p>}
        </Card>
      )}
      <div className="flex justify-between">
        <Button variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>
          Previous step
        </Button>
        <Button disabled={step === STEPS.length - 1} onClick={() => setStep(step + 1)}>
          Next step
        </Button>
      </div>
    </div>
  );
}
