/**
 * Shape of `fixtures/demo-student.json`. Times are relative so the seed is
 * always current (design §9, C5):
 * - `{ day, time }` — `day` is an offset from the anchor Monday (Thursday = 3).
 * - `{ ago, time }` — `ago` is whole days before today.
 */
import type {
  Assessment,
  BlockKind,
  CognitiveWeight,
  ConceptGapSignal,
  Course,
  RecoveryItem,
  Source,
  SyllabusTopic,
} from '@core/types';

export type RelTime = { day: number; time: string } | { ago: number; time: string };

export interface FixtureSegment {
  text: string;
  /** YouTube transcript start time in seconds. */
  t?: number;
  page?: number;
  heading?: string;
}

export interface DemoFixtures {
  student: { name: string; programme: string; semesterWeek: number };
  gradeScale: Course['gradeScale'];
  courses: Omit<Course, 'createdAt' | 'updatedAt' | 'gradeScale'>[];
  topics: Omit<SyllabusTopic, 'createdAt' | 'updatedAt'>[];
  assessments: (Omit<Assessment, 'createdAt' | 'updatedAt' | 'dueAt'> & { due?: RelTime })[];
  tasks: {
    id: string;
    courseId?: string;
    title: string;
    durationMin: number;
    weight: CognitiveWeight;
    deadline?: RelTime;
    splittable: boolean;
    status: 'todo' | 'done';
  }[];
  /** Weekly classes, expanded across the weeks around the anchor week. */
  recurringClasses: { courseId: string; title: string; weekdays: number[]; start: string; end: string }[];
  blocks: {
    id: string;
    kind: BlockKind;
    title: string;
    day: number;
    start: string;
    end: string;
    taskId?: string;
    courseId?: string;
    recoveryItemId?: string;
    pinned: boolean;
  }[];
  notes: { id: string; title: string; courseId?: string; topicIds: string[]; body: string }[];
  sources: (Omit<Source, 'createdAt' | 'updatedAt' | 'status'> & { segments: FixtureSegment[] })[];
  recovery: (Omit<RecoveryItem, 'createdAt' | 'updatedAt' | 'liveAt'> & { live?: RelTime })[];
  focusSessions: { id: string; at: RelTime; plannedMin: 25 | 50; breakMin: 5 | 10; nextMicroStep?: string }[];
  blurts: {
    id: string;
    sourceId: string;
    topicIds: string[];
    recallText: string;
    remembered: string[];
    missed: string[];
    score: number;
    at: RelTime;
  }[];
  gapSignals: (Omit<ConceptGapSignal, 'seq' | 'at'> & { at: RelTime })[];
}
