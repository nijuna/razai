/**
 * Blurting recall diff (design §5.9, requirement V2.3).
 */
import type { ConceptGapSignal, ISO, SyllabusTopic } from '../types';
import { splitSentences, tokenize, tokenizeDetailed } from '../search/tokenize';

export interface KeyTerm {
  /** Display form, e.g. "binary search tree". */
  label: string;
  /** Stems that must all appear in the recall text. */
  stems: string[];
  weight: number;
  /** Topics this term came from (topic titles/keywords found in the source). */
  topicIds: string[];
}

export type IdfTable = ReadonlyMap<string, number>;

export const DEFAULT_KEY_TERMS = 20;
export const TOPIC_BOOST = 1.5;

const key = (stems: readonly string[]) => stems.join(' ');

/** Most frequent surface form per stem, for readable labels. */
function surfaceForms(text: string): Map<string, string> {
  const counts = new Map<string, Map<string, number>>();
  for (const t of tokenizeDetailed(text)) {
    const m = counts.get(t.stem) ?? new Map<string, number>();
    const s = t.surface.toLowerCase();
    m.set(s, (m.get(s) ?? 0) + 1);
    counts.set(t.stem, m);
  }
  const out = new Map<string, string>();
  for (const [stem, m] of counts) {
    out.set(stem, [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0]);
  }
  return out;
}

export function extractKeyTerms(
  sourceText: string,
  ctx: { topics?: readonly SyllabusTopic[]; corpusIdf?: IdfTable; k?: number } = {},
): KeyTerm[] {
  const k = ctx.k ?? DEFAULT_KEY_TERMS;
  const sentences = splitSentences(sourceText);
  const sentenceStems = sentences.map((s) => new Set(tokenize(s)));
  const S = Math.max(1, sentences.length);
  const localIdf = (stem: string): number => {
    const df = sentenceStems.filter((set) => set.has(stem)).length;
    return Math.log(1 + S / Math.max(1, df));
  };
  const idfOf = (stem: string): number => ctx.corpusIdf?.get(stem) ?? localIdf(stem);
  const surface = surfaceForms(sourceText);

  // Unigrams (skip KaTeX tokens and bare numbers as recall targets).
  const tokens = tokenizeDetailed(sourceText);
  const tf = new Map<string, number>();
  for (const t of tokens) {
    if (t.stem.startsWith('$') || /^\d+$/.test(t.stem) || t.stem.length < 3) continue;
    tf.set(t.stem, (tf.get(t.stem) ?? 0) + 1);
  }

  // Bigrams of adjacent content words (nothing but spaces or punctuation between), occurring at least twice.
  const normalised = sourceText.normalize('NFKC');
  const bigrams = new Map<string, { stems: string[]; count: number }>();
  for (let i = 1; i < tokens.length; i++) {
    const p = tokens[i - 1]!;
    const c = tokens[i]!;
    if (!tf.has(p.stem) || !tf.has(c.stem)) continue;
    const between = normalised.slice(p.index + p.surface.length, c.index);
    if (/[\p{L}\p{N}]/u.test(between) || /[.!?;:]/.test(between)) continue;
    const pair = [p.stem, c.stem];
    const kk = key(pair);
    const b = bigrams.get(kk) ?? { stems: pair, count: 0 };
    b.count++;
    bigrams.set(kk, b);
  }

  const candidates = new Map<string, KeyTerm>();
  const add = (stems: string[], label: string, weight: number, topicId?: string) => {
    const kk = key(stems);
    const existing = candidates.get(kk);
    if (existing) {
      existing.weight = Math.max(existing.weight, weight);
      if (topicId && !existing.topicIds.includes(topicId)) existing.topicIds.push(topicId);
      return;
    }
    candidates.set(kk, { label, stems, weight, topicIds: topicId ? [topicId] : [] });
  };

  for (const [stem, f] of tf) add([stem], surface.get(stem) ?? stem, f * idfOf(stem));
  for (const b of bigrams.values()) {
    if (b.count < 2) continue;
    const idf = (idfOf(b.stems[0]!) + idfOf(b.stems[1]!)) / 2;
    add(b.stems, b.stems.map((s) => surface.get(s) ?? s).join(' '), b.count * idf * 1.2);
  }

  // Syllabus topic titles and keywords that appear in the source.
  const present = new Set(tf.keys());
  for (const topic of ctx.topics ?? []) {
    for (const phrase of [topic.title, ...topic.keywords]) {
      const stems = tokenize(phrase).filter((s) => !s.startsWith('$'));
      if (stems.length === 0 || !stems.every((s) => present.has(s))) continue;
      const f = Math.max(1, Math.min(...stems.map((s) => tf.get(s) ?? 0)));
      const idf = stems.reduce((a, s) => a + idfOf(s), 0) / stems.length;
      add(stems, phrase.toLowerCase(), f * idf * TOPIC_BOOST, topic.id);
    }
  }

  return [...candidates.values()]
    .sort((a, b) => b.weight - a.weight || a.label.localeCompare(b.label))
    .slice(0, k);
}

