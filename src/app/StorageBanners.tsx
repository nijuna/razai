import { useEffect, useState } from 'react';
import { onStorageEvent, type StorageEvent } from '@data/storageEvents';
import { ErrorBanner } from '@ui/index';

const MESSAGES: Record<StorageEvent['type'], string> = {
  blocked: 'Close other Razai tabs to finish updating local storage.',
  versionchange: 'Razai was updated in another tab. Reload this tab to continue.',
  quota: 'Browser storage is full. Export a backup from Settings, then remove unused sources.',
  'persist-denied': 'The browser may clear Razai data under storage pressure. Export backups regularly.',
  'remote-reset': 'This workspace was reset or restored in another Razai tab. This view now shows the new data.',
};

export function StorageBanners() {
  const [events, setEvents] = useState<StorageEvent['type'][]>([]);
  useEffect(
    () => onStorageEvent((e) => setEvents((prev) => (prev.includes(e.type) ? prev : [...prev, e.type]))),
    [],
  );
  if (events.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 px-6 pt-4">
      {events.map((type) => (
        <ErrorBanner
          key={type}
          tone={type === 'persist-denied' || type === 'remote-reset' ? 'info' : 'error'}
          onDismiss={() => setEvents((prev) => prev.filter((t) => t !== type))}
        >
          {MESSAGES[type]}
        </ErrorBanner>
      ))}
    </div>
  );
}
