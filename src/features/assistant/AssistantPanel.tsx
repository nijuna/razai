import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Eye, Send, X } from 'lucide-react';
import type { AssistantMode, AssistantTurn } from '@core/types';
import { MODE_LABEL } from '@core/ai';
import { useWorkspace } from '@data/WorkspaceContext';
import { useDbQuery } from '@data/hooks';
import { activeAi } from '@data/ai';
import { answer, DEMO_PROMPTS, recordTurn, type AssistantAnswer } from '@data/assistant';
import { Badge, Button, ErrorBanner, Tabs, Textarea, cn } from '@ui/index';
import { ProposalDialog } from './ProposalDialog';

const MODES: { key: AssistantMode; label: string }[] = (Object.keys(MODE_LABEL) as AssistantMode[]).map((k) => ({ key: k, label: MODE_LABEL[k] }));

const PLACEHOLDER: Record<AssistantMode, string> = {
  socratic: 'Examine me on strong induction',
  simplifier: 'Explain the translation lookaside buffer',
  practice: 'Practice questions on hash tables',
  schedule: 'How should I prepare for Thursday?',
};

const OWN_SUGGESTIONS: Record<AssistantMode, string[]> = {
  socratic: ['Examine me on my weakest topic'],
  simplifier: ['Explain the concept I am studying'],
  practice: ['Practice questions on my latest source'],
  schedule: ['How should I plan the next two weeks?'],
};

type Stage = 'ask' | 'loading' | 'rate' | 'revealed' | 'marked';

