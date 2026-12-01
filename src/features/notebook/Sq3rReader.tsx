import { useEffect, useMemo, useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import type { Source, SourceSegment, SyllabusTopic } from '@core/types';
import { splitSentences } from '@core/search';
import { useWorkspace } from '@data/WorkspaceContext';
import { loadSq3r, saveSq3r, type Sq3rProgress } from '@data/recall';
import { syncCardsForNote } from '@data/cards';
import type { Corpus } from '@data/corpus';
import { Button, Card, Input, cn } from '@ui/index';
import { BlurtingLab } from './BlurtingLab';
import { SourceReader } from './SourceReader';
import { locatorLabel } from './locators';

const STEPS = ['Survey', 'Question', 'Read', 'Recite', 'Review'] as const;
const STEP_HELP = [
  'Skim the structure before reading: headings, timestamps, and the first sentence of each part.',
  'Turn the structure into questions you expect the source to answer.',
  'Read actively, looking for the answers to your questions.',
  'Hide the source and recall what you read. Misses update Concept Gaps.',
  'Answer your questions and save them as flashcards for spaced repetition.',
];

/** SQ3R: Survey → Question → Read → Recite → Review (task 19.1). Progress is saved per source. */
export function Sq3rReader(props: { source: Source; segments: SourceSegment[]; topics: SyllabusTopic[]; corpus: Corpus; timeZone: string }) {
  const { source, segments } = props;
  const { db } = useWorkspace();
  const [p, setP] = useState<Sq3rProgress | null>(null);
  const [draft, setDraft] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void loadSq3r(db, source.id).then((v) => live && setP(v));
    return () => {
      live = false;
    };
  }, [db, source.id]);
  const outline = useMemo(() => segments.map((s, i) => ({ i, label: locatorLabel(s.locator), first: splitSentences(s.text)[0] ?? s.text })), [segments]);
  if (!p) return null;

  const update = (next: Sq3rProgress) => {
    setP(next);
    void saveSq3r(db, source.id, next);
  };
  const addQuestion = () => {
    const q = draft.trim();
    if (!q) return;
    update({ ...p, questions: [...p.questions, { q, a: '' }] });
    setDraft('');
  };
  const saveCards = async () => {
    const lines = p.questions.filter((x) => x.q.trim() && x.a.trim()).map((x) => `${x.q.replace(/::/g, ':').trim()}::${x.a.replace(/\n/g, ' ').trim()}`);
    if (!lines.length) return;
    const noteId = `sq3r-${source.id}`;
    const now = new Date().toISOString();
    const existing = await db.notes.get(noteId);
    const note = {
      id: noteId,
      title: `SQ3R: ${source.title}`,
      body: `# SQ3R: ${source.title}\n\nQuestions written while reading this source.\n\n${lines.join('\n')}\n`,
      courseId: source.courseId,
      topicIds: source.topicIds,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await db.notes.put(note);
    const r = await syncCardsForNote(db, note, now);
    setSaved(`${lines.length} questions saved to the note “${note.title}” (${r.added} new cards).`);
  };

  return (
    <div className="flex flex-col gap-4">
      <ol className="flex flex-wrap gap-2" aria-label="SQ3R steps">
        {STEPS.map((label, i) => (
          <li key={label}>
            <button
              type="button"
              aria-current={i === p.step ? 'step' : undefined}
              onClick={() => update({ ...p, step: i })}
              className={cn(
                'flex items-center gap-2 rounded-full border px-3 py-1 text-xs transition-colors',
                i === p.step ? 'border-gold text-ink' : i < p.step ? 'border-line text-ink' : 'border-line text-muted hover:text-ink',
              )}
            >
              <span className="font-mono">{i < p.step ? <Check size={11} /> : i + 1}</span>
              {label}
            </button>
          </li>
        ))}
      </ol>
      <p className="text-sm text-muted">{STEP_HELP[p.step]}</p>

      {p.step === 0 && (
        <Card title="Survey">
          <ol className="flex flex-col gap-1.5">
            {outline.map((o) => (
              <li key={o.i} className="grid grid-cols-[64px_1fr] gap-3 text-sm">
                <span className="font-mono text-[11px] text-muted">{o.label}</span>
                <span className="text-ink">{o.first}</span>
              </li>
            ))}
          </ol>
        </Card>
      )}
      {(p.step === 1 || p.step === 4) && (
        <Card title={p.step === 1 ? 'Your questions' : 'Answer and save'}>
          <ul className="flex flex-col gap-3">
            {p.questions.map((x, i) => (
              <li key={i} className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <Input
                    aria-label={`Question ${i + 1}`}
                    value={x.q}
                    onChange={(e) => update({ ...p, questions: p.questions.map((y, j) => (j === i ? { ...y, q: e.target.value } : y)) })}
                  />
                  <Button size="sm" variant="ghost" aria-label={`Remove question ${i + 1}`} icon={<Trash2 size={13} />} onClick={() => update({ ...p, questions: p.questions.filter((_, j) => j !== i) })} />
                </div>
                {p.step === 4 && (
                  <Input
                    aria-label={`Answer ${i + 1}`}
                    placeholder="Answer in your own words"
                    value={x.a}
                    onChange={(e) => update({ ...p, questions: p.questions.map((y, j) => (j === i ? { ...y, a: e.target.value } : y)) })}
                  />
                )}
              </li>
            ))}
          </ul>
          {p.step === 1 && (
            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                addQuestion();
              }}
            >
              <Input aria-label="New question" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="How does deletion handle a node with two children?" />
              <Button type="submit" size="sm" icon={<Plus size={14} />} disabled={!draft.trim()}>
                Add
              </Button>
            </form>
          )}
          {p.step === 4 && (
            <div className="mt-3 flex items-center gap-3">
              <Button variant="primary" onClick={() => void saveCards()} disabled={!p.questions.some((x) => x.q.trim() && x.a.trim())}>
                Save as flashcards
              </Button>
              {saved && (
                <span className="text-xs text-muted" aria-live="polite">
                  {saved}
                </span>
              )}
            </div>
          )}
        </Card>
      )}
      {p.step === 2 && (
        <>
          {p.questions.length > 0 && (
            <Card title="Read for these questions">
              <ul className="list-disc pl-5 text-sm text-ink">
                {p.questions.map((x, i) => (
                  <li key={i}>{x.q}</li>
                ))}
              </ul>
            </Card>
          )}
          <SourceReader source={source} segments={segments} target={null} />
        </>
      )}
      {p.step === 3 && <BlurtingLab {...props} compact />}
      <div className="flex justify-between">
        <Button variant="ghost" disabled={p.step === 0} onClick={() => update({ ...p, step: p.step - 1 })}>
          Previous step
        </Button>
        <Button disabled={p.step === STEPS.length - 1} onClick={() => update({ ...p, step: p.step + 1 })}>
          Next step
        </Button>
      </div>
    </div>
  );
}
