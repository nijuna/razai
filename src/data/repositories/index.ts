/**
 * Typed repositories per entity (task 2.4). Writes go through `write()` so the
 * first write requests persistent storage and quota errors become banners.
 */
import type { ISO, SecretRecord, Settings } from '@core/types';
import type { RazaiDB } from '../db';
import { createRepository, write } from './base';
import { defaultSettings } from '../settings';

export type { Repository } from './base';

const systemClock = (): ISO => new Date().toISOString();

export function createRepositories(db: RazaiDB, clock: () => ISO = systemClock) {
  return {
    courses: createRepository(db, db.courses, clock),
    topics: createRepository(db, db.topics, clock),
    assessments: createRepository(db, db.assessments, clock),
    tasks: createRepository(db, db.tasks, clock),
    blocks: createRepository(db, db.blocks, clock),
    focusSessions: createRepository(db, db.focusSessions, clock),
    notes: createRepository(db, db.notes, clock),
    sources: createRepository(db, db.sources, clock),
    cards: createRepository(db, db.cards, clock),
    recovery: createRepository(db, db.recovery, clock),

    topicsForCourse: (courseId: string) => db.topics.where('courseId').equals(courseId).sortBy('order'),
    assessmentsForCourse: (courseId: string) => db.assessments.where('courseId').equals(courseId).toArray(),
    blocksBetween: (startIso: ISO, endIso: ISO) => db.blocks.where('start').between(startIso, endIso, true, false).toArray(),
    segmentsForSource: (sourceId: string) => db.segments.where('sourceId').equals(sourceId).sortBy('idx'),

    settings: {
      async get(): Promise<Settings> {
        return (await db.settings.get('settings')) ?? defaultSettings();
      },
      save: (s: Settings) => write(db, () => db.settings.put(s)),
    },

    /** BYOK keys. Never included in exports or logs (design §4.2). */
    secrets: {
      get: (provider: SecretRecord['provider']) => db.secrets.get(provider),
      set: (record: SecretRecord) => write(db, () => db.secrets.put(record)),
      remove: (provider: SecretRecord['provider']) => write(db, () => db.secrets.delete(provider)),
    },

    meta: {
      get: async (key: string) => (await db.meta.get(key))?.value,
      set: (key: string, value: string | number | boolean) => write(db, () => db.meta.put({ key, value })),
    },
  };
}

export type Repositories = ReturnType<typeof createRepositories>;
