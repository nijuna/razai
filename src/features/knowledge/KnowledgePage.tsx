import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { FilePlus2, Link2, Network, Search, Trash2 } from 'lucide-react';
import type { Course, Note } from '@core/types';
import { extractWikilinks, findBacklinks, normaliseTitle, resolveLinks, titleIndex } from '@core/notes';
import { useWorkspace } from '@data/WorkspaceContext';
import { useDbQuery } from '@data/hooks';
import { Badge, Button, Card, Dialog, EmptyState, Input, Select, Tabs, Textarea, cn } from '@ui/index';
import { useDebouncedCallback } from '@features/common/useDebounced';
import { newId } from '@features/common/time';
import { MarkdownView } from './MarkdownView';
import { syncCardsForNote } from '@data/cards';
import { dispatch } from '@data/events';
import { useNavIntent, useNavigate } from '@app/navigation';
import type { GraphNode } from '@core/graph';

// d3-force and the canvas view load only when the Concept Graph tab opens.
const ConceptGraphView = lazy(() => import('./ConceptGraphView'));
type PageTab = 'notes' | 'graph';

type ViewMode = 'edit' | 'split' | 'preview';
const MODES = [
  { key: 'edit', label: 'Edit' },
  { key: 'split', label: 'Split' },
  { key: 'preview', label: 'Preview' },
] as const;

