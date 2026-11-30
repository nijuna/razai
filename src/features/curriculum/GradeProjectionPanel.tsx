import type { GradeProjection } from '@core/grade';
import { Badge, Button, Card, Input } from '@ui/index';
import { formatPct } from '@features/common/time';

interface Props {
  projection: GradeProjection;
  targetPct: number | undefined;
  onTargetChange: (v: number | undefined) => void;
  hasWhatIf: boolean;
  onResetWhatIf: () => void;
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div>
      <p className="text-xs text-muted">{label}</p>
      <p className={`mt-0.5 font-mono text-2xl ${accent ? 'text-gold' : 'text-ink'}`}>{value}</p>
    </div>
  );
}

export function GradeProjectionPanel({ projection: p, targetPct, onTargetChange, hasWhatIf, onResetWhatIf }: Props) {
  const remainingShare = p.totalWeight > 0 ? (p.remainingWeight / p.totalWeight) * 100 : 0;
  let verdict: { tone: 'light' | 'high' | 'overload' | 'gold'; text: string } | null = null;
  if (targetPct !== undefined && p.feasible !== undefined) {
    if (p.secured) verdict = { tone: 'light', text: 'Secured' };
    else if (p.feasible) verdict = { tone: 'gold', text: 'Reachable' };
    else verdict = { tone: 'overload', text: 'Not reachable' };
  }
  return (
    <Card
      title="Grade Projection"
      meta="Projected grade uses recorded scores, then what-if values, then the current average."
      actions={
        hasWhatIf && (
          <Button size="sm" variant="ghost" onClick={onResetWhatIf}>
            Clear what-if values
          </Button>
        )
      }
    >
      <div className="grid grid-cols-3 gap-4">
        <Stat label="Current" value={formatPct(p.currentPct)} />
        <Stat label="Projected" value={formatPct(p.projectedPct)} accent />
        <Stat label="Letter" value={p.letter ?? '–'} />
      </div>
      <p className="mt-2 font-mono text-xs text-muted">
        Graded {p.gradedWeight.toFixed(1)}% · open {p.remainingWeight.toFixed(1)}% · total {p.totalWeight.toFixed(1)}%
      </p>

      <div className="mt-4 border-t border-line pt-4">
        <label htmlFor="target-grade" className="text-xs text-muted">
          Target grade
        </label>
        <div className="mt-1 flex items-center gap-3">
          <input
            id="target-grade"
            type="range"
            min={0}
            max={100}
            step={1}
            value={targetPct ?? 0}
            onChange={(e) => onTargetChange(Number(e.target.value))}
            className="flex-1 accent-[var(--color-gold)]"
          />
          <Input
            aria-label="Target grade percentage"
            type="number"
            min={0}
            max={100}
            className="w-20 font-mono"
            value={targetPct ?? ''}
            onChange={(e) => onTargetChange(e.target.value === '' ? undefined : Math.min(100, Math.max(0, Number(e.target.value))))}
          />
          {verdict && <Badge tone={verdict.tone}>{verdict.text}</Badge>}
        </div>
        {targetPct !== undefined && (
          <p className="mt-2 text-sm text-ink" aria-live="polite">
            {p.requiredOnRemainingPct !== undefined ? (
              <>
                Required average on the remaining {remainingShare.toFixed(1)}% of the course:{' '}
                <span className="font-mono text-gold">{formatPct(Math.max(0, p.requiredOnRemainingPct))}</span>
                {p.requiredOnRemainingPct > 100 && ' (above 100%)'}
              </>
            ) : (
              <>No open assessments remain. The projected grade {p.feasible ? 'meets' : 'does not meet'} the target.</>
            )}
          </p>
        )}
      </div>

      {p.warnings.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1 text-xs text-band-high">
          {p.warnings.map((w, i) => (
            <li key={i}>
              {w.code === 'WEIGHTS_NOT_100' && `Weights sum to ${w.totalWeight.toFixed(1)}%, not 100%. Results are normalised.`}
              {w.code === 'NO_WEIGHT' && 'No assessment has a positive weight.'}
              {w.code === 'SCORE_OUT_OF_RANGE' && 'An assessment has a negative or invalid score.'}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
