import { useMemo, useState } from 'react';
import { CalendarPlus, Dumbbell, Pin, PinOff, Plus, Search, Trash2 } from 'lucide-react';
import type { RecoveryItem, RecoveryKind } from '@core/types';
import { isLiveMatch } from '@core/leisure';
import { addDays, toDayKey } from '@core/time';
import type { MediaProvider, RecoveryCandidate } from '@shared/api';
import { api } from '@data/api';
import { useWorkspace } from '@data/WorkspaceContext';
import { useDbQuery } from '@data/hooks';
import { deleteRecoveryWithBlocks, itemFromCandidate, logWorkout, pinLiveMatch, scheduleRecovery, unpinLiveMatch, defaultIntensity } from '@data/leisure';
import { Badge, Button, Card, Dialog, EmptyState, ErrorBanner, Field, Input, Select, Tabs } from '@ui/index';
import { useSettings } from '@features/common/useSettings';
import { formatDateTime, formatMinutes, fromDateTimeLocal, toDateTimeLocal } from '@features/common/time';
import { useServerStatus } from '@features/notebook/useServerStatus';

type TabKey = 'screen' | 'books' | 'podcasts' | 'sport' | 'play';
const TABS: { key: TabKey; label: string; kinds: RecoveryKind[]; provider?: MediaProvider; hint: string }[] = [
  { key: 'screen', label: 'Films & Series', kinds: ['film', 'series'], provider: 'tmdb', hint: 'Search uses your own TMDb key, or add titles manually.' },
  { key: 'books', label: 'Books', kinds: ['book'], provider: 'openlibrary', hint: 'Search Open Library.' },
  { key: 'podcasts', label: 'Podcasts', kinds: ['podcast'], provider: 'itunes', hint: 'Search the Apple Podcasts directory.' },
  { key: 'sport', label: 'Sports & Fitness', kinds: ['sport', 'workout'], provider: 'thesportsdb', hint: 'Search a team on TheSportsDB, then add an upcoming fixture.' },
  { key: 'play', label: 'Games & Anime', kinds: ['game', 'anime'], provider: 'jikan', hint: 'Search anime on Jikan (MyAnimeList). Add games manually.' },
];
const KIND_LABEL: Record<RecoveryKind, string> = { film: 'Film', series: 'Series', book: 'Book', podcast: 'Podcast', sport: 'Live sport', workout: 'Workout', game: 'Game', anime: 'Anime' };
const STATUS_LABEL: Record<RecoveryItem['status'], string> = { planned: 'Planned', in_progress: 'In progress', done: 'Done' };