export default function KnowledgePage() {
  const { repos } = useWorkspace();
  const notes = useDbQuery((d) => d.notes.toArray());
  const courses = useDbQuery((d) => d.courses.toArray());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [pageTab, setPageTab] = useState<PageTab>('notes');
  const navigate = useNavigate();
  useNavIntent('knowledge', (i) => {
    setSelectedId(i.noteId);
    setPageTab('notes');
  });
  const openNode = (n: GraphNode) => {
    if (n.kind === 'note') {
      setSelectedId(n.refId);
      setPageTab('notes');
    } else if (n.kind === 'source') navigate({ module: 'notebook', sourceId: n.refId });
    else if (n.courseId) navigate({ module: 'curriculum', courseId: n.courseId });
  };

  const sorted = useMemo(() => [...(notes ?? [])].sort((a, b) => a.title.localeCompare(b.title)), [notes]);
  useEffect(() => {
    if (sorted.length && !sorted.some((n) => n.id === selectedId)) setSelectedId(sorted[0]!.id);
  }, [sorted, selectedId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? sorted.filter((n) => n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q)) : sorted;
  }, [sorted, query]);

  const createNote = async (title: string, courseId?: string) => {
    const existing = titleIndex(notes ?? []).get(normaliseTitle(title));
    if (existing) {
      setSelectedId(existing);
      return;
    }
    const id = newId();
    await repos.notes.put({ id, title, body: `# ${title}\n\n`, courseId, topicIds: [] });
    setSelectedId(id);
  };
  const untitled = () => {
    const taken = new Set((notes ?? []).map((n) => normaliseTitle(n.title)));
    let n = 1;
    while (taken.has(normaliseTitle(`Untitled note ${n}`))) n++;
    return `Untitled note ${n}`;
  };

  if (!notes || !courses) return null;
  if (notes.length === 0) {
    return (
      <EmptyState
        icon={<Network size={24} />}
        title="No notes yet"
        description="Write Markdown notes with KaTeX math and [[wikilinks]]. Or load the Demo Student from the header."
        action={
          <Button variant="primary" icon={<FilePlus2 size={14} />} onClick={() => void createNote(untitled())}>
            New note
          </Button>
        }
      />
    );
  }
  const selected = sorted.find((n) => n.id === selectedId);
  const courseMap = new Map(courses.map((c) => [c.id, c]));
  const tabs = (
    <Tabs<PageTab>
      items={[
        { key: 'notes', label: 'Notes' },
        { key: 'graph', label: 'Concept Graph' },
      ]}
      value={pageTab}
      onChange={setPageTab}
      label="Knowledge Repository views"
    />
  );

  if (pageTab === 'graph') {
    return (
      <div className="flex flex-col gap-4">
        {tabs}
        <Suspense fallback={<p className="text-sm text-muted">Loading graph…</p>}>
          <ConceptGraphView onOpen={openNode} />
        </Suspense>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
    {tabs}
    <div className="grid h-full gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="flex min-h-0 flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg">Notes</h2>
          <Button size="sm" icon={<FilePlus2 size={14} />} onClick={() => void createNote(untitled(), selected?.courseId)}>
            New
          </Button>
        </div>
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute top-2.5 left-2.5 text-muted" aria-hidden />
          <Input aria-label="Search notes" placeholder="Search notes" className="pl-8" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <ul className="flex flex-col gap-0.5 overflow-auto" aria-label="Notes">
          {filtered.map((n) => {
            const c = n.courseId ? courseMap.get(n.courseId) : undefined;
            return (
              <li key={n.id}>
                <button
                  type="button"
                  aria-current={n.id === selectedId ? 'true' : undefined}
                  onClick={() => setSelectedId(n.id)}
                  className={cn(
                    'w-full rounded px-3 py-2 text-left transition-colors',
                    n.id === selectedId ? 'bg-surface text-ink' : 'text-muted hover:bg-surface/60 hover:text-ink',
                  )}
                >
                  <span className="block truncate text-sm">{n.title}</span>
                  {c && (
                    <span className="font-mono text-[11px]" style={{ color: c.color }}>
                      {c.code}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
          {filtered.length === 0 && <li className="px-3 py-2 text-sm text-muted">No notes match.</li>}
        </ul>
      </aside>

      {selected && (
        <NoteEditor
          key={selected.id}
          note={selected}
          notes={notes}
          courses={courses}
          onOpen={setSelectedId}
          onCreate={(title) => void createNote(title, selected.courseId)}
          onDeleted={() => setSelectedId(null)}
        />
      )}
    </div>
    </div>
  );
}

interface EditorProps {
  note: Note;
  notes: Note[];
  courses: Course[];
  onOpen: (id: string) => void;
  onCreate: (title: string) => void;
  onDeleted: () => void;
}

function NoteEditor({ note, notes, courses, onOpen, onCreate, onDeleted }: EditorProps) {
  const { repos } = useWorkspace();
  const [mode, setMode] = useState<ViewMode>('split');
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const [status, setStatus] = useState<'saved' | 'pending'>('saved');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { db } = useWorkspace();
  const persist = useDebouncedCallback((changes: Partial<Pick<Note, 'title' | 'body'>>) => {
    void repos.notes
      .update(note.id, changes)
      .then(async () => {
        // Keep flashcards in step with ==cloze== and Q::A lines (review history is kept by card ID).
        if (changes.body !== undefined) {
          await syncCardsForNote(db, { ...note, body: changes.body }, new Date().toISOString());
          await dispatch(db, [{ type: 'NoteSaved', noteId: note.id }]);
        }
      })
      .then(() => setStatus('saved'));
  }, 500);

  // Resolution and backlinks use the live draft for this note and stored text for the others.
  const current = useMemo(() => ({ ...note, title, body }), [note, title, body]);
  const allNotes = useMemo(() => notes.map((n) => (n.id === note.id ? current : n)), [notes, note.id, current]);
  const index = useMemo(() => titleIndex(allNotes), [allNotes]);
  const resolve = useMemo(() => (target: string) => index.get(normaliseTitle(target)), [index]);
  const links = useMemo(() => resolveLinks(extractWikilinks(body), allNotes), [body, allNotes]);
  const backlinks = useMemo(() => findBacklinks(note.id, allNotes), [note.id, allNotes]);
  const unresolvedTitles = [...new Set(links.unresolved.map((l) => l.target))];
  const outgoing = [...new Map(links.resolved.map((l) => [l.noteId, l])).values()].filter((l) => l.noteId !== note.id);

  const trimmedTitle = title.trim();
  const titleClash = trimmedTitle !== '' && notes.some((n) => n.id !== note.id && normaliseTitle(n.title) === normaliseTitle(trimmedTitle));

  return (
    <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_260px]">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Input
            aria-label="Note title"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (e.target.value.trim()) {
                setStatus('pending');
                persist({ title: e.target.value.trim() });
              }
            }}
            className="min-w-48 flex-1 border-transparent bg-transparent px-0 font-serif text-2xl focus:border-transparent"
          />
          <Select
            aria-label="Course"
            className="w-36"
            value={note.courseId ?? ''}
            onChange={(e) => void repos.notes.update(note.id, { courseId: e.target.value || undefined })}
          >
            <option value="">No course</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code}
              </option>
            ))}
          </Select>
          <Tabs<ViewMode> items={MODES} value={mode} onChange={setMode} label="Editor layout" className="border-b-0" />
          <span className="w-14 text-right text-xs text-muted" aria-live="polite">
            {status === 'pending' ? 'Saving…' : 'Saved'}
          </span>
          <Button size="sm" variant="ghost" aria-label="Delete note" icon={<Trash2 size={14} />} onClick={() => setConfirmDelete(true)} />
        </div>
        {!trimmedTitle && <p className="text-xs text-band-overload">A note needs a title. The previous title is kept until you enter one.</p>}
        {titleClash && <p className="text-xs text-band-high">Another note has this title. Wikilinks resolve to the older note.</p>}

        <div className={cn('grid min-h-[60vh] gap-4', mode === 'split' && 'md:grid-cols-2')}>
          {mode !== 'preview' && (
            <Textarea
              aria-label="Note body (Markdown)"
              value={body}
              spellCheck
              onChange={(e) => {
                setBody(e.target.value);
                setStatus('pending');
                persist({ body: e.target.value });
              }}
              className="min-h-[60vh] resize-y"
            />
          )}
          {mode !== 'edit' && (
            <div className="min-w-0 overflow-auto rounded border border-line bg-canvas px-5 py-4" aria-label="Rendered note">
              <MarkdownView source={body} resolve={resolve} onOpenNote={onOpen} onCreateNote={onCreate} />
            </div>
          )}
        </div>
        <p className="text-xs text-muted">
          Markdown with GFM tables, <code className="font-mono">$inline$</code> and <code className="font-mono">$$display$$</code> KaTeX math,{' '}
          <code className="font-mono">[[Note title]]</code> or <code className="font-mono">[[Note title|label]]</code> links, and{' '}
          <code className="font-mono">==cloze==</code> highlights.
        </p>
      </div>

      <aside className="flex flex-col gap-4">
        <Card title="Backlinks" meta={`${backlinks.length} linking ${backlinks.length === 1 ? 'note' : 'notes'}`}>
          {backlinks.length === 0 ? (
            <p className="text-xs text-muted">No other note links here yet.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {backlinks.map((b) => (
                <li key={b.fromNoteId}>
                  <button type="button" className="text-sm text-gold hover:underline" onClick={() => onOpen(b.fromNoteId)}>
                    {b.fromTitle}
                  </button>
                  <p className="mt-0.5 text-xs text-muted">{b.snippet}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Outgoing links">
          {outgoing.length === 0 && unresolvedTitles.length === 0 ? (
            <p className="text-xs text-muted">This note has no wikilinks.</p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {outgoing.map((l) => (
                <li key={l.noteId} className="flex items-center gap-2">
                  <Link2 size={12} className="text-muted" aria-hidden />
                  <button type="button" className="truncate text-gold hover:underline" onClick={() => onOpen(l.noteId)}>
                    {notes.find((n) => n.id === l.noteId)?.title ?? l.target}
                  </button>
                </li>
              ))}
              {unresolvedTitles.map((t) => (
                <li key={t} className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <Badge>Unresolved</Badge>
                    <span className="truncate text-muted">{t}</span>
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => onCreate(t)}>
                    Create note
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </aside>

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete note?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirmDelete(false);
                void repos.notes.delete(note.id).then(onDeleted);
              }}
            >
              Delete note
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          “{note.title}” will be deleted. {backlinks.length > 0 && `${backlinks.length} linking notes will show it as unresolved.`}
        </p>
      </Dialog>
    </div>
  );
}
