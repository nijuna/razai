/**
 * Study Assistant (task 24, design §8). Answers come from, in order:
 * a cached Demo Student response, the user's BYOK provider, or the
 * deterministic offline behaviour of each mode. Any proposed change is
 * applied only after the user confirms it, through the Activity Log.
 */
import type { AssistantMode, AssistantTurn, ISO, Note, SyllabusTopic } from '@core/types';
import {
  buildPrompt,
  cardsToMarkdown,
  lookupDemoResponse,
  matchDemoPrompt,
  parsePracticeProposal,
  parseScheduleProposal,
  practiceFromSources,
  proposalFromMoves,
  scheduleAdvice,
  socraticFromCards,
  type ChatMessage,
  type DemoPrompt,
  type PracticeProposal,
  type ScheduleProposal,
} from '@core/ai';
import { rankedExcerpts, tokenize } from '@core/search';
import { extractKeyTerms } from '@core/recall';
import { decayedSignal } from '@core/graph';
import { effectsFromRebalance, loadsFor, runRebalance, type Effect } from '@core/rules';
import { dayRange, formatInstantLabel, toDayKey } from '@core/time';
import type { RazaiDB } from './db';
import { buildCorpus } from './corpus';
import { loadSnapshot, recordAction, dispatch } from './events';
import { syncCardsForNote } from './cards';
import { write } from './repositories/base';
import { activeAi, streamChat, type ActiveAi } from './ai';
import demoTable from './seed/fixtures/assistant-demo.json';

export const DEMO_PROMPTS = demoTable as DemoPrompt[];

export type Proposal =
  | { kind: 'schedule'; proposal: ScheduleProposal }
  | { kind: 'cards'; title: string; cards: PracticeProposal['cards'] }
  | { kind: 'note'; title: string; body: string };

export interface AssistantAnswer {
  /** Shown before reveal (Socratic question). */
  prompt?: string;
  response: string;
  source: 'cached' | 'ai' | 'offline';
  topicIds: string[];
  proposal?: Proposal;
  /** Why a proposal from the model could not be used. */
  proposalError?: string;
  note?: string;
}

/** Topics whose title or keywords share terms with the text. */
export function guessTopics(topics: readonly SyllabusTopic[], text: string): string[] {
  const words = new Set(tokenize(text));
  return topics
    .map((t) => ({ id: t.id, hits: tokenize([t.title, ...t.keywords].join(' ')).filter((w) => words.has(w)).length }))
    .filter((x) => x.hits > 0)
    .sort((a, b) => b.hits - a.hits || (a.id < b.id ? -1 : 1))
    .slice(0, 3)
    .map((x) => x.id);
}

/** Split a Socratic response into the question and the hidden model answer. */
export function splitSocratic(text: string): { question: string; answer: string } {
  const i = text.search(/\n*\s*Model answer:/i);
  if (i === -1) return { question: text.trim(), answer: '' };
  return { question: text.slice(0, i).replace(/^Question:\s*/i, '').trim(), answer: text.slice(i).replace(/^\s*Model answer:\s*/i, '').trim() };
}

async function context(db: RazaiDB, now: ISO) {
  const [s, sources, segments] = await Promise.all([loadSnapshot(db, now), db.sources.toArray(), db.segments.toArray()]);
  const corpus = buildCorpus(sources, segments, s.notes);
  return { s, corpus };
}

function scheduleText(s: Awaited<ReturnType<typeof context>>['s']): string {
  const today = toDayKey(s.now, s.timeZone);
  const days = dayRange(today, 7);
  const loads = loadsFor(s, days);
  const lines = loads.map((l) => `${l.day}: ${l.band} (${Math.round(l.ratio * 100)}% of ${l.capacityMin} min capacity)`);
  for (const b of s.blocks.filter((x) => days.includes(toDayKey(x.start, s.timeZone)))) {
    lines.push(`block ${b.id} | ${b.kind}${b.pinned ? ' pinned' : ''} | ${b.start} – ${b.end} | ${b.title ?? ''}`);
  }
  return lines.join('\n');
}

