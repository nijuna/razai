import { Library } from 'lucide-react';
import { ModuleOverview, type OverviewStat } from '@features/common/ModuleOverview';

const STATS: OverviewStat[] = [
  { label: 'Sources', count: (db) => db.sources.count() },
  { label: 'Source segments', count: (db) => db.segments.count() },
  { label: 'Blurting attempts', count: (db) => db.blurts.count() },
  { label: 'Review cards', count: (db) => db.cards.count() },
];

export default function NotebookPage() {
  return (
    <ModuleOverview
      icon={<Library size={24} />}
      description="Lecture transcripts, PDFs, web articles, and notes with cited retrieval, Blurting, spaced repetition, SQ3R, Feynman, and Audio Overview."
      stats={STATS}
      scheduled="Version 2, tasks 14-20"
    />
  );
}
