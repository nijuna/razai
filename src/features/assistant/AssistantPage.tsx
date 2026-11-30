import { MessageSquareText } from 'lucide-react';
import { ModuleOverview, type OverviewStat } from '@features/common/ModuleOverview';

const STATS: OverviewStat[] = [
  { label: 'Assistant turns', count: (db) => db.assistant.count() },
  { label: 'Calibrated turns', count: (db) => db.assistant.filter((t) => t.confidence !== undefined).count() },
  { label: 'Gap signals', count: (db) => db.gapSignals.count() },
  { label: 'Sources available', count: (db) => db.sources.count() },
];

export default function AssistantPage() {
  return (
    <ModuleOverview
      icon={<MessageSquareText size={24} />}
      description="Socratic Examiner, Concept Simplifier, Practice Generator, and Schedule Advisor, with confidence calibration."
      stats={STATS}
      scheduled="Version 3, task 24"
    />
  );
}
