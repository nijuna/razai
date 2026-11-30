import { Activity } from 'lucide-react';
import { ModuleOverview, type OverviewStat } from '@features/common/ModuleOverview';

const STATS: OverviewStat[] = [
  { label: 'Entries', count: (db) => db.activity.count() },
  { label: 'Undone', count: (db) => db.activity.filter((a) => a.undone).count() },
  { label: 'Focus sessions', count: (db) => db.focusSessions.count() },
  { label: 'Blurting attempts', count: (db) => db.blurts.count() },
];

export default function ActivityPage() {
  return (
    <ModuleOverview
      icon={<Activity size={24} />}
      description="Chronological record of cross-module changes, each with its cause and an undo action."
      stats={STATS}
      scheduled="Version 3, task 25"
    />
  );
}