/** Deterministic and cached answers (no API key). */
export async function answerOffline(db: RazaiDB, mode: AssistantMode, prompt: string, opts: { demo: boolean; demoId?: string; now?: ISO }): Promise<AssistantAnswer> {
  const now = opts.now ?? new Date().toISOString();
  const { s, corpus } = await context(db, now);
  const scheduleProposal = (): Proposal | undefined => {
    const moves = effectsFromRebalance(runRebalance(s)).filter((e): e is Extract<Effect, { kind: 'moveBlock' }> => e.kind === 'moveBlock');
    return moves.length ? { kind: 'schedule', proposal: proposalFromMoves(moves, `Move ${moves.length} study blocks by earliest deadline first.`) } : undefined;
  };

  if (opts.demo) {
    const cached = (opts.demoId && lookupDemoResponse(DEMO_PROMPTS, mode, opts.demoId)) || matchDemoPrompt(DEMO_PROMPTS, mode, prompt);
    if (cached) {
      const proposal: Proposal | undefined =
        cached.cards ? { kind: 'cards', title: `Practice: ${cached.prompt.replace(/^Practice questions on /i, '')}`, cards: cached.cards }
        : mode === 'schedule' ? scheduleProposal()
        : mode === 'simplifier' ? { kind: 'note', title: `Explanation: ${cached.prompt.replace(/^Explain (the )?/i, '')}`, body: cached.response }
        : undefined;
      const sp = mode === 'socratic' ? splitSocratic(cached.response) : null;
      return { ...(sp ? { prompt: sp.question, response: sp.answer } : { response: cached.response }), source: 'cached', topicIds: cached.topicIds, ...(proposal ? { proposal } : {}) };
    }
  }

  const topicIds = guessTopics(s.topics, prompt);
  const note = 'Deterministic answer from your own data. Add an API key in Settings for generated answers.';
  switch (mode) {
    case 'socratic': {
      const weight = new Map(s.topics.map((t) => [t.id, decayedSignal(s.gapSignals.filter((g) => g.topicId === t.id), now)]));
      const words = new Set(tokenize(prompt));
      const relevant = s.cards.filter((c) => tokenize(`${c.front} ${c.back}`).some((w) => words.has(w)) || c.topicIds.some((t) => topicIds.includes(t)));
      const item = socraticFromCards(relevant.length ? relevant : s.cards, weight, 1)[0];
      if (!item) return { response: 'There are no flashcards yet. Write ==cloze== or Question::Answer lines in a note, then ask again.', source: 'offline', topicIds, note };
      return { prompt: item.question, response: item.answer, source: 'offline', topicIds: item.topicIds.length ? item.topicIds : topicIds, note: 'Question taken from your flashcards on your weakest topics.' };
    }
    case 'simplifier': {
      const ex = rankedExcerpts(corpus.index, prompt, corpus.sources, { k: 3, segments: corpus.segments });
      if (ex.length === 0) return { response: 'No passage in your sources matches this concept. Add a source or rephrase the request.', source: 'offline', topicIds, note };
      const body = ex.map((e) => `> ${e.text}\n\n${e.citation} ${corpus.sources.get(e.sourceId)?.title ?? ''}`).join('\n\n');
      return {
        response: `${body}\n\nTo simplify this yourself, open the Feynman Workbench in the Source Notebook & Recall Lab.`,
        source: 'offline',
        topicIds,
        note,
        proposal: { kind: 'note', title: `Excerpts: ${prompt.trim().slice(0, 60)}`, body },
      };
    }
    case 'practice': {
      const ex = rankedExcerpts(corpus.index, prompt, corpus.sources, { k: 5 });
      const sourceIds = [...new Set(ex.map((e) => e.sourceId))].slice(0, 2);
      const passages = sourceIds.flatMap((id) => (corpus.segments.get(id) ?? []).map((x) => x.text));
      const terms = extractKeyTerms(passages.join('\n\n'), { topics: s.topics });
      const cards = practiceFromSources(passages, terms, 5);
      if (cards.length === 0) return { response: 'No source passage is suitable for practice questions on this topic yet.', source: 'offline', topicIds, note };
      return {
        response: cards.map((c, i) => `${i + 1}. ${c.front}\n   Answer: ${c.back}`).join('\n'),
        source: 'offline',
        topicIds,
        note: `Cloze questions built from key terms in ${sourceIds.map((id) => corpus.sources.get(id)?.title).join(' and ')}.`,
        proposal: { kind: 'cards', title: `Practice: ${prompt.trim().slice(0, 60)}`, cards },
      };
    }
    case 'schedule': {
      const today = toDayKey(now, s.timeZone);
      const result = runRebalance(s);
      const tasks = new Map(s.tasks.map((t) => [t.id, t]));
      const exam = s.assessments.filter((a) => a.dueAt && a.scorePct === undefined && a.category.toLowerCase().includes('exam') && Date.parse(a.dueAt) > Date.parse(now)).sort((a, b) => a.dueAt!.localeCompare(b.dueAt!))[0];
      const text = scheduleAdvice(
        loadsFor(s, dayRange(today, 14)),
        result.unscheduled.map((u) => ({ title: tasks.get(u.taskId)?.title ?? u.taskId, reason: u.reason })),
        s.timeZone,
        exam ? { title: exam.title, dueAt: exam.dueAt! } : undefined,
      );
      const proposal = scheduleProposal();
      return { response: text, source: 'offline', topicIds, note: 'Rule-based advice from the Cognitive Load Index and the rebalancer.', ...(proposal ? { proposal } : {}) };
    }
  }
}

