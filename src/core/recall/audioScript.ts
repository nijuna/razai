/**
 * Audio Overview scripts (requirement V2.4, task 20.1). Built deterministically
 * from a source's key terms and sentences; spoken by the browser's Web Speech API.
 */
import { splitSentences, tokenize } from '../search/tokenize';
import type { KeyTerm } from './blurting';

export type Speaker = 'Narrator' | 'Lecturer' | 'Student';

export interface ScriptLine {
  speaker: Speaker;
  text: string;
}

const MAX_SENTENCE_WORDS = 45;

function listPhrase(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')}, and ${items.at(-1)}`;
}

/** Usable sentences: not too long, not just a heading or fragment. */
function sentencesOf(passages: readonly string[]): string[] {
  return passages.flatMap((p) => splitSentences(p)).filter((s) => {
    const n = s.split(/\s+/).length;
    return n >= 6 && n <= MAX_SENTENCE_WORDS;
  });
}

/** First sentence that mentions every stem of the term. */
function sentenceFor(term: KeyTerm, sentences: readonly string[], used: Set<string>): string | undefined {
  return sentences.find((s) => {
    if (used.has(s)) return false;
    const st = new Set(tokenize(s));
    return term.stems.every((x) => st.has(x));
  });
}

export function buildBriefing(title: string, passages: readonly string[], keyTerms: readonly KeyTerm[], maxPoints = 5): ScriptLine[] {
  const sentences = sentencesOf(passages);
  const terms = keyTerms.slice(0, 5).map((t) => t.label);
  const lines: ScriptLine[] = [{ speaker: 'Narrator', text: `This is a study briefing on ${title}.` }];
  if (terms.length) lines.push({ speaker: 'Narrator', text: `The key terms are ${listPhrase(terms)}.` });
  const used = new Set<string>();
  for (const term of keyTerms) {
    if (used.size >= maxPoints) break;
    const s = sentenceFor(term, sentences, used);
    if (s) used.add(s);
  }
  // Keep the source's order so the briefing follows the material.
  for (const s of sentences.filter((x) => used.has(x))) lines.push({ speaker: 'Narrator', text: s });
  if (terms[0]) lines.push({ speaker: 'Narrator', text: `To check your understanding, explain ${terms[0]} aloud without your notes.` });
  return lines;
}

export function buildDialogue(title: string, passages: readonly string[], keyTerms: readonly KeyTerm[], maxExchanges = 5): ScriptLine[] {
  const sentences = sentencesOf(passages);
  const lines: ScriptLine[] = [{ speaker: 'Lecturer', text: `Let's review ${title}, one key term at a time.` }];
  const used = new Set<string>();
  let exchanges = 0;
  for (const term of keyTerms) {
    if (exchanges >= maxExchanges) break;
    const s = sentenceFor(term, sentences, used);
    if (!s) continue;
    used.add(s);
    lines.push({ speaker: 'Student', text: `What should I know about ${term.label}?` });
    lines.push({ speaker: 'Lecturer', text: s });
    exchanges++;
  }
  lines.push({ speaker: 'Student', text: 'How do I check that I have understood it?' });
  lines.push({ speaker: 'Lecturer', text: 'Close the source and write down everything you remember. Then compare it in the Blurting lab.' });
  return lines;
}
