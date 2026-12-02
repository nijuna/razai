/**
 * IndexedDB schema (design §4.3). One Dexie database per workspace:
 * `razai-user` for the student's own data and `razai-demo` for the Demo Student (C5).
 */
import Dexie, { type EntityTable, type Table } from 'dexie';
import type {
  ActivityEntry,
  Assessment,
  AssistantTurn,
  BlurtAttempt,
  Block,
  CapacityAdjustment,
  Card,
  ConceptGapSignal,
  Course,
  FocusSession,
  MetaRecord,
  Note,
  RecoveryBreak,
  RecoveryItem,
  ReviewLog,
  SecretRecord,
  Settings,
  Source,
  SourceSegment,
  SyllabusTopic,
  Task,
} from '@core/types';
import { emitStorageEvent } from './storageEvents';
import { tabSync } from './tabSync';

export type WorkspaceId = 'user' | 'demo';
export const WORKSPACE_IDS: readonly WorkspaceId[] = ['user', 'demo'];
export const dbNameFor = (id: WorkspaceId): string => `razai-${id}`;

export const SCHEMA_VERSION = 2;

export class RazaiDB extends Dexie {
  courses!: EntityTable<Course, 'id'>;
  topics!: EntityTable<SyllabusTopic, 'id'>;
  assessments!: EntityTable<Assessment, 'id'>;
  tasks!: EntityTable<Task, 'id'>;
  blocks!: EntityTable<Block, 'id'>;
  focusSessions!: EntityTable<FocusSession, 'id'>;
  notes!: EntityTable<Note, 'id'>;
  sources!: EntityTable<Source, 'id'>;
  segments!: Table<SourceSegment, [string, number]>;
  cards!: EntityTable<Card, 'id'>;
  reviews!: EntityTable<ReviewLog, 'id'>;
  blurts!: EntityTable<BlurtAttempt, 'id'>;
  gapSignals!: EntityTable<ConceptGapSignal, 'seq'>;
  recovery!: EntityTable<RecoveryItem, 'id'>;
  activity!: EntityTable<ActivityEntry, 'id'>;
  assistant!: EntityTable<AssistantTurn, 'id'>;
  settings!: EntityTable<Settings, 'id'>;
  secrets!: EntityTable<SecretRecord, 'provider'>;
  meta!: EntityTable<MetaRecord, 'key'>;
  breaks!: EntityTable<RecoveryBreak, 'id'>;
  capacity!: EntityTable<CapacityAdjustment, 'id'>;

  readonly workspaceId: WorkspaceId;

  constructor(workspaceId: WorkspaceId) {
    super(dbNameFor(workspaceId));
    this.workspaceId = workspaceId;

    this.version(1).stores({
      courses: 'id',
      topics: 'id, courseId',
      assessments: 'id, courseId, dueAt',
      tasks: 'id, courseId, deadline, status',
      blocks: 'id, start, kind, taskId, recoveryItemId',
      focusSessions: 'id, startedAt',
      notes: 'id, title, courseId',
      sources: 'id, kind, courseId',
      segments: '[sourceId+idx], sourceId',
      cards: 'id, noteId, fsrs.due',
      reviews: 'id, cardId, reviewedAt',
      blurts: 'id, sourceId, at',
      gapSignals: '++seq, topicId',
      recovery: 'id, kind, liveAt, status',
      activity: 'id, at',
      assistant: 'id, at',
      settings: 'id',
      secrets: 'provider',
      meta: 'key',
    });
    // v2 (Version 3): Activity Log keys for idempotency, gap-signal keys for Undo,
    // Recovery Breaks, and per-day capacity adjustments. Additive only; no data migration.
    this.version(2).stores({
      activity: 'id, at, key',
      gapSignals: '++seq, topicId, sourceKey',
      breaks: 'id, day',
      capacity: 'id, day',
    });
    // Future versions: add `this.version(N).stores({...}).upgrade(tx => ...)` here.

    // Announce every successful local write to other tabs (Task 29). Writes that
    // other tabs make arrive through their own middleware, never through this one.
    this.use({
      stack: 'dbcore',
      name: 'razai-tab-sync',
      create: (down) => ({
        ...down,
        table: (tableName) => {
          const table = down.table(tableName);
          return {
            ...table,
            mutate: (req) =>
              table.mutate(req).then((res) => {
                tabSync().announceMutation(workspaceId, tableName);
                return res;
              }),
          };
        },
      }),
    });

    // Another tab is opening a newer schema or deleting this database (Reset Demo): close so it can proceed (C6).
    this.on('versionchange', () => {
      this.close();
      emitStorageEvent({ type: 'versionchange', workspaceId });
      return false;
    });
    // This tab's upgrade is blocked by an older tab that has not closed.
    this.on('blocked', () => emitStorageEvent({ type: 'blocked', workspaceId }));
  }
}

/** Tables included in exports and the demo seed. `secrets` is deliberately excluded. */
export const DATA_TABLES = [
  'courses',
  'topics',
  'assessments',
  'tasks',
  'blocks',
  'focusSessions',
  'notes',
  'sources',
  'segments',
  'cards',
  'reviews',
  'blurts',
  'gapSignals',
  'recovery',
  'activity',
  'assistant',
  'settings',
  'meta',
  'breaks',
  'capacity',
] as const satisfies readonly (keyof RazaiDB)[];

export type DataTableName = (typeof DATA_TABLES)[number];
