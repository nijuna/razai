/**
 * Concept Graph and Concept Gaps (design §5.10, requirement V2.5).
 */
import type { Assessment, ConceptGapSignal, ID, ISO, Note, Source, SyllabusTopic } from '../types';
import { DAY_MS, toMs } from '../time';
import { extractWikilinks, normaliseTitle, resolveLinks } from '../notes';

export type GraphNodeKind = 'note' | 'source' | 'topic';
export type GraphEdgeKind = 'wikilink' | 'tagged' | 'keyword';

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  refId: ID;
  label: string;
  courseId?: ID;
}

export interface GraphEdge {
  id: string;
  kind: GraphEdgeKind;
  from: string;
  to: string;
}

export interface ConceptGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export const nodeId = (kind: GraphNodeKind, refId: ID): string => `${kind}:${refId}`;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whole-word, case-insensitive phrase match; plural "s" allowed. */
function mentions(text: string, phrase: string): boolean {
  const p = phrase.trim();
  if (p.length < 3) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(p)}s?(?=$|[^\\p{L}\\p{N}])`, 'iu').test(text);
}

const headingsOf = (body: string): string[] => [...body.matchAll(/^\s{0,3}#{1,6}\s+(.+)$/gm)].map((m) => m[1]!.trim());

export function buildConceptGraph(input: {
  notes: readonly Pick<Note, 'id' | 'title' | 'body' | 'courseId' | 'topicIds'>[];
  sources: readonly Pick<Source, 'id' | 'title' | 'courseId' | 'topicIds' | 'status'>[];
  topics: readonly Pick<SyllabusTopic, 'id' | 'title' | 'courseId' | 'keywords'>[];
}): ConceptGraph {
  const nodes: GraphNode[] = [];
  const edges = new Map<string, GraphEdge>();
  const addEdge = (kind: GraphEdgeKind, from: string, to: string) => {
    if (from === to) return;
    // One edge per pair; explicit links win over keyword matches.
    const [a, b] = from < to ? [from, to] : [to, from];
    const pairKey = `${a}|${b}`;
    const existing = edges.get(pairKey);
    const rank: Record<GraphEdgeKind, number> = { wikilink: 2, tagged: 2, keyword: 1 };
    if (existing && rank[existing.kind] >= rank[kind]) return;
    edges.set(pairKey, { id: `${kind}:${from}->${to}`, kind, from, to });
  };
  const topicIds = new Set(input.topics.map((t) => t.id));

  for (const t of input.topics) {
    nodes.push({ id: nodeId('topic', t.id), kind: 'topic', refId: t.id, label: t.title, courseId: t.courseId });
  }
  for (const n of input.notes) {
    nodes.push({ id: nodeId('note', n.id), kind: 'note', refId: n.id, label: n.title, ...(n.courseId ? { courseId: n.courseId } : {}) });
    for (const l of resolveLinks(extractWikilinks(n.body), input.notes).resolved) addEdge('wikilink', nodeId('note', n.id), nodeId('note', l.noteId));
    for (const t of n.topicIds) if (topicIds.has(t)) addEdge('tagged', nodeId('note', n.id), nodeId('topic', t));
  }
  for (const s of input.sources) {
    if (s.status !== 'ready') continue;
    nodes.push({ id: nodeId('source', s.id), kind: 'source', refId: s.id, label: s.title, ...(s.courseId ? { courseId: s.courseId } : {}) });
    for (const t of s.topicIds) if (topicIds.has(t)) addEdge('tagged', nodeId('source', s.id), nodeId('topic', t));
  }
  // Keyword matches: note titles/headings and source titles that name a topic.
  for (const t of input.topics) {
    const phrases = [t.title, ...t.keywords].filter((p) => normaliseTitle(p).length >= 3);
    for (const n of input.notes) {
      const text = [n.title, ...headingsOf(n.body)].join('\n');
      if (phrases.some((p) => mentions(text, p))) addEdge('keyword', nodeId('note', n.id), nodeId('topic', t.id));
    }
    for (const s of input.sources) {
      if (s.status === 'ready' && phrases.some((p) => mentions(s.title, p))) addEdge('keyword', nodeId('source', s.id), nodeId('topic', t.id));
    }
  }
  return {
    nodes: nodes.sort((a, b) => (a.id < b.id ? -1 : 1)),
    edges: [...edges.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
  };
}

export const GAP_THRESHOLD = 1.0;
export const DEFAULT_HALF_LIFE_DAYS = 14;
export const DUE_SOON_DAYS = 14;

export interface ConceptGap {
  topicId: ID;
  courseId: ID;
  title: string;
  severity: number;
  /** Decayed gap-signal strength. */
  signal: number;
  unlinked: boolean;
  /** Ungraded assessment covering this topic, due within 14 days. */
  dueSoonAssessmentId?: ID;
  reasons: string[];
}

/** Decayed strength: Σ strength × 0.5^(age / half-life). Future-dated signals count at full strength. */
export function decayedSignal(signals: readonly Pick<ConceptGapSignal, 'strength' | 'at'>[], now: ISO, halfLifeDays = DEFAULT_HALF_LIFE_DAYS): number {
  const t = toMs(now);
  return signals.reduce((sum, s) => sum + s.strength * 0.5 ** (Math.max(0, t - toMs(s.at)) / DAY_MS / halfLifeDays), 0);
}

export function detectConceptGaps(input: {
  topics: readonly SyllabusTopic[];
  graph: ConceptGraph;
  gapSignals: readonly ConceptGapSignal[];
  assessments?: readonly Assessment[];
  now: ISO;
  halfLifeDays?: number;
}): ConceptGap[] {
  const linked = new Set<string>();
  const kindOf = new Map(input.graph.nodes.map((n) => [n.id, n.kind]));
  for (const e of input.graph.edges) {
    for (const [a, b] of [
      [e.from, e.to],
      [e.to, e.from],
    ] as const) {
      if (kindOf.get(a) === 'topic' && kindOf.get(b) !== 'topic') linked.add(a);
    }
  }
  const bySignal = new Map<ID, ConceptGapSignal[]>();
  for (const s of input.gapSignals) bySignal.set(s.topicId, [...(bySignal.get(s.topicId) ?? []), s]);
  const nowMs = toMs(input.now);

  const gaps: ConceptGap[] = [];
  for (const t of input.topics) {
    const unlinked = !linked.has(nodeId('topic', t.id));
    const signal = decayedSignal(bySignal.get(t.id) ?? [], input.now, input.halfLifeDays);
    const isGap = (unlinked && !t.covered) || signal >= GAP_THRESHOLD;
    if (!isGap) continue;
    const dueSoon = (input.assessments ?? [])
      .filter((a) => a.scorePct === undefined && a.dueAt && a.topicIds.includes(t.id))
      .filter((a) => {
        const d = toMs(a.dueAt!) - nowMs;
        return d >= 0 && d <= DUE_SOON_DAYS * DAY_MS;
      })
      .sort((a, b) => toMs(a.dueAt!) - toMs(b.dueAt!))[0];
    const reasons: string[] = [];
    if (signal >= GAP_THRESHOLD) reasons.push('Repeated recall misses or low confidence');
    if (unlinked) reasons.push('No linked note or source');
    if (!t.covered) reasons.push('Not marked as covered');
    if (dueSoon) reasons.push(`Assessed by ${dueSoon.title} within ${DUE_SOON_DAYS} days`);
    gaps.push({
      topicId: t.id,
      courseId: t.courseId,
      title: t.title,
      severity: signal + (unlinked ? 1 : 0) + (dueSoon ? 1 : 0),
      signal,
      unlinked,
      ...(dueSoon ? { dueSoonAssessmentId: dueSoon.id } : {}),
      reasons,
    });
  }
  return gaps.sort((a, b) => b.severity - a.severity || a.title.localeCompare(b.title));
}
