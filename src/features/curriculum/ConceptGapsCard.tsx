import type { ConceptGap } from '@core/graph';
import { Badge, Card } from '@ui/index';

export function severityTone(severity: number): 'overload' | 'high' | 'neutral' {
  return severity >= 2 ? 'overload' : severity >= 1 ? 'high' : 'neutral';
}

/** Concept Gaps for one course: unaddressed topics and topics with repeated recall misses. */
export function ConceptGapsCard({ gaps }: { gaps: ConceptGap[] }) {
  return (
    <Card title="Concept Gaps" meta={gaps.length ? 'Ordered by severity. Gaps also appear in red on the Concept Graph.' : undefined}>
      {gaps.length === 0 ? (
        <p className="text-sm text-muted">No Concept Gaps for this course.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {gaps.map((g) => (
            <li key={g.topicId} className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm text-ink">{g.title}</p>
                <p className="text-xs text-muted">{g.reasons.join(' · ')}</p>
              </div>
              <Badge tone={severityTone(g.severity)} mono>
                {g.severity.toFixed(1)}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
