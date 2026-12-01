/**
 * Demo Student generator (design §9, requirement V1.1).
 *
 * Pure: the same `now` and `timeZone` always produce the same bundle. This
 * module and its JSON fixtures are loaded lazily, only when the user clicks
 * "Load Demo Student".
 */
import type {
  Assessment,
  Block,
  BlurtAttempt,
  Card,
  ConceptGapSignal,
  Course,
  DayKey,
  FocusSession,
  ISO,
  MetaRecord,
  Note,
  RecoveryItem,
  ReviewLog,
  ReviewRating,
  Settings,
  Source,
  SourceSegment,
  SyllabusTopic,
  Task,
} from '@core/types';
import { MINUTE_MS, addDays, toDayKey, toISO, toMs, weekdayOf, zonedTimeToMs } from '@core/time';
import { extractCards } from '@core/notes';
import { newCardState, review } from '@core/fsrs';
import fixturesJson from './fixtures/demo-student.json';
import type { DemoFixtures, FixtureSegment, RelTime } from './fixtureTypes';
import { defaultSettings } from '../settings';

const fixtures = fixturesJson as unknown as DemoFixtures;

export const DEMO_FIXTURES: DemoFixtures = fixtures;

export interface SeedBundle {
  anchorMonday: DayKey;
  overloadedDay: DayKey;
  courses: Course[];
  topics: SyllabusTopic[];
  assessments: Assessment[];
  tasks: Task[];
  blocks: Block[];
  focusSessions: FocusSession[];
  notes: Note[];
  sources: Source[];
  segments: SourceSegment[];
  recovery: RecoveryItem[];
  cards: Card[];
  reviews: ReviewLog[];
  blurts: BlurtAttempt[];
  gapSignals: ConceptGapSignal[];
  settings: Settings;
  meta: MetaRecord[];
}

/** Notes that are also added to the Notebook as sources. */
const DEMO_NOTE_SOURCES = ['n-hash', 'n-induction'];

/** Review histories as [days ago, rating] pairs, cycled across cards. */
const REVIEW_PATTERNS: [number, ReviewRating][][] = [
  [],
  [[6, 3]],
  [
    [12, 3],
    [8, 3],
  ],
  // Easy graduates a new card to Review; Again two days ago is then a lapse.
  [
    [16, 4],
    [2, 1],
  ],
  [
    [20, 3],
    [14, 4],
  ],
];

/** Weeks of recurring classes to expand around the anchor week. */
const CLASS_WEEK_OFFSETS = [-1, 0, 1] as const;
/** The overloaded Thursday must be at least this many days ahead (design §9). */
export const MIN_DAYS_BEFORE_OVERLOAD = 2;

const parseHHMM = (s: string): number => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) throw new RangeError(`Invalid time: ${s}`);
  return Number(m[1]) * 60 + Number(m[2]);
};

/**
 * Monday of the week whose Thursday is the first Thursday at least two days
 * after today, so the overloaded day is always upcoming and can be rebalanced.
 */
export function demoAnchorMonday(now: ISO, timeZone: string): DayKey {
  const today = toDayKey(now, timeZone);
  for (let i = MIN_DAYS_BEFORE_OVERLOAD; i < MIN_DAYS_BEFORE_OVERLOAD + 7; i++) {
    const d = addDays(today, i);
    if (weekdayOf(d) === 4) return addDays(d, -3);
  }
  /* c8 ignore next */
  throw new Error('unreachable');
}

