import type { Settings } from '@core/types';
import { DEFAULT_CAPACITY_MIN } from '@core/load/constants';

export function detectTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function defaultSettings(timeZone: string = detectTimeZone()): Settings {
  return {
    id: 'settings',
    timeZone,
    // Sunday rest-light, weekdays 6 h, Saturday 4 h.
    capacityMinByWeekday: [120, DEFAULT_CAPACITY_MIN, DEFAULT_CAPACITY_MIN, DEFAULT_CAPACITY_MIN, DEFAULT_CAPACITY_MIN, DEFAULT_CAPACITY_MIN, 240],
    workingHours: { startMin: 8 * 60, endMin: 22 * 60 },
    focusPreset: '25/5',
    interleave: false,
  };
}
