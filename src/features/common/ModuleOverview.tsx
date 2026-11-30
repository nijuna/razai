import type { ReactNode } from 'react';
import { useDbQuery } from '@data/hooks';
import type { RazaiDB } from '@data/db';
import { Card, EmptyState } from '@ui/index';

export interface OverviewStat {
  label: string;
  count: (db: RazaiDB) => Promise<number>;
}

export interface ModuleOverviewProps {
  description: string;
  stats: OverviewStat[];
  icon: ReactNode;
  /** Requirement reference shown until the module's full interface is built. */
  scheduled: string;
}

/**
 * Interim module view used until each module's interface task is complete.
 * Shows live record counts so seeded data can be verified.
 */
export function ModuleOverview({ description, stats, icon, scheduled }: ModuleOverviewProps) {
  const counts = useDbQuery((db) => Promise.all(stats.map((s) => s.count(db))), [stats]);
  const total = counts?.reduce((a, b) => a + b, 0) ?? 0;
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <p className="max-w-2xl text-muted">{description}</p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map((s, i) => (
          <Card key={s.label}>
            <p className="text-xs text-muted">{s.label}</p>
            <p className="mt-1 font-mono text-2xl text-ink">{counts?.[i] ?? '–'}</p>
          </Card>
        ))}
      </div>
      {counts && total === 0 && (
        <EmptyState icon={icon} title="No records yet" description="Load the Demo Student to explore this module with a seeded semester." />
      )}
      <p className="text-xs text-muted">Full interface: {scheduled}.</p>
    </div>
  );
}
