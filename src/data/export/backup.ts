/**
 * JSON backup export and import (C6). Covers every data table and never the
 * `secrets` store, so BYOK keys are not exported or overwritten.
 */
import { z } from 'zod';
import { DATA_TABLES, type DataTableName, type RazaiDB } from '../db';
import { write } from '../repositories/base';
import { tabSync } from '../tabSync';

export const BACKUP_FORMAT = 'razai-backup';
export const BACKUP_VERSION = 2;

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  workspace: string;
  tables: Partial<Record<DataTableName, unknown[]>>;
}

export async function buildBackup(db: RazaiDB, now: string): Promise<Backup> {
  const tables: Backup['tables'] = {};
  for (const name of DATA_TABLES) tables[name] = await db.table(name).toArray();
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now, workspace: db.workspaceId, tables };
}

const BackupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.number().int().min(1).max(BACKUP_VERSION),
  exportedAt: z.string(),
  workspace: z.string(),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
});

export type ImportCheck = { ok: true; backup: Backup; counts: Record<string, number> } | { ok: false; reason: string };

export function parseBackup(text: string): ImportCheck {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'The file is not valid JSON.' };
  }
  const parsed = BackupSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: 'The file is not a Razai backup.' };
  const unknown = Object.keys(parsed.data.tables).filter((t) => !(DATA_TABLES as readonly string[]).includes(t));
  if (unknown.length) return { ok: false, reason: `The backup contains unknown tables: ${unknown.join(', ')}.` };
  const counts = Object.fromEntries(Object.entries(parsed.data.tables).map(([k, v]) => [k, v.length]));
  return { ok: true, backup: parsed.data as Backup, counts };
}

/** Replace all data tables with the backup in one transaction. Secrets are untouched. */
export async function restoreBackup(db: RazaiDB, backup: Backup): Promise<void> {
  await write(db, () =>
    db.transaction('rw', DATA_TABLES.map((t) => db.table(t)), async () => {
      for (const name of DATA_TABLES) {
        const table = db.table(name);
        await table.clear();
        const rows = backup.tables[name];
        if (rows?.length) await table.bulkPut(rows);
      }
    }),
  );
  tabSync().announceReset(db.workspaceId, 'backup-restore');
}
