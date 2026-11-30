import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { Assessment } from '@core/types';
import { Badge, Button, Card, Input } from '@ui/index';
import { formatDateTime, formatPct } from '@features/common/time';

interface Props {
  assessments: Assessment[];
  whatIf: Record<string, number | undefined>;
  droppedIds: string[];
  timeZone: string;
  onWhatIf: (id: string, v: number | undefined) => void;
  onAdd: () => void;
  onEdit: (a: Assessment) => void;
  onDelete: (a: Assessment) => void;
}

export function AssessmentTable({ assessments, whatIf, droppedIds, timeZone, onWhatIf, onAdd, onEdit, onDelete }: Props) {
  const total = assessments.reduce((s, a) => s + a.weightPct, 0);
  const sorted = [...assessments].sort(
    (a, b) => (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999') || a.title.localeCompare(b.title),
  );
  return (
    <Card
      title="Assessments"
      meta={`Total weight ${total.toFixed(1)}%`}
      actions={
        <Button size="sm" icon={<Plus size={14} />} onClick={onAdd}>
          Add assessment
        </Button>
      }
    >
      {sorted.length === 0 ? (
        <p className="py-4 text-sm text-muted">No assessments yet. Add the weighted components from the syllabus.</p>
      ) : (
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-4 py-2 font-normal">Assessment</th>
                <th className="px-2 py-2 text-right font-normal">Weight</th>
                <th className="px-2 py-2 font-normal">Due</th>
                <th className="px-2 py-2 text-right font-normal">Score</th>
                <th className="px-2 py-2 font-normal">What-if</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {sorted.map((a) => {
                const graded = a.scorePct !== undefined;
                const w = whatIf[a.id];
                return (
                  <tr key={a.id} className="border-b border-line/60 last:border-0">
                    <td className="px-4 py-2">
                      <div className="text-ink">{a.title}</div>
                      <div className="flex items-center gap-2 text-xs text-muted">
                        {a.category}
                        {droppedIds.includes(a.id) && <Badge>Dropped</Badge>}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-right font-mono">{a.weightPct}%</td>
                    <td className="px-2 py-2 font-mono text-xs text-muted">{a.dueAt ? formatDateTime(a.dueAt, timeZone) : '–'}</td>
                    <td className="px-2 py-2 text-right font-mono">{graded ? formatPct(a.scorePct) : <span className="text-muted">Ungraded</span>}</td>
                    <td className="px-2 py-2">
                      {!graded && (
                        <div className="flex items-center gap-2">
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={w ?? 0}
                            aria-label={`What-if score for ${a.title}`}
                            onChange={(e) => onWhatIf(a.id, Number(e.target.value))}
                            className={`w-24 accent-[var(--color-gold)] ${w === undefined ? 'opacity-40' : ''}`}
                          />
                          <Input
                            type="number"
                            min={0}
                            max={100}
                            aria-label={`What-if percentage for ${a.title}`}
                            placeholder="avg"
                            className="w-16 py-1 font-mono text-xs"
                            value={w ?? ''}
                            onChange={(e) => onWhatIf(a.id, e.target.value === '' ? undefined : Math.min(100, Math.max(0, Number(e.target.value))))}
                          />
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" aria-label={`Edit ${a.title}`} onClick={() => onEdit(a)} icon={<Pencil size={13} />} />
                        <Button size="sm" variant="ghost" aria-label={`Delete ${a.title}`} onClick={() => onDelete(a)} icon={<Trash2 size={13} />} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