/** The four formal modes with Metacognitive Confidence Calibration (V3.3). */
export function AssistantPanel({ compact }: { compact?: boolean }) {
  const { db, workspaceId } = useWorkspace();
  const ai = useDbQuery((d) => activeAi(d));
  const [mode, setMode] = useState<AssistantMode>('socratic');
  const [prompt, setPrompt] = useState('');
  const [stage, setStage] = useState<Stage>('ask');
  const [result, setResult] = useState<AssistantAnswer | null>(null);
  const [streamed, setStreamed] = useState('');
  const [attempt, setAttempt] = useState('');
  const [confidence, setConfidence] = useState<1 | 2 | 3 | 4 | 5 | null>(null);
  const [turnId, setTurnId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const demo = workspaceId === 'demo';
  const chips = useMemo(() => (demo ? DEMO_PROMPTS.filter((p) => p.mode === mode).map((p) => ({ id: p.id, text: p.prompt })) : OWN_SUGGESTIONS[mode].map((t) => ({ id: undefined, text: t }))), [demo, mode]);
  const asked = useRef('');
  // Closing the Quick Drawer (or leaving the page) cancels any request still streaming.
  useEffect(
    () => () => {
      abort.current?.abort();
    },
    [],
  );

  const reset = () => {
    abort.current?.abort();
    setStage('ask');
    setResult(null);
    setStreamed('');
    setAttempt('');
    setConfidence(null);
    setTurnId(null);
    setError(null);
  };

  const ask = async (text: string, demoId?: string) => {
    const q = text.trim();
    if (!q) return;
    reset();
    asked.current = q;
    setNotice(null);
    setStage('loading');
    const controller = new AbortController();
    abort.current = controller;
    const r = await answer(db, mode, q, { demo, ...(demoId ? { demoId } : {}), onText: (t) => setStreamed((s) => s + t), signal: controller.signal });
    if (controller.signal.aborted) return; // superseded by a newer question or unmounted
    if ('error' in r) {
      setError(r.error);
      setStage('ask');
      return;
    }
    setResult(r);
    setStage('rate');
  };

  const rate = async (c: 1 | 2 | 3 | 4 | 5) => {
    if (!result) return;
    setConfidence(c);
    const id = crypto.randomUUID();
    setTurnId(id);
    const turn: AssistantTurn = { id, mode, prompt: asked.current, response: [result.prompt, result.response].filter(Boolean).join('\n\n'), confidence: c, topicIds: result.topicIds, at: new Date().toISOString(), cached: result.source === 'cached' };
    await recordTurn(db, turn);
    setStage('revealed');
  };

  const mark = async (correct: boolean) => {
    if (!result || !turnId || !confidence) return;
    const turn: AssistantTurn = { id: turnId, mode, prompt: asked.current, response: [result.prompt, result.response].filter(Boolean).join('\n\n'), confidence, correct, topicIds: result.topicIds, at: new Date().toISOString(), cached: result.source === 'cached' };
    const entries = await recordTurn(db, turn);
    setStage('marked');
    if (entries.length) setNotice(entries.map((e) => e.summary).join(' '));
  };

  const ratePrompt = mode === 'socratic' ? 'Answer the question above, then rate your confidence before revealing the model answer.' : 'Before reading the answer: how confident are you that you could answer this yourself?';

  return (
    <div className={cn('flex flex-col gap-4', compact && 'text-sm')}>
      <Tabs<AssistantMode> items={MODES} value={mode} onChange={(m) => (setMode(m), reset(), setPrompt(''))} label="Assistant mode" />
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        {ai ? (
          <Badge tone="gold">
            {ai.provider} · {ai.model}
          </Badge>
        ) : (
          <Badge>No API key: {demo ? 'cached demo responses and deterministic answers' : 'deterministic answers'}</Badge>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5" aria-label="Suggested prompts">
        {chips.map((c) => (
          <button key={c.text} type="button" className="rounded-full border border-line px-3 py-1 text-xs text-muted hover:border-gold hover:text-ink" onClick={() => (setPrompt(c.text), void ask(c.text, c.id))}>
            {c.text}
          </button>
        ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(prompt);
        }}
      >
        <Textarea aria-label={`Ask the ${MODE_LABEL[mode]}`} rows={2} className="font-sans text-sm" value={prompt} placeholder={PLACEHOLDER[mode]} onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void ask(prompt);
          }
        }} />
        <Button type="submit" variant="primary" icon={<Send size={14} />} disabled={!prompt.trim() || stage === 'loading'} busy={stage === 'loading'}>
          Ask
        </Button>
      </form>
      {error && <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>}

      {stage === 'loading' && (
        <p className="text-sm text-muted" aria-live="polite">
          {streamed ? 'Receiving answer… (hidden until you rate your confidence)' : 'Preparing answer…'}
        </p>
      )}

      {result && stage !== 'loading' && (
        <section className="flex flex-col gap-3 rounded-md border border-line bg-surface px-4 py-3" aria-label="Assistant answer">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={result.source === 'ai' ? 'gold' : 'neutral'}>{result.source === 'cached' ? 'Cached demo response' : result.source === 'ai' ? 'Generated answer' : 'Offline answer'}</Badge>
            <span className="text-xs text-muted">{MODE_LABEL[mode]}</span>
          </div>
          {result.prompt && <p className="text-sm whitespace-pre-line text-ink">{result.prompt}</p>}
          {mode === 'socratic' && stage === 'rate' && <Textarea aria-label="Your answer" rows={3} className="font-sans text-sm" value={attempt} onChange={(e) => setAttempt(e.target.value)} placeholder="Write your answer" />}

          {stage === 'rate' && (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-ink">{ratePrompt}</p>
              <div className="flex items-center gap-2" role="group" aria-label="Confidence from 1 (guessing) to 5 (certain)">
                <span className="text-xs text-muted">Guessing</span>
                {([1, 2, 3, 4, 5] as const).map((c) => (
                  <Button key={c} size="sm" onClick={() => void rate(c)} aria-label={`Confidence ${c} of 5`}>
                    {c}
                  </Button>
                ))}
                <span className="text-xs text-muted">Certain</span>
              </div>
            </div>
          )}

          {(stage === 'revealed' || stage === 'marked') && (
            <>
              <div className="flex items-center gap-2 text-xs text-muted">
                <Eye size={13} aria-hidden /> Your confidence: {confidence}/5
              </div>
              {mode === 'socratic' && attempt && (
                <div>
                  <p className="text-xs text-muted">Your answer</p>
                  <p className="text-sm whitespace-pre-line text-ink">{attempt}</p>
                </div>
              )}
              <div>
                {mode === 'socratic' && <p className="text-xs text-muted">Model answer</p>}
                <p className="text-sm leading-relaxed whitespace-pre-line text-ink">{result.response}</p>
              </div>
              {result.note && <p className="text-xs text-muted">{result.note}</p>}
              {result.proposalError && <p className="text-xs text-band-high">The proposed changes could not be used: {result.proposalError}</p>}
              {stage === 'revealed' && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-ink">Did your answer or understanding match?</span>
                  <Button size="sm" icon={<Check size={13} />} onClick={() => void mark(true)}>
                    Yes, correct
                  </Button>
                  <Button size="sm" icon={<X size={13} />} onClick={() => void mark(false)}>
                    No, incorrect
                  </Button>
                </div>
              )}
              {result.proposal && (
                <div className="flex items-center gap-2 border-t border-line pt-3">
                  <Button size="sm" variant="primary" onClick={() => setConfirming(true)}>
                    {result.proposal.kind === 'schedule' ? 'Review schedule changes' : result.proposal.kind === 'cards' ? 'Review flashcards to save' : 'Review note to save'}
                  </Button>
                  <span className="text-xs text-muted">Nothing is changed until you confirm.</span>
                </div>
              )}
            </>
          )}
          {stage === 'marked' && (
            <p className="text-xs text-muted" aria-live="polite">
              Calibration recorded.
            </p>
          )}
        </section>
      )}
      {notice && (
        <ErrorBanner tone="info" onDismiss={() => setNotice(null)}>
          {notice}
        </ErrorBanner>
      )}
      <ProposalDialog
        proposal={confirming && result?.proposal ? result.proposal : null}
        origin={result?.source === 'offline' ? 'user' : 'ai'}
        topicIds={result?.topicIds ?? []}
        onClose={() => setConfirming(false)}
        onApplied={(summary) => {
          setConfirming(false);
          setResult((r) => (r ? { ...r, proposal: undefined } : r));
          setNotice(summary);
        }}
      />
    </div>
  );
}
