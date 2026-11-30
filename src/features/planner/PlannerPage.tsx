import { CalendarRange } from 'lucide-react';
import { ModuleOverview, type OverviewStat } from '@features/common/ModuleOverview';

const STATS: OverviewStat[] = [
  { label: 'Open tasks', count: (db) => db.tasks.where('status').equals('todo').count() },
  { label: 'Completed tasks', count: (db) => db.tasks.where('status').equals('done').count() },
  { label: 'Scheduled blocks', count: (db) => db.blocks.count() },
  { label: 'Focus sessions', count: (db) => db.focusSessions.count() },
];

export default function PlannerPage() {
  return (
    <ModuleOverview
      icon={<CalendarRange size={24} />}
      description="Weekly schedule, Cognitive Load Index, deterministic auto-rebalancing, interleaved study blocks, focus timer, and calendar export."
      stats={STATS}
      scheduled="Version 1, tasks 9-10"
    />
  );
}
