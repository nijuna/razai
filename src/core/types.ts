/**
 * Razai domain types (design §4.2).
 *
 * Conventions:
 * - `ISO` is an ISO-8601 UTC instant (`2026-10-29T14:00:00.000Z`).
 * - `DayKey` is a local calendar day `YYYY-MM-DD` in the workspace time zone.
 * - Every persisted entity carries `createdAt` / `updatedAt`.
 */

export type ID = string;
export type ISO = string;
export type DayKey = string;
export type CognitiveWeight = 1 | 2 | 3;

export interface Timestamps {
  createdAt: ISO;
  updatedAt: ISO;
}

export interface GradeBand {
  letter: string;
  /** Inclusive lower bound, in percent. */
  minPct: number;
}

export interface Course extends Timestamps {
  id: ID;
  code: string;
  title: string;
  color: string;
  credits: number;
  targetPct?: number;
  gradeScale: GradeBand[];
}

export interface SyllabusTopic extends Timestamps {
  id: ID;
  courseId: ID;
  title: string;
  order: number;
  covered: boolean;
  keywords: string[];
}

export interface Assessment extends Timestamps {
  id: ID;
  courseId: ID;
  title: string;
  category: string;
  weightPct: number;
  dueAt?: ISO;
  /** Undefined means ungraded. */
  scorePct?: number;
  whatIfPct?: number;
  /** Drop the N lowest graded items in this item's category. */
  dropLowestInCategory?: number;
  topicIds: ID[];
}

export type TaskSource = 'manual' | 'quickadd' | 'fsrs' | 'ai';

export interface Task extends Timestamps {
  id: ID;
  courseId?: ID;
  title: string;
  durationMin: number;
  weight: CognitiveWeight;
  deadline?: ISO;
  earliestStart?: ISO;
  splittable: boolean;
  status: 'todo' | 'done';
  source: TaskSource;
}

export type BlockKind = 'study' | 'class' | 'exam' | 'leisure' | 'review' | 'break';
export type BlockOrigin = 'user' | 'rebalancer' | 'rule' | 'ai';

export interface Block extends Timestamps {
  id: ID;
  kind: BlockKind;
  title?: string;
  start: ISO;
  end: ISO;
  taskId?: ID;
  recoveryItemId?: ID;
  courseId?: ID;
  pinned: boolean;
  origin: BlockOrigin;
}

export interface FocusSession extends Timestamps {
  id: ID;
  blockId?: ID;
  plannedMin: 25 | 50;
  breakMin: 5 | 10;
  startedAt: ISO;
  endedAt?: ISO;
  completed: boolean;
  nextMicroStep?: string;
}

export interface Note extends Timestamps {
  id: ID;
  title: string;
  body: string;
  courseId?: ID;
  topicIds: ID[];
}

export type SourceKind = 'youtube' | 'pdf' | 'web' | 'note';

export type SegmentLocator =
  | { kind: 'time'; startSec: number }
  | { kind: 'page'; page: number }
  | { kind: 'section'; heading: string };

export interface Source extends Timestamps {
  id: ID;
  kind: SourceKind;
  title: string;
  url?: string;
  courseId?: ID;
  topicIds: ID[];
  status: 'ready' | 'error';
  /** An `ApiErrorCode` from `shared/api.ts` when `status === 'error'`. */
  error?: string;
}

export interface SourceSegment {
  sourceId: ID;
  idx: number;
  text: string;
  locator: SegmentLocator;
}

export interface Chunk {
  id: string;
  sourceId: ID;
  text: string;
  locator: SegmentLocator;
  tokens: string[];
}

/** FSRS scheduling state. Mapped to and from `ts-fsrs` by `core/fsrs` (D2). */
export interface FsrsState {
  due: ISO;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  learningSteps: number;
  reps: number;
  lapses: number;
  /** 0 New, 1 Learning, 2 Review, 3 Relearning. */
  state: 0 | 1 | 2 | 3;
  lastReview?: ISO;
}

export interface Card extends Timestamps {
  id: string;
  noteId: ID;
  kind: 'cloze' | 'basic';
  front: string;
  back: string;
  fsrs: FsrsState;
  topicIds: ID[];
}

export type ReviewRating = 1 | 2 | 3 | 4;

export interface ReviewLog {
  id: ID;
  cardId: string;
  rating: ReviewRating;
  reviewedAt: ISO;
}

export interface BlurtAttempt {
  id: ID;
  sourceId: ID;
  topicIds: ID[];
  recallText: string;
  remembered: string[];
  missed: string[];
  score: number;
  at: ISO;
}

export interface ConceptGapSignal {
  /** Auto-increment key assigned by IndexedDB. */
  seq?: number;
  topicId: ID;
  kind: 'blurt_miss' | 'low_confidence' | 'card_lapse';
  strength: number;
  at: ISO;
}

export type RecoveryKind = 'film' | 'series' | 'book' | 'podcast' | 'sport' | 'workout' | 'game' | 'anime';
export type RecoveryProvider = 'tmdb' | 'openlibrary' | 'itunes' | 'thesportsdb' | 'jikan' | 'manual';

export interface RecoveryItem extends Timestamps {
  id: ID;
  kind: RecoveryKind;
  title: string;
  externalId?: string;
  provider?: RecoveryProvider;
  intensity: 'light' | 'heavy';
  durationMin?: number;
  liveAt?: ISO;
  pinned: boolean;
  status: 'planned' | 'in_progress' | 'done';
  progress?: string;
}

export type AssistantMode = 'socratic' | 'simplifier' | 'practice' | 'schedule';

export interface AssistantTurn {
  id: ID;
  mode: AssistantMode;
  prompt: string;
  response: string;
  confidence?: 1 | 2 | 3 | 4 | 5;
  correct?: boolean;
  topicIds: ID[];
  at: ISO;
  cached: boolean;
}

/**
 * Activity Log entry. `effects` / `undo` hold `Effect` values from `core/rules`
 * (Version 3); typed loosely here so the schema exists from Version 1.
 */
export interface ActivityEntry {
  id: ID;
  at: ISO;
  cause: string;
  rule: string;
  summary: string;
  effects: unknown[];
  undo?: unknown[];
  undone: boolean;
  depth: number;
}

export type FocusPreset = '25/5' | '50/10';
export type AiProviderId = 'openai' | 'anthropic' | 'gemini';

export interface Settings {
  id: 'settings';
  timeZone: string;
  /** Focused-work capacity in minutes, indexed Sunday (0) to Saturday (6). */
  capacityMinByWeekday: number[];
  /** Working window for the rebalancer, minutes after local midnight. */
  workingHours: { startMin: number; endMin: number };
  focusPreset: FocusPreset;
  interleave: boolean;
  aiProvider?: AiProviderId;
  aiModel?: string;
}

/** One BYOK key per provider. Stored in its own object store and never exported. */
export interface SecretRecord {
  provider: AiProviderId | 'tmdb';
  key: string;
}

export interface MetaRecord {
  key: string;
  value: string | number | boolean;
}