/** Generated answer through the user's provider. Proposals are validated before they can be confirmed. */
export async function answerWithAi(
  db: RazaiDB,
  ai: ActiveAi,
  mode: AssistantMode,
  prompt: string,
  opts: { onText: (t: string) => void; signal?: AbortSignal; now?: ISO },
): Promise<AssistantAnswer | { error: string }> {
  const now = opts.now ?? new Date().toISOString();
  const { s, corpus } = await context(db, now);
  const excerpts = rankedExcerpts(corpus.index, prompt, corpus.sources, { k: 5, segments: corpus.segments }).map((e) => ({ citation: e.citation, title: corpus.sources.get(e.sourceId)?.title ?? '', text: e.text }));
  const messages: ChatMessage[] = buildPrompt(mode, { question: prompt, excerpts, ...(mode === 'schedule' ? { schedule: scheduleText(s) } : {}), fenceId: crypto.randomUUID() });
  const r = await streamChat(ai, messages, { onText: opts.onText, ...(opts.signal ? { signal: opts.signal } : {}) });
  if (!r.ok) return { error: r.error.message };
  const topicIds = guessTopics(s.topics, prompt);
  const text = r.value;
  if (mode === 'schedule') {
    const p = parseScheduleProposal(text, s.blocks);
    return p.ok ? { response: p.value.summary, source: 'ai', topicIds, proposal: { kind: 'schedule', proposal: p.value } } : { response: text, source: 'ai', topicIds, proposalError: p.reason };
  }
  if (mode === 'practice') {
    const p = parsePracticeProposal(text);
    return p.ok
      ? { response: p.value.cards.map((c, i) => `${i + 1}. ${c.front}\n   Answer: ${c.back}`).join('\n'), source: 'ai', topicIds, proposal: { kind: 'cards', title: `Practice: ${prompt.trim().slice(0, 60)}`, cards: p.value.cards } }
      : { response: text, source: 'ai', topicIds, proposalError: p.reason };
  }
  if (mode === 'socratic') {
    const sp = splitSocratic(text);
    return { prompt: sp.question, response: sp.answer || 'No model answer was provided.', source: 'ai', topicIds };
  }
  return { response: text, source: 'ai', topicIds, proposal: { kind: 'note', title: `Explanation: ${prompt.trim().slice(0, 60)}`, body: text } };
}

export async function answer(db: RazaiDB, mode: AssistantMode, prompt: string, opts: { demo: boolean; demoId?: string; onText: (t: string) => void; signal?: AbortSignal }): Promise<AssistantAnswer | { error: string }> {
  if (opts.demo && ((opts.demoId && lookupDemoResponse(DEMO_PROMPTS, mode, opts.demoId)) || matchDemoPrompt(DEMO_PROMPTS, mode, prompt))) return answerOffline(db, mode, prompt, opts);
  const ai = await activeAi(db);
  return ai ? answerWithAi(db, ai, mode, prompt, opts) : answerOffline(db, mode, prompt, opts);
}