export function levenshtein(a: string, b: string, max = Number.POSITIVE_INFINITY): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prevRow = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prevRow[j]! + 1, row[j - 1]! + 1, prevRow[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      row.push(v);
      best = Math.min(best, v);
    }
    if (best > max) return max + 1;
    prevRow = row;
  }
  return prevRow[b.length]!;
}

export const FUZZY_MIN_STEM = 6;

function stemRecalled(stem: string, recall: ReadonlySet<string>): boolean {
  if (recall.has(stem)) return true;
  if (stem.length < FUZZY_MIN_STEM) return false;
  for (const r of recall) if (levenshtein(stem, r, 1) <= 1) return true;
  return false;
}

export interface RecallDiff {
  remembered: KeyTerm[];
  missed: KeyTerm[];
  /** Weighted share of key terms recalled, 0–1. */
  score: number;
}

export function diffRecall(keyTerms: readonly KeyTerm[], recallText: string): RecallDiff {
  const recall = new Set(tokenize(recallText));
  const remembered: KeyTerm[] = [];
  const missed: KeyTerm[] = [];
  for (const t of keyTerms) (t.stems.every((s) => stemRecalled(s, recall)) ? remembered : missed).push(t);
  const total = keyTerms.reduce((a, t) => a + t.weight, 0);
  const got = remembered.reduce((a, t) => a + t.weight, 0);
  return { remembered, missed, score: total > 0 ? got / total : 0 };
}

/**
 * One gap signal per topic touched by missed terms. A term maps to a topic it
 * came from, or to any topic whose title/keywords share a stem with it.
 * Strength per topic is the sum of normalised term weights, capped at 1.
 */
export function missesToGapSignals(missed: readonly KeyTerm[], topics: readonly SyllabusTopic[], at: ISO): ConceptGapSignal[] {
  if (missed.length === 0) return [];
  const maxWeight = Math.max(...missed.map((t) => t.weight));
  const topicStems = topics.map((t) => ({ id: t.id, stems: new Set(tokenize([t.title, ...t.keywords].join(' '))) }));
  const strength = new Map<string, number>();
  for (const term of missed) {
    const ids = new Set(term.topicIds);
    for (const t of topicStems) if (term.stems.some((s) => t.stems.has(s))) ids.add(t.id);
    for (const id of ids) strength.set(id, (strength.get(id) ?? 0) + term.weight / maxWeight);
  }
  return [...strength.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([topicId, s]) => ({ topicId, kind: 'blurt_miss' as const, strength: Math.min(1, s), at }));
}

/** Character ranges of key-term occurrences in `text`, for green/red highlighting. */
export function termRanges(text: string, terms: readonly KeyTerm[]): { start: number; end: number; term: KeyTerm }[] {
  const tokens = tokenizeDetailed(text);
  const out: { start: number; end: number; term: KeyTerm }[] = [];
  const byFirst = new Map<string, KeyTerm[]>();
  for (const t of [...terms].sort((a, b) => b.stems.length - a.stems.length)) {
    const list = byFirst.get(t.stems[0]!) ?? [];
    list.push(t);
    byFirst.set(t.stems[0]!, list);
  }
  for (let i = 0; i < tokens.length; i++) {
    const cands = byFirst.get(tokens[i]!.stem);
    if (!cands) continue;
    const match = cands.find((t) => t.stems.every((s, k) => tokens[i + k]?.stem === s));
    if (!match) continue;
    const last = tokens[i + match.stems.length - 1]!;
    out.push({ start: tokens[i]!.index, end: last.index + last.surface.length, term: match });
    i += match.stems.length - 1;
  }
  return out;
}
