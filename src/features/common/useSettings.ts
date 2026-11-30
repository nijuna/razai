import { useDbQuery } from '@data/hooks';
import { defaultSettings } from '@data/settings';
import type { Settings } from '@core/types';

/** Live workspace settings; defaults until settings are saved. */
export function useSettings(): Settings | undefined {
  return useDbQuery(async (db) => (await db.settings.get('settings')) ?? defaultSettings());
}