export function generateDemoStudent(now: ISO, timeZone: string): SeedBundle {
  const anchor = demoAnchorMonday(now, timeZone);
  const today = toDayKey(now, timeZone);
  const stamp = { createdAt: now, updatedAt: now };

  const at = (t: RelTime): ISO => {
    const day = 'day' in t ? addDays(anchor, t.day) : addDays(today, -t.ago);
    return toISO(zonedTimeToMs(day, parseHHMM(t.time), timeZone));
  };
  const span = (dayOffset: number, start: string, end: string): { start: ISO; end: ISO } => {
    const day = addDays(anchor, dayOffset);
    return {
      start: toISO(zonedTimeToMs(day, parseHHMM(start), timeZone)),
      end: toISO(zonedTimeToMs(day, parseHHMM(end), timeZone)),
    };
  };

  const courses: Course[] = fixtures.courses.map((c) => ({ ...c, gradeScale: fixtures.gradeScale, ...stamp }));
  const topics: SyllabusTopic[] = fixtures.topics.map((t) => ({ ...t, ...stamp }));

  const assessments: Assessment[] = fixtures.assessments.map(({ due, ...a }) => ({
    ...a,
    ...(due ? { dueAt: at(due) } : {}),
    ...stamp,
  }));

  const tasks: Task[] = fixtures.tasks.map(({ deadline, ...t }) => ({
    ...t,
    ...(deadline ? { deadline: at(deadline) } : {}),
    source: 'manual',
    ...stamp,
  }));

  const blocks: Block[] = [];
  for (const week of CLASS_WEEK_OFFSETS) {
    for (const c of fixtures.recurringClasses) {
      for (const wd of c.weekdays) {
        const dayOffset = week * 7 + (wd - 1);
        blocks.push({
          id: `b-class-${c.courseId}-${dayOffset}`,
          kind: 'class',
          title: c.title,
          ...span(dayOffset, c.start, c.end),
          courseId: c.courseId,
          pinned: true,
          origin: 'user',
          ...stamp,
        });
      }
    }
  }
  for (const b of fixtures.blocks) {
    const { day, start, end, ...rest } = b;
    blocks.push({ ...rest, ...span(day, start, end), origin: 'user', ...stamp });
  }
  blocks.sort((a, b) => toMs(a.start) - toMs(b.start) || (a.id < b.id ? -1 : 1));

  const notes: Note[] = fixtures.notes.map((n) => ({ ...n, ...stamp }));

  const sources: Source[] = [];
  const segments: SourceSegment[] = [];
  for (const { segments: segs, ...s } of fixtures.sources) {
    sources.push({ ...s, status: 'ready', ...stamp });
    segs.forEach((seg, idx) => segments.push({ sourceId: s.id, idx, text: seg.text, locator: locatorOf(seg) }));
  }

  const recovery: RecoveryItem[] = fixtures.recovery.map(({ live, ...r }) => ({
    ...r,
    ...(live ? { liveAt: at(live) } : {}),
    ...stamp,
  }));

  const focusSessions: FocusSession[] = fixtures.focusSessions.map((f) => {
    const startedAt = at(f.at);
    return {
      id: f.id,
      plannedMin: f.plannedMin,
      breakMin: f.breakMin,
      startedAt,
      endedAt: toISO(toMs(startedAt) + f.plannedMin * MINUTE_MS),
      completed: true,
      ...(f.nextMicroStep ? { nextMicroStep: f.nextMicroStep } : {}),
      ...stamp,
    };
  });

  // Two notes are also Notebook sources, so Notebook Chat can cite [[Note]] excerpts.
  for (const noteId of DEMO_NOTE_SOURCES) {
    const n = notes.find((x) => x.id === noteId);
    if (n) sources.push({ id: `src-note-${n.id}`, kind: 'note', title: n.title, noteId: n.id, courseId: n.courseId, topicIds: [...n.topicIds], status: 'ready', ...stamp });
  }

  // Flashcards from note text, with a replayed review history so the queue is realistic:
  // some new, some reviewed and due later, some lapsed and due soon.
  const cards: Card[] = [];
  const reviews: ReviewLog[] = [];
  let k = 0;
  for (const n of notes) {
    for (const c of extractCards(n)) {
      const history = REVIEW_PATTERNS[k % REVIEW_PATTERNS.length]!;
      let fsrs = newCardState(toISO(toMs(now) - 30 * 86_400_000));
      history.forEach(([ago, rating], i) => {
        const when = toISO(zonedTimeToMs(addDays(today, -ago), 18 * 60 + i, timeZone));
        fsrs = review(fsrs, rating, when).state;
        reviews.push({ id: `rv-${c.id}-${i}`, cardId: c.id, rating, reviewedAt: when });
      });
      if (history.length === 0) fsrs = newCardState(now);
      cards.push({ ...c, fsrs, createdAt: now, updatedAt: now });
      k++;
    }
  }

  const blurts: BlurtAttempt[] = fixtures.blurts.map((b) => ({ ...b, at: at(b.at) }));
  const gapSignals: ConceptGapSignal[] = fixtures.gapSignals.map((g) => ({ ...g, at: at(g.at) }));

  const settings: Settings = defaultSettings(timeZone);

  const meta: MetaRecord[] = [
    { key: 'seededAt', value: now },
    { key: 'demoAnchorMonday', value: anchor },
    { key: 'demoStudentName', value: fixtures.student.name },
    { key: 'demoProgramme', value: fixtures.student.programme },
    { key: 'demoSemesterWeek', value: fixtures.student.semesterWeek },
  ];

  return {
    anchorMonday: anchor,
    overloadedDay: addDays(anchor, 3),
    courses,
    topics,
    assessments,
    tasks,
    blocks,
    focusSessions,
    notes,
    sources,
    segments,
    recovery,
    cards,
    reviews,
    blurts,
    gapSignals,
    settings,
    meta,
  };
}

function locatorOf(seg: FixtureSegment): SourceSegment['locator'] {
  if (seg.t !== undefined) return { kind: 'time', startSec: seg.t };
  if (seg.page !== undefined) return { kind: 'page', page: seg.page };
  return { kind: 'section', heading: seg.heading ?? '' };
}
