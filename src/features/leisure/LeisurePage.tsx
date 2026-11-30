import { Trophy } from 'lucide-react';
import { ModuleOverview, type OverviewStat } from '@features/common/ModuleOverview';

const STATS: OverviewStat[] = [
  { label: 'Recovery items', count: (db) => db.recovery.count() },
  { label: 'In progress', count: (db) => db.recovery.where('status').equals('in_progress').count() },
  { label: 'Pinned', count: (db) => db.recovery.filter((r) => r.pinned).count() },
  { label: 'Leisure blocks', count: (db) => db.blocks.where('kind').equals('leisure').count() },
];

export default function LeisurePage() {
  return (
    <ModuleOverview
      icon={<Trophy size={24} />}
      description="Films and series, books, podcasts, sports and fitness, and games and anime, scheduled around academic load."
      stats={STATS}
      scheduled="Version 3, task 23"
    />
  );
}
