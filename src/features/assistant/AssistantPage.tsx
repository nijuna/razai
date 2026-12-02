import { calibration, MODE_LABEL } from '@core/ai';
import { useDbQuery } from '@data/hooks';
import { Card } from '@ui/index';
import { useSettings } from '@features/common/useSettings';
import { formatDateTime } from '@features/common/time';
import { AssistantPanel } from './AssistantPanel';

export default function AssistantPage() {
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col gap-4">
        <p className="max-w-3xl text-muted">
          Four study modes. Rate your confidence before each answer is revealed, then mark whether you were right; high confidence with a wrong answer adds a Concept Gap
          signal. Open this panel from any module with Ctrl+J or Ctrl+Shift+K.
        </p>
        <AssistantPanel />
      </div>
      <CalibrationCard />
    </div>
  );
}

/** Metacognitive Confidence Calibration: accuracy per confidence level. */
export function CalibrationCard() {
  const settings = useSettings();
  const turns = useDbQuery((d) => d.assistant.orderBy('at').reverse().toArray());
  if (!turns || !settings) return null;
  const rows = calibration(turns);
  const marked = turns.filter((t) => t.correct !== undefined);
  const overconfident = marked.filter((t) => (t.confidence ?? 0) >= 4 && t.correct === false).length;
  return (
    <aside className="flex flex-col gap-4">
      <Card title="Confidence calibration" meta={marked.length ? `${marked.length} marked answers; ${overconfident} confident but incorrect.` : 'No marked answers yet.'}>
        <table className="w-full text-xs" aria-label="Accuracy by confidence level">
          <thead>
            <tr className="text-left text-muted">
              <th className="py-1 font-normal">Confidence</th>
              <th className="py-1 font-normal">Correct</th>
              <th className="py-1 font-normal" aria-hidden />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const pct = r.total ? Math.round((r.correct / r.total) * 100) : null;
              return (
                <tr key={r.level}>
                  <td className="py-1 font-mono text-ink">{r.level}/5</td>
                  <td className="py-1 font-mono text-muted">{pct === null ? '–' : `${pct}% of ${r.total}`}</td>
                  <td className="w-1/2 py-1">
                    <div className="h-2 rounded-sm bg-line">
                      <div className="h-2 rounded-sm bg-gold" style={{ width: `${pct ?? 0}%` }} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted">Well-calibrated answers show higher accuracy at higher confidence.</p>
      </Card>
      <Card title="Recent questions">
        <ul className="flex flex-col gap-2 text-xs">
          {turns.slice(0, 8).map((t) => (
            <li key={t.id} className="flex flex-col">
              <span className="text-ink">{t.prompt}</span>
              <span className="text-muted">
                {MODE_LABEL[t.mode]} · {formatDateTime(t.at, settings.timeZone)} · confidence {t.confidence ?? '–'}/5
                {t.correct !== undefined && ` · ${t.correct ? 'correct' : 'incorrect'}`}
                {t.cached && ' · cached'}
              </span>
            </li>
          ))}
          {turns.length === 0 && <li className="text-muted">No questions yet.</li>}
        </ul>
      </Card>
    </aside>
  );
}
