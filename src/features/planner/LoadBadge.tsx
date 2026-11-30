import type { DailyLoad, LoadBand } from '@core/load';
import { Badge, type BadgeTone } from '@ui/index';

export const BAND_TONE: Record<LoadBand, BadgeTone> = {
  LIGHT: 'light',
  BALANCED: 'balanced',
  HIGH: 'high',
  OVERLOAD: 'overload',
};

export function loadSummary(l: DailyLoad): string {
  const b = l.breakdown;
  return [
    `Cognitive Load Index: ${l.band}`,
    `Score ${l.score.toFixed(2)} h-eq of ${(l.capacityMin / 60).toFixed(1)} h capacity (${Number.isFinite(l.ratio) ? Math.round(l.ratio * 100) : '∞'}%)`,
    `Effort ${b.effort.toFixed(2)} · deadline pressure ${b.pressure.toFixed(2)} · switching ${b.switching.toFixed(2)}`,
  ].join('\n');
}

export function LoadBadge({ load }: { load: DailyLoad }) {
  const pct = Number.isFinite(load.ratio) ? `${Math.round(load.ratio * 100)}%` : '–';
  return (
    <span title={loadSummary(load)} className="inline-flex items-center gap-1.5">
      <Badge tone={BAND_TONE[load.band]}>{load.band}</Badge>
      <span className="font-mono text-[11px] text-muted">{pct}</span>
      <span className="sr-only">{loadSummary(load)}</span>
    </span>
  );
}
