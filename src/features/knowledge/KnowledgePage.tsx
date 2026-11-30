import { Network } from 'lucide-react';
import { ModuleOverview, type OverviewStat } from '@features/common/ModuleOverview';

const STATS: OverviewStat[] = [
  { label: 'Notes', count: (db) => db.notes.count() },
  { label: 'Syllabus topics', count: (db) => db.topics.count() },
  { label: 'Uncovered topics', count: (db) => db.topics.filter((t) => !t.covered).count() },
  { label: 'Gap signals', count: (db) => db.gapSignals.count() },
];

export default function KnowledgePage() {
  return (
    <ModuleOverview
      icon={<Network size={24} />}
      description="Markdown and KaTeX notes with wikilinks, and a force-directed graph of notes, sources, and syllabus topics."
      stats={STATS}
      scheduled="Version 1, task 11 and Version 2, task 18"
    />
  );
}
