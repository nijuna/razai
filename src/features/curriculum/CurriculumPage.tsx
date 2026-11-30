import { BookOpen } from 'lucide-react';
import { ModuleOverview, type OverviewStat } from '@features/common/ModuleOverview';

const STATS: OverviewStat[] = [
  { label: 'Courses', count: (db) => db.courses.count() },
  { label: 'Syllabus topics', count: (db) => db.topics.count() },
  { label: 'Assessments', count: (db) => db.assessments.count() },
  { label: 'Graded', count: (db) => db.assessments.filter((a) => a.scorePct !== undefined).count() },
];

export default function CurriculumPage() {
  return (
    <ModuleOverview
      icon={<BookOpen size={24} />}
      description="Courses, syllabus topics, weighted assessments, Grade Projection and What-If analysis, and Concept Gaps."
      stats={STATS}
      scheduled="Version 1, task 8"
    />
  );
}
