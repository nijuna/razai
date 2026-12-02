import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Library, Plus } from 'lucide-react';
import type { Course, Source } from '@core/types';
import { dueCards } from '@core/fsrs';
import type { RankedExcerpt } from '@core/search';
import { useWorkspace } from '@data/WorkspaceContext';
import { useDbQuery } from '@data/hooks';
import { buildCorpus } from '@data/corpus';
import { api } from '@data/api';
import { deleteSource, saveFailedSource, saveWebSource, saveYoutubeSource } from '@data/sources';
import { Badge, Button, EmptyState, ErrorBanner, Tabs } from '@ui/index';
import { useNavIntent } from '@app/navigation';
import { useSettings } from '@features/common/useSettings';
import { AddSourceDialog } from './AddSourceDialog';
import { SourceList } from './SourceList';
import { SourceReader, type ReaderTarget } from './SourceReader';
import { NotebookChat } from './NotebookChat';
import { BlurtingLab } from './BlurtingLab';
import { ReviewSession } from './ReviewSession';
import { Sq3rReader } from './Sq3rReader';
import { FeynmanWorkbench } from './FeynmanWorkbench';
import { AudioOverview } from './AudioOverview';
import { segmentIndexFor } from './locators';
import { useServerStatus } from './useServerStatus';

type Tab = 'read' | 'chat' | 'blurting' | 'review' | 'sq3r' | 'feynman' | 'audio';