export default function LeisurePage() {
  const { db, repos } = useWorkspace();
  const settings = useSettings();
  const server = useServerStatus();
  const [tab, setTab] = useState<TabKey>('screen');
  const data = useDbQuery(async (d) => {
    const [items, blocks, tmdb] = await Promise.all([d.recovery.toArray(), d.blocks.where('kind').equals('leisure').toArray(), d.secrets.get('tmdb')]);
    return { items, blocks, hasTmdbKey: !!tmdb?.key };
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scheduling, setScheduling] = useState<RecoveryItem | null>(null);
  const [adding, setAdding] = useState(false);
  const def = TABS.find((t) => t.key === tab)!;

  if (!data || !settings) return null;
  const tz = settings.timeZone;
  const items = data.items.filter((i) => def.kinds.includes(i.kind)).sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || a.title.localeCompare(b.title));
  const blocksFor = (id: string) => data.blocks.filter((b) => b.recoveryItemId === id && Date.parse(b.end) > Date.now());

  const report = (summaries: string[]) => setNotice(summaries.length ? summaries.join(' ') : null);
  const onPin = async (item: RecoveryItem) => {
    try {
      if (item.pinned) report([(await unpinLiveMatch(db, item)).entry.summary]);
      else report((await pinLiveMatch(db, item.id)).map((e) => e.summary));
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <p className="max-w-3xl text-muted">
        Recovery is scheduled around academic load. Heavy items on HIGH or OVERLOAD days are moved to the weekend automatically, pinned live matches keep their slot and reduce
        that day's study capacity, and completed focus sessions unlock Recovery Breaks.
      </p>
      <Tabs<TabKey> items={TABS} value={tab} onChange={(t) => (setTab(t), setNotice(null))} label="Recovery categories" />
      {notice && (
        <ErrorBanner tone="info" onDismiss={() => setNotice(null)}>
          {notice}
        </ErrorBanner>
      )}
      {error && <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section className="flex flex-col gap-3" aria-label={`${def.label} list`}>
          <div className="flex items-center justify-between">
            <h2 className="text-lg">{def.label}</h2>
            <Button size="sm" icon={<Plus size={14} />} onClick={() => setAdding(true)}>
              Add manually
            </Button>
          </div>
          {items.length === 0 ? (
            <EmptyState title={`No ${def.label.toLowerCase()} yet`} description="Search a catalogue or add an item manually." />
          ) : (
            <ul className="flex flex-col gap-2">
              {items.map((item) => (
                <li key={item.id} className="rounded-md border border-line bg-surface px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-ink">
                        {item.title} {item.pinned && <Pin size={12} className="inline text-gold" aria-label="Pinned" />}
                      </p>
                      <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
                        <span>{KIND_LABEL[item.kind]}</span>
                        {item.subtitle && <span>{item.subtitle}</span>}
                        {item.durationMin && <span className="font-mono">{formatMinutes(item.durationMin)}</span>}
                        {item.liveAt && <span className="font-mono">Live {formatDateTime(item.liveAt, tz)}</span>}
                        {item.doneAt && <span className="font-mono">Done {formatDateTime(item.doneAt, tz)}</span>}
                        <Badge tone={item.intensity === 'heavy' ? 'high' : 'light'}>{item.intensity === 'heavy' ? 'Heavy' : 'Light'}</Badge>
                        {blocksFor(item.id).map((b) => (
                          <Badge key={b.id} mono>
                            Scheduled {formatDateTime(b.start, tz)}
                          </Badge>
                        ))}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isLiveMatch(item) ? (
                        <Button size="sm" variant={item.pinned ? 'secondary' : 'primary'} icon={item.pinned ? <PinOff size={13} /> : <Pin size={13} />} onClick={() => void onPin(item)}>
                          {item.pinned ? 'Unpin' : 'Pin live match'}
                        </Button>
                      ) : (
                        item.kind !== 'workout' && (
                          <Button size="sm" icon={<CalendarPlus size={13} />} onClick={() => setScheduling(item)}>
                            Schedule
                          </Button>
                        )
                      )}
                      <Button size="sm" variant="ghost" aria-label={`Delete ${item.title}`} icon={<Trash2 size={13} />} onClick={() => void deleteRecoveryWithBlocks(db, item.id).then((r) => r && report([r.entry.summary]))} />
                    </div>
                  </div>
                  {item.kind !== 'workout' && (
                    <div className="mt-2 grid grid-cols-[140px_120px_1fr] gap-2">
                      <Select aria-label={`Status of ${item.title}`} value={item.status} onChange={(e) => void repos.recovery.update(item.id, { status: e.target.value as RecoveryItem['status'], ...(e.target.value === 'done' ? { doneAt: new Date().toISOString() } : {}) })}>
                        {Object.entries(STATUS_LABEL).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </Select>
                      <Select aria-label={`Intensity of ${item.title}`} value={item.intensity} onChange={(e) => void repos.recovery.update(item.id, { intensity: e.target.value as RecoveryItem['intensity'] })}>
                        <option value="light">Light</option>
                        <option value="heavy">Heavy</option>
                      </Select>
                      <Input aria-label={`Progress for ${item.title}`} placeholder="Progress, e.g. Chapter 3 of 9" defaultValue={item.progress ?? ''} onBlur={(e) => void repos.recovery.update(item.id, { progress: e.target.value.trim() || undefined })} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="flex flex-col gap-4">
          {def.provider && (
            <CatalogueSearch
              key={tab}
              provider={def.provider}
              hint={def.hint}
              serverOnline={server.status === 'online'}
              hasTmdbKey={data.hasTmdbKey}
              existing={new Set(data.items.map((i) => i.id))}
              onAdd={async (c) => {
                await repos.recovery.put(itemFromCandidate(c, new Date().toISOString()));
                setNotice(`Added “${c.title}”.${c.liveAt ? ' Pin it to protect the match slot.' : ''}`);
              }}
            />
          )}
          {tab === 'sport' && <WorkoutLog items={data.items.filter((i) => i.kind === 'workout')} timeZone={tz} onLog={(w) => void logWorkout(db, w)} />}
        </aside>
      </div>

      <ScheduleDialog
        key={scheduling?.id ?? 'none'}
        item={scheduling}
        timeZone={tz}
        onClose={() => setScheduling(null)}
        onSchedule={async (start, minutes) => {
          if (!scheduling) return;
          const r = await scheduleRecovery(db, scheduling, start, minutes, tz);
          setScheduling(null);
          report([r.entry.summary, ...r.cascade.map((c) => c.summary)]);
        }}
      />
      <ManualAddDialog
        open={adding}
        kinds={def.kinds}
        timeZone={tz}
        onClose={() => setAdding(false)}
        onAdd={async (item) => {
          await repos.recovery.put(item);
          setAdding(false);
        }}
      />
    </div>
  );
}

function CatalogueSearch(props: {
  provider: MediaProvider;
  hint: string;
  serverOnline: boolean;
  hasTmdbKey: boolean;
  existing: Set<string>;
  onAdd: (c: RecoveryCandidate) => Promise<void>;
}) {
  const { db } = useWorkspace();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<RecoveryCandidate[] | null>(null);
  const [fixturesFor, setFixturesFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsKey = props.provider === 'tmdb' && !props.hasTmdbKey;

  const run = async (query: string, kind?: 'events') => {
    setBusy(true);
    setError(null);
    const key = props.provider === 'tmdb' ? (await db.secrets.get('tmdb'))?.key : undefined;
    const r = await api.mediaSearch({ provider: props.provider, q: query, ...(kind ? { kind } : {}) }, key);
    setBusy(false);
    if (r.ok) setResults(r.value.results);
    else setError(r.error.message);
  };

  const idOf = (c: RecoveryCandidate) => itemFromCandidate(c, '').id;
  return (
    <Card title="Search catalogue" meta={props.hint}>
      {!props.serverOnline ? (
        <p className="text-sm text-muted">The Razai server is not reachable, so catalogue search is unavailable. Add items manually.</p>
      ) : needsKey ? (
        <p className="text-sm text-muted">Add your own TMDb API key in Settings to search films and series. No shared key is provided.</p>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setFixturesFor(null);
            if (q.trim()) void run(q.trim());
          }}
        >
          <Input aria-label="Search query" value={q} onChange={(e) => setQ(e.target.value)} placeholder={props.provider === 'thesportsdb' ? 'Team name' : 'Title'} />
          <Button type="submit" icon={<Search size={14} />} busy={busy} disabled={!q.trim()}>
            Search
          </Button>
        </form>
      )}
      {error && <p className="mt-2 text-xs text-band-overload" role="alert">{error}</p>}
      {results && (
        <ul className="mt-3 flex max-h-96 flex-col gap-2 overflow-auto">
          {results.length === 0 && <li className="text-sm text-muted">No results.</li>}
          {results.map((c) => {
            const isTeam = c.provider === 'thesportsdb' && !c.liveAt && fixturesFor === null;
            return (
              <li key={`${c.provider}:${c.externalId}`} className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm text-ink">{c.title}</p>
                  <p className="text-xs text-muted">{[c.subtitle, c.year, c.liveAt && new Date(c.liveAt).toLocaleString()].filter(Boolean).join(' · ')}</p>
                </div>
                {isTeam ? (
                  <Button size="sm" onClick={() => (setFixturesFor(c.externalId), void run(c.externalId, 'events'))}>
                    Fixtures
                  </Button>
                ) : (
                  <Button size="sm" disabled={props.existing.has(idOf(c))} onClick={() => void props.onAdd(c)}>
                    {props.existing.has(idOf(c)) ? 'Added' : 'Add'}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function WorkoutLog({ items, timeZone, onLog }: { items: RecoveryItem[]; timeZone: string; onLog: (w: { title: string; durationMin: number; intensity: RecoveryItem['intensity'] }) => void }) {
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState('45');
  const [intensity, setIntensity] = useState<RecoveryItem['intensity']>('light');
  const weekStart = addDays(toDayKey(Date.now(), timeZone), -6);
  const recent = items.filter((i) => i.doneAt && toDayKey(i.doneAt, timeZone) >= weekStart);
  const total = recent.reduce((s, i) => s + (i.durationMin ?? 0), 0);
  const m = Number(minutes);
  return (
    <Card title="Workout log" meta={`${recent.length} sessions, ${formatMinutes(total)} in the last 7 days`}>
      <form
        className="grid grid-cols-[1fr_80px] gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!Number.isInteger(m) || m < 5 || m > 600) return;
          onLog({ title, durationMin: m, intensity });
          setTitle('');
        }}
      >
        <Input aria-label="Workout" placeholder="Run, swim, gym session" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Input aria-label="Minutes" type="number" min={5} max={600} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        <Select aria-label="Workout intensity" value={intensity} onChange={(e) => setIntensity(e.target.value as RecoveryItem['intensity'])}>
          <option value="light">Light</option>
          <option value="heavy">Heavy</option>
        </Select>
        <Button type="submit" icon={<Dumbbell size={14} />} disabled={!Number.isInteger(m) || m < 5}>
          Log
        </Button>
      </form>
    </Card>
  );
}

function ScheduleDialog({ item, timeZone, onClose, onSchedule }: { item: RecoveryItem | null; timeZone: string; onClose: () => void; onSchedule: (start: string, minutes: number) => Promise<void> }) {
  const initial = useMemo(() => {
    const d = new Date();
    d.setHours(d.getHours() + 2, 0, 0, 0);
    return toDateTimeLocal(d.toISOString(), timeZone);
  }, [item, timeZone]);
  const [when, setWhen] = useState(initial);
  const [minutes, setMinutes] = useState(String(item?.durationMin ?? 60));
  const [busy, setBusy] = useState(false);
  const start = fromDateTimeLocal(when || initial, timeZone);
  const m = Number(minutes || item?.durationMin || 60);
  return (
    <Dialog
      open={item !== null}
      onClose={onClose}
      title={`Schedule ${item?.title ?? ''}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!start || !Number.isInteger(m) || m < 5 || m > 720}
            onClick={() => {
              setBusy(true);
              void onSchedule(start!, m).finally(() => setBusy(false));
            }}
          >
            Add to Planner
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Start" hint={`Time zone: ${timeZone}`}>
          {(id) => <Input id={id} type="datetime-local" value={when || initial} onChange={(e) => setWhen(e.target.value)} />}
        </Field>
        <Field label="Duration (min)">{(id) => <Input id={id} type="number" min={5} max={720} value={minutes} onChange={(e) => setMinutes(e.target.value)} />}</Field>
      </div>
      {item?.intensity === 'heavy' && <p className="mt-3 text-xs text-muted">Heavy items placed on a HIGH or OVERLOAD day are moved to the nearest weekend recovery slot.</p>}
    </Dialog>
  );
}

function ManualAddDialog({ open, kinds, timeZone, onClose, onAdd }: { open: boolean; kinds: RecoveryKind[]; timeZone: string; onClose: () => void; onAdd: (item: RecoveryItem) => Promise<void> }) {
  const [kind, setKind] = useState<RecoveryKind>(kinds[0]!);
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState('');
  const [live, setLive] = useState('');
  const k = kinds.includes(kind) ? kind : kinds[0]!;
  const dur = minutes ? Number(minutes) : undefined;
  const liveAt = k === 'sport' && live ? fromDateTimeLocal(live, timeZone) : undefined;
  const valid = title.trim() && (dur === undefined || (Number.isInteger(dur) && dur >= 5 && dur <= 720));
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add recovery item"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!valid}
            onClick={() => {
              const now = new Date().toISOString();
              void onAdd({
                id: crypto.randomUUID(),
                kind: k,
                title: title.trim(),
                provider: 'manual',
                intensity: defaultIntensity(k, dur),
                ...(dur ? { durationMin: dur } : {}),
                ...(liveAt ? { liveAt } : {}),
                pinned: false,
                status: 'planned',
                createdAt: now,
                updatedAt: now,
              }).then(() => (setTitle(''), setMinutes(''), setLive('')));
            }}
          >
            Add
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type">
          {(id) => (
            <Select id={id} value={k} onChange={(e) => setKind(e.target.value as RecoveryKind)}>
              {kinds.map((x) => (
                <option key={x} value={x}>
                  {KIND_LABEL[x]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Duration (min)">{(id) => <Input id={id} type="number" min={5} max={720} value={minutes} onChange={(e) => setMinutes(e.target.value)} />}</Field>
        <Field label="Title" className="col-span-2">
          {(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />}
        </Field>
        {k === 'sport' && (
          <Field label="Live start (optional)" hint="Set a start time to pin it as a live match." className="col-span-2">
            {(id) => <Input id={id} type="datetime-local" value={live} onChange={(e) => setLive(e.target.value)} />}
          </Field>
        )}
      </div>
    </Dialog>
  );
}
