import { useEffect, useState } from 'react';
import { useWorkspace } from '@data/WorkspaceContext';
import { applyProposal, proposalEffects, type Proposal } from '@data/assistant';
import { Button, Dialog, ErrorBanner } from '@ui/index';

interface Props {
  proposal: Proposal | null;
  origin: 'ai' | 'user';
  topicIds: string[];
  onClose: () => void;
  onApplied: (summary: string) => void;
}

/**
 * Mandatory confirmation for every assistant-proposed change (architecture.md §2,
 * design §8.2). Nothing is written until the user selects Confirm.
 */
export function ProposalDialog({ proposal, origin, topicIds, onClose, onApplied }: Props) {
  const { db } = useWorkspace();
  const [lines, setLines] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setLines(null);
    setError(null);
    if (proposal) void proposalEffects(db, proposal, new Date().toISOString()).then((r) => setLines(r.lines));
  }, [db, proposal]);

  const title = proposal?.kind === 'schedule' ? 'Confirm schedule changes' : proposal?.kind === 'cards' ? 'Confirm new flashcards' : 'Confirm new note';
  return (
    <Dialog
      open={proposal !== null}
      onClose={onClose}
      title={title}
      className="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!lines || lines.length === 0}
            onClick={() => {
              if (!proposal) return;
              setBusy(true);
              void applyProposal(db, proposal, origin, topicIds)
                .then((r) => onApplied([r.entry.summary, ...r.cascade.map((c) => c.summary)].join(' ')))
                .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
                .finally(() => setBusy(false));
            }}
          >
            Confirm
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-muted">
        {origin === 'ai' ? 'These changes were proposed by the Study Assistant.' : 'These changes come from the deterministic rebalancer.'} Review them before applying. Every
        applied change is recorded in the Activity Log and can be undone.
      </p>
      {error && <ErrorBanner>{error}</ErrorBanner>}
      {!lines ? (
        <p className="text-sm text-muted">Preparing changes…</p>
      ) : lines.length === 0 ? (
        <p className="text-sm text-muted">None of the proposed changes apply to the current workspace.</p>
      ) : (
        <ul className="flex max-h-[50vh] flex-col gap-1.5 overflow-auto text-sm" aria-label="Proposed changes">
          {lines.map((l, i) => (
            <li key={i} className="rounded border border-line px-3 py-1.5 font-mono text-xs text-ink">
              {l}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