/** Effects a proposal would apply, plus a readable diff for the Confirm dialog. */
export async function proposalEffects(db: RazaiDB, p: Proposal, now: ISO): Promise<{ effects: Effect[]; lines: string[]; noteId?: string }> {
  const s = await loadSnapshot(db, now);
  if (p.kind === 'schedule') {
    const effects: Effect[] = [];
    const lines: string[] = [];
    for (const c of p.proposal.changes) {
      const b = s.blocks.find((x) => x.id === c.blockId);
      if (!b) continue;
      if (c.action === 'move') {
        effects.push({ kind: 'moveBlock', blockId: b.id, to: { start: c.start!, end: c.end! } });
        lines.push(`Move “${b.title ?? b.id}”: ${formatInstantLabel(b.start, s.timeZone)} → ${formatInstantLabel(c.start!, s.timeZone)}`);
      } else {
        effects.push({ kind: 'deleteBlocks', ids: [b.id] });
        lines.push(`Remove “${b.title ?? b.id}” (${formatInstantLabel(b.start, s.timeZone)})`);
      }
    }
    return { effects, lines };
  }
  const id = `${p.kind === 'cards' ? 'practice' : 'assistant'}-${p.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50)}`;
  const existing = s.notes.find((n) => n.id === id);
  const addition = p.kind === 'cards' ? cardsToMarkdown(p.cards) : p.body;
  const body = existing ? `${existing.body.trimEnd()}\n\n${addition}\n` : `# ${p.title}\n\nCreated by the Study Assistant.\n\n${addition}\n`;
  const note: Note = { id, title: p.title, body, topicIds: existing?.topicIds ?? [], ...(existing?.courseId ? { courseId: existing.courseId } : {}), createdAt: existing?.createdAt ?? now, updatedAt: now };
  const lines = p.kind === 'cards' ? p.cards.map((c) => `Add flashcard: ${c.front} → ${c.back}`) : [`${existing ? 'Append to' : 'Create'} note “${p.title}” (${addition.split('\n').length} lines)`];
  return { effects: [{ kind: 'putNotes', notes: [note] }], lines, noteId: id };
}

/** Apply a confirmed proposal with an Activity Log entry and Undo. */
export async function applyProposal(db: RazaiDB, p: Proposal, origin: 'ai' | 'user', topicIds: string[], now: ISO = new Date().toISOString()) {
  const { effects, lines, noteId } = await proposalEffects(db, p, now);
  if (noteId && topicIds.length) {
    const put = effects[0] as Extract<Effect, { kind: 'putNotes' }>;
    put.notes = put.notes.map((n) => ({ ...n, topicIds: [...new Set([...n.topicIds, ...topicIds])] }));
  }
  const summary =
    p.kind === 'schedule' ? `Schedule proposal applied (${lines.length} change${lines.length === 1 ? '' : 's'}): ${p.proposal.summary.slice(0, 160)}`
    : p.kind === 'cards' ? `${p.cards.length} practice flashcards saved to “${p.title}”.`
    : `Note “${p.title}” saved from the Study Assistant.`;
  const r = await recordAction(db, { rule: `assistant.${p.kind}`, module: 'assistant', origin, cause: origin, summary, effects }, { now });
  if (noteId) {
    const note = await db.notes.get(noteId);
    if (note) {
      await syncCardsForNote(db, note, now);
      r.cascade.push(...(await dispatch(db, [{ type: 'NoteSaved', noteId }], { now })));
    }
  }
  return r;
}

/** Save a calibrated turn and let `assistant.calibrationToGaps` react. */
export async function recordTurn(db: RazaiDB, turn: AssistantTurn) {
  await write(db, () => db.assistant.put(turn));
  if (turn.correct === undefined) return [];
  return dispatch(db, [{ type: 'ConfidenceRecorded', turnId: turn.id }]);
}