export default function NotebookPage() {
  const { db } = useWorkspace();
  const settings = useSettings();
  const server = useServerStatus();
  const data = useDbQuery(async (d) => {
    const [sources, segments, notes, topics, courses, cards] = await Promise.all([
      d.sources.toArray(),
      d.segments.toArray(),
      d.notes.toArray(),
      d.topics.toArray(),
      d.courses.toArray(),
      d.cards.toArray(),
    ]);
    return { sources, segments, notes, topics, courses, cards };
  });
  const [tab, setTab] = useState<Tab>('read');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState<ReaderTarget | null>(null);
  const [adding, setAdding] = useState(false);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useNavIntent('notebook', (i) => {
    setActiveId(i.sourceId);
    setTab('read');
  });

  const corpus = useMemo(() => (data ? buildCorpus(data.sources, data.segments, data.notes) : null), [data]);
  const sorted = useMemo(
    () => [...(data?.sources ?? [])].sort((a, b) => Number(a.status === 'error') - Number(b.status === 'error') || a.title.localeCompare(b.title)),
    [data],
  );
  useEffect(() => {
    if (sorted.length && !sorted.some((s) => s.id === activeId)) setActiveId((sorted.find((s) => s.status === 'ready') ?? sorted[0]!).id);
  }, [sorted, activeId]);

  if (!data || !corpus || !settings) return null;
  const courses = new Map<string, Course>(data.courses.map((c) => [c.id, c]));
  const scope = [...corpus.sources.keys()].filter((id) => !excluded.has(id));
  const active: Source | undefined = sorted.find((s) => s.id === activeId);
  const readyActive = active && corpus.sources.get(active.id);
  const activeSegments = active ? corpus.segments.get(active.id) ?? [] : [];
  const due = dueCards(data.cards, new Date().toISOString()).length;

  const onCite = (e: RankedExcerpt) => {
    setActiveId(e.sourceId);
    setTarget({ sourceId: e.sourceId, segmentIdx: segmentIndexFor(corpus.segments.get(e.sourceId) ?? [], e.locator), nonce: Date.now() });
    setTab('read');
  };

  const retry = async (s: Source) => {
    if (!s.url) return;
    setRetrying(s.id);
    try {
      const now = new Date().toISOString();
      const meta = { id: s.id, ...(s.courseId ? { courseId: s.courseId } : {}) };
      if (s.kind === 'youtube') {
        const r = await api.youtube(s.url);
        if (r.ok) await saveYoutubeSource(db, r.value, meta, now);
        else await saveFailedSource(db, { id: s.id, kind: s.kind, title: s.title, url: s.url }, r.error.code, now);
      } else if (s.kind === 'web') {
        const r = await api.intakeWeb(s.url);
        if (r.ok) await saveWebSource(db, r.value, meta, now);
        else await saveFailedSource(db, { id: s.id, kind: s.kind, title: s.title, url: s.url }, r.error.code, now);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setRetrying(null);
    }
  };

  const TABS: { key: Tab; label: ReactNode }[] = [
    { key: 'read', label: 'Read' },
    { key: 'chat', label: 'Notebook Chat' },
    { key: 'blurting', label: 'Blurting' },
    {
      key: 'review',
      label: (
        <span className="inline-flex items-center gap-1.5">
          Review {due > 0 && <Badge tone="gold">{due}</Badge>}
        </span>
      ),
    },
    { key: 'sq3r', label: 'SQ3R' },
    { key: 'feynman', label: 'Feynman' },
    { key: 'audio', label: 'Audio Overview' },
  ];
  const needsSource = tab !== 'chat' && tab !== 'review';

  return (
    <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg">Sources</h2>
          <Button size="sm" icon={<Plus size={14} />} onClick={() => setAdding(true)}>
            Add
          </Button>
        </div>
        {server.status === 'offline' && (
          <p className="rounded border border-line px-2 py-1.5 text-[11px] text-muted" role="status">
            Server unavailable. Imports are disabled; reading, chat, recall, and review work offline.
          </p>
        )}
        {sorted.length === 0 ? (
          <p className="text-sm text-muted">No sources yet.</p>
        ) : (
          <SourceList
            sources={sorted}
            courses={courses}
            activeId={activeId}
            scope={new Set(scope)}
            retrying={retrying}
            serverOnline={server.status === 'online'}
            onSelect={setActiveId}
            onToggleScope={(id) => setExcluded((x) => (x.has(id) ? new Set([...x].filter((y) => y !== id)) : new Set([...x, id])))}
            onRetry={(s) => void retry(s)}
            onDelete={(s) => void deleteSource(db, s.id).then(() => s.id === activeId && setActiveId(null))}
          />
        )}
      </aside>

      <div className="flex min-w-0 flex-col gap-4">
        <Tabs<Tab> items={TABS} value={tab} onChange={setTab} label="Notebook tools" />
        {error && <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>}
        {tab === 'chat' && <NotebookChat corpus={corpus} scope={scope} onCite={onCite} />}
        {tab === 'review' && <ReviewSession timeZone={settings.timeZone} />}
        {needsSource &&
          (sorted.length === 0 ? (
            <EmptyState
              icon={<Library size={24} />}
              title="No sources yet"
              description="Import a YouTube lecture, a PDF, or a web article, paste a transcript, or add one of your notes. Or load the Demo Student."
              action={
                <Button variant="primary" icon={<Plus size={14} />} onClick={() => setAdding(true)}>
                  Add source
                </Button>
              }
            />
          ) : !readyActive || !active ? (
            <ErrorBanner
              action={
                active && (
                  <Button size="sm" variant="danger" onClick={() => void deleteSource(db, active.id).then(() => setActiveId(null))}>
                    Delete source
                  </Button>
                )
              }
            >
              This source could not be imported, so it has no text. Retry the import or delete it.
            </ErrorBanner>
          ) : (
            <>
              {tab === 'read' && (
                <SourceReader
                  source={readyActive}
                  segments={activeSegments}
                  target={target}
                  onSelectSegment={(i) => setTarget({ sourceId: readyActive.id, segmentIdx: i, nonce: Date.now() })}
                />
              )}
              {tab === 'blurting' && <BlurtingLab key={active.id} source={readyActive} segments={activeSegments} topics={data.topics} corpus={corpus} timeZone={settings.timeZone} />}
              {tab === 'sq3r' && <Sq3rReader key={active.id} source={readyActive} segments={activeSegments} topics={data.topics} corpus={corpus} timeZone={settings.timeZone} />}
              {tab === 'feynman' && <FeynmanWorkbench key={active.id} source={readyActive} segments={activeSegments} topics={data.topics} corpus={corpus} />}
              {tab === 'audio' && <AudioOverview key={active.id} source={readyActive} segments={activeSegments} topics={data.topics} corpus={corpus} />}
            </>
          ))}
      </div>

      <AddSourceDialog
        open={adding}
        courses={data.courses}
        notes={data.notes}
        serverStatus={server.status}
        onRecheckServer={server.recheck}
        onClose={() => setAdding(false)}
        onAdded={(id) => {
          setAdding(false);
          setActiveId(id);
          setTab('read');
        }}
      />
    </div>
  );
}
